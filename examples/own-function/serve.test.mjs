// Run with node --test serve.test.mjs. Only signal the child handles created here.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { classify, poll } from "./serve.mjs";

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
  function start(...args) {
    const child = spawn(process.execPath, [join(root, "serve.mjs"), ...args], {
      env: { SERVE_TEST_MARKER: "private-env" }, stdio: ["ignore", "pipe", "pipe"],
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
  const trace = join(root, "trace");
  return {
    root, install, queue, start, release, ...queue("first-job"),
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
