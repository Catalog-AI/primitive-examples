// Exercise the configured command in a disposable app, without starting PM2.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

async function waitFor(check) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail("Timed out waiting for the report worker");
}

const supported = ["darwin", "linux"].includes(process.platform);
test("SIGINT drains one report, restart finishes the next and bad input stops the loop", { skip: !supported }, async t => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "worker app ")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  mkdirSync(join(cwd, "pm2"));
  mkdirSync(join(cwd, "src"));
  const file = join(cwd, "pm2", "ecosystem.config.cjs");
  copyFileSync(new URL("./ecosystem.config.cjs", import.meta.url), file);
  copyFileSync(new URL("../src/report.ts", import.meta.url), join(cwd, "src", "report.ts"));
  const { apps } = createRequire(import.meta.url)(file);
  assert.equal(apps.length, 1);
  const [app] = apps;
  assert.equal(app.cwd, cwd);
  assert.equal(app.script, "/usr/bin/env");
  assert.equal(app.interpreter, "none");
  assert.equal(app.exec_mode, "fork");
  assert.equal(app.instances, 1);
  assert.equal(app.filter_env, true);
  assert.equal(app.watch, false);
  assert.equal(app.autorestart, false);
  assert.equal(app.treekill, false);
  assert.deepEqual(app.args.slice(0, 4), [process.execPath, "first-job/worker.mjs", "serve", "--timeout-ms"]);
  assert.ok(app.kill_timeout > Number(app.args[4]));

  const run = (args, input) => {
    const child = spawnSync(process.execPath, args, { cwd: app.cwd, input, env: {}, encoding: "utf8", timeout: 10_000 });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  };
  const cli = fileURLToPath(new URL("../../first-worker.mjs", import.meta.url));
  // Keep the first calculation active until the loop acknowledges SIGINT.
  writeFileSync(join(cwd, "gated.mjs"), `
    import { existsSync, writeFileSync } from "node:fs";
    import { setTimeout as sleep } from "node:timers/promises";
    import { buildReport } from "./src/report.ts";
    export async function calculate(input) {
      writeFileSync("started", String(process.ppid));
      while (!existsSync("release")) await sleep(10);
      return buildReport(input);
    }
  `);
  run([cli, "--init", "--from", "./gated.mjs#calculate"]);
  const worker = "first-job/worker.mjs";
  const sample = readFileSync(new URL("../sample.json", import.meta.url));
  run([worker, "request", "first"], sample);
  run([worker, "request", "second"], sample);
  const options = { cwd: app.cwd, env: {}, timeout: 15_000, killSignal: "SIGKILL" };
  const loop = spawn(app.script, app.args, options);
  const closed = once(loop, "close");
  let log = "";
  loop.stdout.on("data", chunk => { log += chunk; });
  try {
    const started = join(cwd, "started");
    await waitFor(() => existsSync(started) && readFileSync(started, "utf8") === String(loop.pid));
    assert.ok(loop.kill("SIGINT"));
    await waitFor(() => log.includes("Stopping."));
  } finally {
    writeFileSync(join(cwd, "release"), "");
    await closed;
  }
  assert.equal(loop.exitCode, 0);
  assert.match(log, /Stopped after 1 completed\./);
  assert.equal(JSON.parse(run([worker, "result", "first"])).p95Ms, 260);
  assert.deepEqual(JSON.parse(run([worker, "pending"])), { ids: ["second"], more: false });

  run([worker, "request", "bad"], "{}");
  const restart = spawnSync(app.script, app.args, { ...options, encoding: "utf8" });
  assert.ifError(restart.error);
  assert.equal(restart.status, 1, restart.stderr);
  assert.match(restart.stdout, /Completed 1\./);
  assert.equal(JSON.parse(run([worker, "result", "second"])).p95Ms, 260);
  assert.deepEqual(JSON.parse(run([worker, "pending"])), { ids: ["bad"], more: false });
});
