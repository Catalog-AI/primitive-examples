// node --test after-failure.test.mjs in a reviewed examples checkout.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const installer = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
const worker = "first-job/worker.mjs";
const marker = "private-example-value";
const source = `import { appendFileSync } from "node:fs";
export function report({ id, behavior }) {
  appendFileSync("calls.log", id + "\\n");
  console.error("${marker}");
  if (behavior === "fail") throw Error("${marker}");
  if (behavior === "noisy") process.stdout.write(" ");
  return { note: "${marker}" };
}`;

function setup(t) {
  const app = realpathSync(mkdtempSync(join(tmpdir(), "after failure ")));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const script = join(app, "after-failure.mjs");
  copyFileSync(new URL("./after-failure.mjs", import.meta.url), script);
  writeFileSync(join(app, "report.mjs"), source);
  function run(args, input, cwd = app) {
    const result = spawnSync(process.execPath, args, {
      cwd, input, encoding: "utf8", env: {}, timeout: 15_000, killSignal: "SIGKILL",
    });
    assert.ifError(result.error);
    return result;
  }
  function ok(args, input) {
    const result = run(args, input);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  function recover(args, code = 0, cwd) {
    const { status, stdout, stderr } = run([script, "bad-1", ...args], undefined, cwd);
    assert.equal(status, code, stderr);
    assert.ok(!(stdout + stderr).includes(marker));
    return { stdout, stderr };
  }
  const save = (id, behavior) => JSON.parse(ok([worker, "request", id], JSON.stringify({ id, behavior })));
  ok([installer, "--init", "--from", "./report.mjs#report"]);
  save("bad-1", "fail");
  assert.equal(run([worker, "work-next"]).status, 1);
  return {
    app, save, recover,
    calls: () => readFileSync(join(app, "calls.log"), "utf8").trim().split("\n"),
    queue: () => readFileSync(join(app, "first-job/requests.sqlite")),
    status: id => JSON.parse(ok([worker, "status", id])).status,
  };
}

test("only approved IDs run, even when another request arrives after review", t => {
  const { save, recover, calls, queue, status } = setup(t);
  for (const id of ["two", "three", "four"]) save(id);
  const before = queue();
  assert.deepEqual(JSON.parse(recover([]).stdout), {
    blocked: "bad-1", waiting: ["two", "three", "four"], more: false,
  });
  assert.deepEqual(queue(), before);
  save("late");
  for (const args of [[], ["two", "missing"], ["two", "two"], ["bad-1"], ["four", "two"]]) {
    assert.equal(recover(["--run", ...args], 1).stdout, "");
  }
  assert.deepEqual(calls(), ["bad-1"]);
  assert.equal(recover(["--run", "two", "four"]).stdout, "verified two\nverified four\n");
  assert.deepEqual(calls(), ["bad-1", "two", "four"]);
  for (const id of ["two", "four"]) assert.equal(status(id), "succeeded");
  for (const id of ["three", "late"]) assert.equal(status(id), "pending");
  assert.deepEqual(save("bad-1", "fail"), { id: "bad-1", status: "pending" });
  recover(["--run", "three", "four"], 1);
  assert.equal(status("three"), "pending");
});

test("a second error stops before later work, including after a saved but noisy reply", t => {
  const { save, recover, status, calls } = setup(t);
  save("two");
  save("three", "fail");
  save("four", "noisy");
  save("five");
  const failed = recover(["--run", "two", "three", "four"], 1);
  assert.equal(failed.stdout, "verified two\n");
  assert.match(failed.stderr, /status three/);
  assert.equal(status("three"), "pending");
  assert.equal(status("four"), "pending");
  assert.match(recover(["--run", "four", "five"], 1).stderr, /status four/);
  assert.equal(status("four"), "succeeded");
  assert.equal(status("five"), "pending");
  assert.deepEqual(calls(), ["bad-1", "two", "three", "four"]);
});

test("another app with the same IDs cannot be picked up from the wrong directory", t => {
  const first = setup(t);
  const second = setup(t);
  for (const app of [first, second]) app.save("two");
  first.recover(["--run", "two"], 1, second.app);
  for (const app of [first, second]) assert.deepEqual(app.calls(), ["bad-1"]);
});

test("IDs beyond the first page require a fresh review", t => {
  const { save, recover, calls } = setup(t);
  const ids = Array.from({ length: 20 }, (_, i) => "report-" + (i + 2));
  for (const id of ids) save(id);
  assert.deepEqual(JSON.parse(recover([]).stdout), {
    blocked: "bad-1", waiting: ids.slice(0, 19), more: true,
  });
  recover(["--run", ids[0], ids[19]], 1);
  assert.deepEqual(calls(), ["bad-1"]);
});
