// Exercise the configured command in a disposable app, without starting PM2.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const supported = ["darwin", "linux"].includes(process.platform);
test("one report finishes before the worker stops on bad input", { skip: !supported }, t => {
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
  assert.equal(app.script, process.execPath);
  assert.equal(app.interpreter, "none");
  assert.equal(app.exec_mode, "fork");
  assert.equal(app.instances, 1);
  assert.equal(app.watch, false);
  assert.equal(app.autorestart, false);
  assert.equal(app.treekill, false);
  assert.deepEqual(app.args.slice(0, 3), ["first-job/worker.mjs", "serve", "--timeout-ms"]);
  assert.ok(app.kill_timeout > Number(app.args[3]));

  const run = (args, input, expected = 0) => {
    const child = spawnSync(app.script, args, { cwd: app.cwd, input, env: {}, encoding: "utf8", timeout: 10_000 });
    assert.ifError(child.error);
    assert.equal(child.status, expected, child.stderr);
    return child.stdout;
  };
  const cli = fileURLToPath(new URL("../../first-worker.mjs", import.meta.url));
  run([cli, "--init", "--from", "./src/report.ts#buildReport"]);
  const worker = "first-job/worker.mjs";
  run([worker, "request", "first"], readFileSync(new URL("../sample.json", import.meta.url)));
  run([worker, "request", "bad"], "{}");
  assert.match(run(app.args, undefined, 1), /Completed 1\./);
  assert.equal(JSON.parse(run([worker, "result", "first"])).p95Ms, 260);
  assert.deepEqual(JSON.parse(run([worker, "pending"])), { ids: ["bad"], more: false });
});
