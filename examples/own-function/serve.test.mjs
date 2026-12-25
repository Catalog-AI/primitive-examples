// Run with node --test serve.test.mjs. Only signal the child handles created here.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { classify, poll, supportsNode } from "./serve.mjs";
import { workerRuntimeError } from "../check-job-input.mjs";

test("the installer, client, worker and standalone pickup agree on Node patch levels", () => {
  for (const version of ["24.24.0", "24.25.0", "26.15.1", "26.15.2", "26.16.0"]) {
    assert.equal(supportsNode(version), true, version);
    assert.equal(workerRuntimeError(version), undefined, version);
  }
  for (const version of ["22.24.0", "24.23.9", "25.9.0", "26.14.9", "26.15.0", "26.15.1-rc.1", "27.0.0"]) {
    assert.equal(supportsNode(version), false, version);
    assert.match(workerRuntimeError(version), /26[.]15[.]1/, version);
  }
});

test("idle waits are bounded and reset after a completion", async () => {
  const calls = [...Array(6).fill("idle"), "succeeded", "idle", "failed", "succeeded"];
  const waits = [];
  const counts = [];
  const result = await poll({
    signal: new AbortController().signal,
    next: () => calls.shift(),
    wait: ms => waits.push(ms),
    onCompleted: n => counts.push(n),
  });
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 10000, 10000, 1000]);
  assert.deepEqual(counts, [1]);
  assert.deepEqual(result, { outcome: "failed", completed: 1 });
  assert.deepEqual(calls, ["succeeded"]);
});

// Each step is [outcome, ms spent on that pickup]. Only pickups and waits move the clock.
async function replay(steps, options, overshoot = 0) {
  let clock = 1_000;
  const waits = [];
  const counts = [];
  const result = await poll({
    signal: new AbortController().signal,
    next: () => {
      const [outcome, ms = 0] = steps.shift();
      clock += ms;
      return outcome;
    },
    wait: ms => {
      waits.push(ms);
      clock += ms + overshoot;
    },
    onCompleted: n => counts.push(n),
    now: () => clock,
    ...options,
  });
  return { result, waits, counts, left: steps.length };
}

test("the idle limit runs from the first idle reply, caps waits and resets after a completion", async () => {
  // The slow first reply and the long calculation don't use up the budget.
  assert.deepEqual(await replay([
    ["idle", 3_000], ["succeeded", 60_000], ["idle", 400], ["idle", 400], ["succeeded"],
  ], { idleTimeoutMs: 2_500 }), {
    result: { outcome: "idle-limit", completed: 1 }, waits: [1000, 1000, 1100], counts: [1], left: 1,
  });
  // A late wake must not start another pickup.
  assert.deepEqual(await replay([["idle"], ["succeeded"]], { idleTimeoutMs: 1_500 }, 5_000), {
    result: { outcome: "idle-limit", completed: 0 }, waits: [1000], counts: [], left: 1,
  });
  // Nor must an idle reply that arrives after the budget expires.
  const slow = await replay([["idle"], ["idle", 5_000], ["succeeded"]], { idleTimeoutMs: 2_500 });
  assert.deepEqual(slow.result, { outcome: "idle-limit", completed: 0 });
  assert.equal(slow.left, 1);
});

test("the job limit counts only completions and keeps idle, error and signal stops", async () => {
  for (const limits of [{ maxJobs: 2 }, { maxJobs: 2, idleTimeoutMs: 2_500 }]) {
    assert.deepEqual(await replay([
      ["idle"], ["succeeded"], ["idle"], ["succeeded"], ["succeeded"],
    ], limits), {
      result: { outcome: "job-limit", completed: 2 }, waits: [1000, 1000], counts: [1, 2], left: 1,
    });
  }
  const idle = await replay([["succeeded"], ["idle"], ["succeeded"]], { maxJobs: 2, idleTimeoutMs: 1_000 });
  assert.deepEqual(idle.result, { outcome: "idle-limit", completed: 1 });
  assert.equal(idle.left, 1);
  const failed = await replay([["succeeded"], ["failed"], ["succeeded"]], { maxJobs: 2, idleTimeoutMs: 1_000 });
  assert.deepEqual(failed.result, { outcome: "failed", completed: 1 });
  assert.equal(failed.left, 1);
  const stop = new AbortController();
  const stopped = await replay([["idle"], ["succeeded"]], {
    maxJobs: 1, idleTimeoutMs: 2_500, signal: stop.signal, wait: () => stop.abort(),
  });
  assert.deepEqual(stopped.result, { outcome: "stopped", completed: 0 });
  assert.equal(stopped.left, 1);
});

test("only a single complete idle or success receipt counts", () => {
  const idle = '{"status":"idle"}\n';
  const reply = changes => JSON.stringify({
    id: "a".repeat(64), status: "succeeded", bytes: 262_144, sha256: "a".repeat(64), ...changes,
  }) + "\n";
  const good = reply();
  assert.equal(classify(idle), "idle");
  assert.equal(classify(good), "succeeded");
  assert.equal(classify(reply({ id: "4", bytes: 1 })), "succeeded");
  for (const text of [
    "", idle + idle, good.trim(), good + "\n", " " + good, good.replace(":262144", ":01"),
    reply({ id: "-bad" }), reply({ id: "a".repeat(65) }), reply({ status: "pending" }),
    reply({ bytes: 0 }), reply({ bytes: 262_145 }), reply({ sha256: "A".repeat(64) }), reply({ extra: true }),
  ]) assert.equal(classify(text), "malformed");
});

// Only this test fixture traces calls and waits on a file.
const entry = `import { appendFileSync, existsSync } from "node:fs";
const gate = new URL("./released", import.meta.url);
export function report({ n, mode }: { n: number; mode: string }) {
  appendFileSync(new URL("./trace", import.meta.url), n + "\\n");
  if (mode === "throw") throw new Error("private-error");
  if (mode === "print") console.log("private-output".repeat(10000));
  if (mode === "bad-exit") process.exitCode = 1;
  const cell = new Int32Array(new SharedArrayBuffer(4));
  while (mode === "wait" && !existsSync(gate)) Atomics.wait(cell, 0, 0, 25);
  return { n, marker: process.env.SERVE_TEST_MARKER ?? "absent", note: "private-result" };
}`;

async function until(check) {
  const deadline = performance.now() + 10_000;
  while (!check()) {
    assert.ok(performance.now() < deadline, "Timed out waiting for the test worker");
    await sleep(20);
  }
}

const posix = { skip: !["darwin", "linux"].includes(process.platform), timeout: 30_000 };
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "serve test "));
  const runs = [];
  const release = () => writeFileSync(join(root, "released"), "");
  t.after(async () => {
    release();
    for (const { child, closed } of runs) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await closed;
    }
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(join(root, "report.mts"), entry);
  copyFileSync(join(import.meta.dirname, "serve.mjs"), join(root, "serve.mjs"));
  const cli = join(import.meta.dirname, "../first-worker.mjs");
  const run = (args, input) => execFileSync(process.execPath, args, {
    cwd: root, env: {}, input, encoding: "utf8", timeout: 10_000,
  });
  const install = (...args) => run([cli, "--init", "--from", "./report.mts#report", ...args]);
  install();
  function queue(dir) {
    const worker = join(root, dir, "worker.mjs");
    return {
      save(n, mode = "") {
        run([worker, "request", `private-${n}`], JSON.stringify({ n, mode, note: "private-input" }));
      },
      pending: () => JSON.parse(run([worker, "pending"])).ids,
      result: n => JSON.parse(run([worker, "result", `private-${n}`])),
    };
  }
  function launch(cwd, file, ...args) {
    const child = spawn(process.execPath, [join(root, file), ...args], {
      cwd, env: { SERVE_TEST_MARKER: "private-env" }, stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(child, "close");
    const loop = {
      child, closed, out: "", err: "",
      async exit(code) {
        await until(() => child.exitCode !== null || child.signalCode !== null);
        assert.deepEqual(await closed, [code, null]);
        assert(!loop.out.includes("private-") && !loop.err.includes("private-"));
        assert(!(loop.out + loop.err).includes(basename(root)));
      },
    };
    child.stdout.on("data", chunk => { loop.out += chunk; });
    child.stderr.on("data", chunk => { loop.err += chunk; });
    runs.push(loop);
    return loop;
  }
  const start = (...args) => launch(undefined, "serve.mjs", ...args);
  const serve = (cwd, dir, ...args) => launch(cwd, join(dir, "worker.mjs"), "serve", ...args);
  const trace = join(root, "trace");
  return {
    root, install, queue, launch, start, serve, release, ...queue("first-job"),
    trace: () => existsSync(trace) ? readFileSync(trace, "utf8") : "",
  };
}

test("an idle loop picks up a later request and wakes for SIGTERM", posix, async t => {
  const app = project(t);
  const loop = app.start();
  await until(() => existsSync(join(app.root, "first-job/requests.sqlite")));
  app.save(1);
  await until(() => loop.out.includes("Completed 1."));
  loop.child.kill("SIGTERM");
  await loop.exit(0);
  assert.deepEqual(app.result(1), { n: 1, marker: "absent", note: "private-result" });
  assert.equal(app.trace(), "1\n");
});

test("stop drains one named job, leaves both queues intact and allows restart", posix, async t => {
  const app = project(t);
  app.install("--name", "v2");
  const named = app.queue("first-job-v2");
  app.save(1);
  named.save(1, "wait");
  named.save(2);
  const loop = app.start("--name", "v2");
  await until(() => app.trace() === "1\n");
  loop.child.kill("SIGTERM");
  await until(() => loop.out.includes("Stopping."));
  loop.child.kill("SIGINT");
  app.release();
  await loop.exit(0);
  assert.match(loop.out, /Stopped after 1 completed/);
  assert.deepEqual(named.pending(), ["private-2"]);
  const next = app.start("--name", "v2");
  await until(() => next.out.includes("Completed 1."));
  next.child.kill("SIGTERM");
  await next.exit(0);
  assert.equal(app.trace(), "1\n2\n");
  assert.deepEqual(named.pending(), []);
  assert.deepEqual(app.pending(), ["private-1"]);
});

test("timeout still applies after a stop and the pending job can finish later", posix, async t => {
  const app = project(t);
  app.save(1, "wait");
  const loop = app.start("--timeout-ms", "2000");
  await until(() => app.trace() === "1\n");
  loop.child.kill("SIGTERM");
  await loop.exit(1);
  assert.match(loop.err, /within 2000 ms/);
  assert.deepEqual(app.pending(), ["private-1"]);
  app.release();
  const next = app.start();
  await until(() => next.out.includes("Completed 1."));
  next.child.kill("SIGTERM");
  await next.exit(0);
  assert.equal(app.trace(), "1\n1\n");
  assert.equal(app.result(1).n, 1);
});

test("an error stops at the first request and prints only safe recovery guidance", posix, async t => {
  const app = project(t);
  app.install("--name", "v2");
  const named = app.queue("first-job-v2");
  named.save(1, "throw");
  named.save(2);
  const loop = app.start("--name", "v2");
  await loop.exit(1);
  assert.match(loop.err, /call failed/);
  assert.ok(loop.err.endsWith("node first-job-v2/worker.mjs pending\n"));
  assert.equal(app.trace(), "1\n");
  assert.deepEqual(named.pending(), ["private-1", "private-2"]);
});

for (const [mode, reason] of [["print", /unexpected reply/], ["bad-exit", /call failed/]]) {
  test(`a saved result with ${mode} stops the loop before another request`, posix, async t => {
    const app = project(t);
    app.save(1, mode);
    app.save(2);
    const loop = app.start();
    await loop.exit(1);
    assert.match(loop.err, reason);
    assert.equal(app.result(1).n, 1);
    assert.deepEqual(app.pending(), ["private-2"]);
  });
}

test("closed output cannot abandon the current job or trigger the next one", posix, async t => {
  const app = project(t);
  app.save(1, "wait");
  app.save(2);
  const loop = app.start();
  await until(() => app.trace() === "1\n");
  loop.child.stdout.destroy();
  app.release();
  await loop.exit(0);
  assert.deepEqual(app.pending(), ["private-2"]);
});

test("bad options or a missing named worker never start the default queue", posix, async t => {
  const app = project(t);
  app.save(1);
  for (const args of [
    ["--name", "../private-label"], ["--name", "v2", "--name", "v2"], ["--name="],
    ["--timeout-ms", "0"], ["--timeout-ms", "3600001"], ["--timeout-ms", "1", "--timeout-ms", "2"],
    ["--private-option"], ["private-positional"],
  ]) await app.start(...args).exit(2);
  await app.start("--name", "missing").exit(1);
  assert.deepEqual(app.pending(), ["private-1"]);
});

test("a generated worker idles from an unrelated directory and stops cleanly", posix, async t => {
  const app = project(t);
  rmSync(join(app.root, "serve.mjs")); // The generated directory is enough.
  const loop = app.serve(tmpdir(), "first-job");
  await until(() => existsSync(join(app.root, "first-job/requests.sqlite")));
  loop.child.kill("SIGTERM");
  await loop.exit(0);
  assert.match(loop.out, /^Ready\./);
  assert.match(loop.out, /Stopped after 0 completed\.\n$/);
  assert.equal(app.trace(), "");
});

test("a generated named worker completes only its own queue", posix, async t => {
  const app = project(t);
  const other = project(t); // Its matching directory names must not matter.
  for (const each of [app, other]) each.install("--name", "v2");
  rmSync(join(app.root, "serve.mjs"));
  const named = app.queue("first-job-v2");
  const decoy = other.queue("first-job-v2");
  for (const queue of [app, named, decoy]) queue.save(1);
  assert.equal(app.trace(), ""); // Neither --init nor request runs the function.
  const loop = app.serve(other.root, "first-job-v2", "--timeout-ms", "20000");
  await until(() => loop.out.includes("Completed 1."));
  loop.child.kill("SIGINT");
  await loop.exit(0);
  assert.deepEqual(named.result(1), { n: 1, marker: "absent", note: "private-result" });
  assert.equal(app.trace(), "1\n");
  assert.equal(other.trace(), "");
  assert.deepEqual(app.pending(), ["private-1"]);
  assert.deepEqual(decoy.pending(), ["private-1"]);
});

test("a generated worker keeps its timeout after a stop", posix, async t => {
  const app = project(t);
  app.install("--name", "v2");
  const named = app.queue("first-job-v2");
  named.save(1, "wait");
  const loop = app.serve(tmpdir(), "first-job-v2", "--timeout-ms", "2000");
  await until(() => app.trace() === "1\n");
  loop.child.kill("SIGTERM");
  await loop.exit(1);
  assert.match(loop.err, /within 2000 ms/);
  assert.ok(loop.err.endsWith("node first-job-v2/worker.mjs pending\n"));
  assert.ok(loop.err.includes("Run this from the app directory."));
  assert.deepEqual(named.pending(), ["private-1"]);
});

test("a generated worker rejects --name and malformed options without running code", posix, async t => {
  const app = project(t);
  app.install("--name", "v2");
  const named = app.queue("first-job-v2");
  app.save(1);
  named.save(1);
  for (const args of [
    ["--name", "v2"], ["--name=v2"], ["--timeout-ms"], ["--timeout-ms", "0"], ["--timeout-ms", "3600001"],
    ["--timeout-ms", "1", "--timeout-ms", "2"], ["--private-option"], ["../private-positional"],
    ["--max-jobs", "0"], ["--max-jobs", "1", "--max-jobs", "1"], ["--idle-timeout-ms", "3600001"],
  ]) {
    const loop = app.serve(app.root, "first-job", ...args);
    await loop.exit(2);
    assert.equal(loop.out, "");
    assert.match(loop.err, /Usage: node first-job\/worker\.mjs serve \[--timeout-ms 1-3600000\]/);
    for (const flag of ["--max-jobs", "--idle-timeout-ms"]) assert.ok(loop.err.includes(flag));
    assert.ok(!loop.err.includes("--name"));
  }
  // Running the private helper directly does nothing.
  await app.launch(app.root, "first-job/_serve.mjs", "--name", "v2").exit(0);
  assert.equal(app.trace(), "");
  assert.deepEqual(app.pending(), ["private-1"]);
  assert.deepEqual(named.pending(), ["private-1"]);
});

test("a generated worker stops at its job limit with later requests still pending", posix, async t => {
  const app = project(t);
  rmSync(join(app.root, "serve.mjs"));
  for (const n of [1, 2, 3, 4]) app.save(n);
  const loop = app.serve(tmpdir(), "first-job", "--max-jobs", "2");
  await loop.exit(0);
  assert.equal(loop.out, "Ready. Press Ctrl-C to stop.\nCompleted 1.\nCompleted 2.\n" +
    "Job limit reached. Stopped after 2 completed.\n");
  assert.equal(loop.err, "");
  assert.equal(app.trace(), "1\n2\n");
  assert.deepEqual(app.pending(), ["private-3", "private-4"]);
  // A new run starts its own count.
  const next = app.serve(tmpdir(), "first-job",
    "--max-jobs", "1", "--idle-timeout-ms", "3600000", "--timeout-ms", "20000");
  await next.exit(0);
  assert.equal(next.out, "Ready. Press Ctrl-C to stop.\nCompleted 1.\n" +
    "Job limit reached. Stopped after 1 completed.\n");
  assert.equal(app.trace(), "1\n2\n3\n");
  assert.deepEqual(app.pending(), ["private-4"]);
});

test("the standalone loop stops on an empty named queue without touching the default one", posix, async t => {
  const app = project(t);
  app.install("--name", "v2");
  app.save(1);
  const loop = app.start("--name", "v2", "--idle-timeout-ms", "1", "--max-jobs", "1000000");
  await loop.exit(0);
  assert.equal(loop.out, "Ready. Press Ctrl-C to stop.\nIdle limit reached. Stopped after 0 completed.\n");
  assert.equal(loop.err, "");
  assert.ok(existsSync(join(app.root, "first-job-v2/requests.sqlite"))); // It did check the queue.
  assert.equal(app.trace(), "");
  assert.deepEqual(app.pending(), ["private-1"]);
});

test("malformed or repeated limits exit before any pickup", posix, async t => {
  const app = project(t);
  app.save(1); // Any pickup would run this job.
  for (const [flag, oversize] of [["--max-jobs", "1000001"], ["--idle-timeout-ms", "3600001"]]) {
    for (const args of [
      [flag], [`${flag}=`], [flag, "0"], [flag, "01"], [flag, "1.5"], [flag, oversize], [flag, "1", flag, "1"],
    ]) {
      const loop = app.start(...args);
      await loop.exit(2);
      assert.equal(loop.out, "");
      assert.match(loop.err, /^Usage: node serve\.mjs /);
    }
  }
  assert.equal(app.trace(), "");
  assert.deepEqual(app.pending(), ["private-1"]);
});

test("one bounded pickup skips older jobs and recovers the saved receipt", posix, t => {
  const app = project(t);
  app.install("--name", "v2");
  const named = app.queue("first-job-v2");
  app.save(2);
  named.save(1);
  named.save(2);
  const file = join(app.root, "first-job-v2/worker.mjs");
  const invoke = (...args) => JSON.parse(execFileSync(process.execPath, [file, ...args], {
    cwd: tmpdir(), env: { SERVE_TEST_MARKER: "private-env" }, timeout: 10_000,
  }));
  const pickup = () => invoke("work-next", "--id", "private-2", "--timeout-ms", "5000");
  const receipt = pickup();
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt, invoke("status", "private-2"));
  assert.deepEqual(pickup(), receipt);
  assert.equal(app.trace(), "2\n");
  assert.deepEqual(named.result(2), { n: 2, marker: "absent", note: "private-result" });
  assert.deepEqual(named.pending(), ["private-1"]);
  assert.deepEqual(app.pending(), ["private-2"]);
});

test("a selected job keeps its deadline after SIGTERM and leaves no child running", posix, async t => {
  const app = project(t);
  app.save(1);
  app.save(2, "wait");
  const job = app.launch(tmpdir(), "first-job/worker.mjs", "work-next", "--id", "private-2", "--timeout-ms", "2000");
  await until(() => app.trace() === "2\n");
  job.child.kill("SIGTERM");
  await job.exit(1);
  assert.equal(job.out, "");
  assert.match(job.err, /time limit.*status/);
  assert.deepEqual(app.pending(), ["private-1", "private-2"]);
});

test("failed selected pickups never fall back to the oldest job or print child output", posix, async t => {
  const app = project(t);
  app.save(1);
  app.save(2, "print");
  for (const args of [
    ["--timeout-ms", "1000"],
    ["--id", "private-2", "--timeout-ms", "0"],
    ["--id", "private-2", "--timeout-ms", "3600001"],
    ["--id", "private-2", "--timeout-ms", "5", "--timeout-ms", "5"],
    ["--id", "private-3", "--timeout-ms", "5000"],
    ["--id", "private-2", "--timeout-ms", "5000"],
  ]) {
    const job = app.launch(tmpdir(), "first-job/worker.mjs", "work-next", ...args);
    await job.exit(1);
    assert.equal(job.out, "");
  }
  assert.equal(app.trace(), "2\n");
  // The output was malformed, but the result committed before the process exited.
  assert.equal(app.result(2).n, 2);
  assert.deepEqual(app.pending(), ["private-1"]);
});
