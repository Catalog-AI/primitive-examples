// Run in temporary apps. Every HTTP call uses Fetch objects, never a listener.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const url = "https://app.invalid/report";
const revision = { key: "owner-a.v1", input: Buffer.from("[12, 30]\n") };
const changed = { ...revision, input: Buffer.from("[12,30]") };
const pending = [202, { status: "pending" }];
const unknown = [503, { status: "unknown" }];
const denied = [404, { status: "not_found" }];
const done = [200, { status: "succeeded", result: { total: 42 } }];

async function fixture(t, separate = false) {
  const cwd = mkdtempSync(join(tmpdir(), "job route "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (args, input) => execFileSync(process.execPath, args, { cwd, input, env: {}, timeout: 15_000 });
  const imports = join(cwd, "imports");
  writeFileSync(join(cwd, "job.mjs"), `
    import { appendFileSync } from "node:fs";
    appendFileSync(new URL("./imports", import.meta.url), "1");
    export const sum = ([a, b]) => ({ total: a + b, internal: "do not return" });
  `);
  const flags = separate ? ["--name", "reports", "--separate-state"] : [];
  run([cli, "--init", "--from", "./job.mjs#sum", ...flags]);
  const dir = join(cwd, separate ? "first-job-reports" : "first-job");
  const db = join(dir, separate ? "state" : ".", "requests.sqlite");
  const worker = (args, input) => JSON.parse(run([join(dir, "worker.mjs"), ...args], input));
  const { createJobHandler } = await import(pathToFileURL(join(dir, "route.mjs")));
  async function send(method, { lookup = () => revision, selectResult = ({ total }) => ({ total }), body } = {}) {
    const handle = createJobHandler({ lookup, selectResult });
    const response = await handle(new Request(url, { method, body }));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return [response.status, await response.json()];
  }
  return { db, imports, run, worker, send };
}

test("after a lost POST reply, a fresh app finds the approved request without running the job", async t => {
  const { db, imports, run, worker, send } = await fixture(t);
  assert.deepEqual(await send("GET"), unknown);
  assert.equal(existsSync(db), false);
  worker(["request", "older"], revision.input);
  assert.deepEqual(await send("GET"), unknown);
  assert.deepEqual(worker(["pending"]).ids, ["older"]);

  // The app owns the key and original file. Drop the POST reply and restart.
  const app = `
    import { readFileSync } from "node:fs";
    import { createJobHandler } from "./first-job/route.mjs";
    const [key, method] = process.argv.slice(1);
    const input = readFileSync(0);
    const handle = createJobHandler({ lookup: async () => ({ key, input }), selectResult: value => value.total });
    const response = await handle(new Request("https://app.invalid/report", { method }));
    if (method === "GET") console.log(JSON.stringify([response.status, await response.json()]));
  `;
  const invoke = method => run(["--input-type=module", "-e", app, revision.key, method], revision.input);
  invoke("POST");
  assert.deepEqual(JSON.parse(invoke("GET")), pending);
  renameSync(db, db + ".away");
  assert.deepEqual(await send("GET"), unknown);
  assert.equal(existsSync(db), false);
  renameSync(db + ".away", db);
  for (const method of ["POST", "GET"]) {
    assert.deepEqual(await send(method, { lookup: () => changed }), [409, { status: "conflict" }]);
  }
  assert.equal(existsSync(imports), false);
  assert.equal(worker(["work-checked", revision.key], revision.input).status, "succeeded");
  assert.deepEqual(JSON.parse(invoke("GET")), [200, { status: "succeeded", result: 42 }]);
  assert.deepEqual(await send("GET", { lookup: () => changed }), [409, { status: "conflict" }]);
  assert.deepEqual(await send("POST"), done);
  assert.deepEqual(worker(["pending"]).ids, ["older"]);
  assert.equal(readFileSync(imports, "utf8"), "1");
});

test("a named worker requires prepared state and rechecks access before returning a result", async t => {
  const { db, worker, send } = await fixture(t, true);
  assert.deepEqual(await send("PUT"), [405, { status: "method_not_allowed" }]);
  assert.deepEqual(await send("POST"), unknown);
  assert.equal(existsSync(db), false);
  worker(["prepare-state"]);
  assert.deepEqual(await send("POST", { lookup: () => null }), denied);
  assert.deepEqual(await send("POST", { body: "unexpected" }), [400, { status: "body_not_allowed" }]);
  assert.deepEqual(worker(["pending"]).ids, []);
  assert.deepEqual(await send("POST", { body: "" }), pending);
  worker(["work-checked", revision.key], revision.input);
  const otherOwner = { ...revision, key: "owner-b.v1" };
  assert.deepEqual(await send("GET", { lookup: () => otherOwner }), unknown);

  // A replayed save must also check permission to read after the projection.
  for (const [method, next] of [["GET", null], ["GET", changed], ["POST", otherOwner]]) {
    let current = revision;
    const actions = [];
    const response = await send(method, {
      lookup(_request, action) {
        actions.push(action);
        return current;
      },
      async selectResult({ total }) {
        current = next;
        return { total };
      },
    });
    assert.deepEqual(actions, [method === "POST" ? "save" : "read", "read"]);
    assert.deepEqual(response, next ? unknown : denied);
  }
  const fail = () => { throw new Error("private"); };
  assert.deepEqual(await send("GET", { lookup: fail }), unknown);
  for (const selectResult of [fail, () => undefined, () => 1n, () => "x".repeat(262145)]) {
    assert.deepEqual(await send("GET", { selectResult }), unknown);
  }
  assert.deepEqual(await send("GET"), done);
  assert.deepEqual(worker(["summary"]), { pending: 0, completed: 1 });
});
