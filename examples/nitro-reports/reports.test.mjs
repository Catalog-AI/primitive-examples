import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { create, nitro } from "./create.mjs";

test("overlapping Nitro tasks share a pickup, each report keeps its own result", t => {
  const temp = mkdtempSync(join(import.meta.dirname, ".test-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const app = join(temp, "reports");
  create(app);
  copyFileSync(new URL("fixtures/echo.ts", import.meta.url), join(app, "server/tasks/echo.ts"));
  copyFileSync(new URL("fixtures/pair.post.ts", import.meta.url), join(app, "server/api/pair.post.ts"));

  // Each request runs in a fresh Nitro process and returns only after it exits.
  function request(method, path, status) {
    const run = spawnSync(process.execPath, [
      nitro, "fetch", "--no-dev", "-i", "-X", method, path,
    ], { cwd: app, encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
    assert.ifError(run.error);
    assert.equal(run.status, status >= 400 ? 22 : 0, run.stderr);
    const [headers, body] = run.stdout.split(/\r?\n\r?\n/);
    assert.equal(Number(headers.split(" ")[1]), status, run.stdout);
    if (status === 202) assert.ok(headers.includes(`location: ${path}`));
    return JSON.parse(body);
  }

  const east = "/api/reports/east";
  const west = "/api/reports/west";
  request("GET", east, 404);
  const first = request("PUT", east, 202);
  assert.deepEqual(first, { id: "east", status: "pending" });
  assert.deepEqual(request("PUT", east, 202), first);
  request("GET", west, 404);
  const second = request("PUT", west, 202);
  assert.deepEqual(second, { id: "west", status: "pending" });

  const { inline, pickups } = request("POST", "/api/pair", 200);
  assert.deepEqual(inline, ["east", "east"]);
  assert.equal(pickups[0].id, "east");
  assert.deepEqual(pickups[1], pickups[0]);
  assert.deepEqual(request("GET", west, 202), second);

  const done = request("GET", east, 200);
  assert.deepEqual(done.result, { region: "East", requests: 3, p95Ms: 230, overBudget: 1 });
  assert.deepEqual(request("PUT", east, 200), done);
  const json = JSON.stringify(done.result);
  assert.equal(done.bytes, Buffer.byteLength(json));
  assert.equal(done.sha256, hash("sha256", json));

  // A failed pickup must not acknowledge west or change the saved east result.
  const module = join(app, "report.ts");
  renameSync(module, module + ".offline");
  request("POST", "/api/pair", 503);
  assert.deepEqual(request("GET", west, 202), second);
  assert.deepEqual(request("GET", east, 200), done);
  renameSync(module + ".offline", module);

  const next = request("POST", "/api/pair", 200);
  assert.equal(next.pickups[0].id, "west");
  assert.deepEqual(request("GET", west, 200).result,
    { region: "West", requests: 4, p95Ms: 175, overBudget: 0 });
  assert.deepEqual(request("POST", "/api/pair", 200).pickups,
    [{ status: "idle" }, { status: "idle" }]);
});
