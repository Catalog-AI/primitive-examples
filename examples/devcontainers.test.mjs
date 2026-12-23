import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const create = fileURLToPath(new URL("./devcontainers/create.mjs", import.meta.url));

function run(cwd, ...args) {
  return execFileSync(process.execPath, args, {
    cwd, env: {}, encoding: "utf8", stdio: "pipe", timeout: 30_000,
  });
}

function fresh(t) {
  const dir = mkdtempSync(join(tmpdir(), "worker project "));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test("a new process finds the request and the generator cannot replace it", (t) => {
  const dir = fresh(t);
  run(dir, create);
  const root = join(dir, "first-worker");
  const worker = (...args) => JSON.parse(run(join(root, "first-export"), "worker.mjs", ...args));
  assert.deepEqual(readdirSync(root).sort(), [".devcontainer", "FIRST-WORKER.md", "first-export"]);
  assert.equal(worker("request", "november", "2026-11").status, "pending");
  assert.throws(() => run(dir, create, "--template"), /already exists/);
  const result = worker("work-next");
  assert.equal(result.id, "november");
  assert.equal(result.status, "succeeded");
  assert.equal(result.rows, 100_000);
  assert.equal(result.bytes, 2_377_880);
  assert.deepEqual(worker("work-next"), { status: "idle" });
  assert.deepEqual(worker("status", "november"), result);
});

test("packaging adds only template metadata and no startup commands", (t) => {
  const local = fresh(t);
  const collection = fresh(t);
  run(local, create);
  run(collection, create, "--template");
  const dir = join(collection, "first-worker");
  const json = (file) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  assert.equal(json("devcontainer-template.json").id, "first-worker");
  const config = json(".devcontainer/devcontainer.json");
  assert.deepEqual(Object.keys(config).sort(), ["image", "name", "remoteUser"]);
  assert.match(config.image, /^node:24\.\d+\.\d+-bookworm@sha256:[a-f0-9]{64}$/);
  assert.equal(config.remoteUser, "node");
  const source = join(local, "first-worker");
  const paths = (cwd) => readdirSync(cwd, { recursive: true }).sort();
  const files = paths(source);
  assert.deepEqual(paths(dir), [...files, "devcontainer-template.json"].sort());
  for (const file of files) {
    const a = join(source, file);
    if (lstatSync(a).isDirectory()) continue;
    const b = join(dir, file);
    assert.ok(lstatSync(a).isFile() && lstatSync(b).isFile(), file);
    assert.deepEqual(readFileSync(a), readFileSync(b), file);
  }
});
