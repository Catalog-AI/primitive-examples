// Use Node 24.24+ on 24.x with the installed SDK 0.2.2. The transport is synthetic.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const sample = readFileSync(new URL("./sample.json", import.meta.url));
const projectId = "prj_" + "0".repeat(32);
const env = { JOBS_API_KEY: "fixture", JOBS_PROJECT_ID: projectId, JOBS_WORKSPACE_ID: "ws_" + "4".repeat(32) };
const create = "POST /v1/jobs/latency/runs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "hosted report "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let app = join(root, "app");
  const service = join(root, "synthetic-api");
  mkdirSync(service, { mode: 0o700 });
  const dir = join(root, "records");
  mkdirSync(dir, { mode: 0o700 });
  const sdk = dirname(fileURLToPath(import.meta.resolve("@primitivesystemsdev/sdk")));
  const installed = join(root, "node_modules/@primitivesystemsdev/sdk");
  mkdirSync(installed, { recursive: true });
  for (const name of ["LICENSE", "package.json", "index.mjs"]) copyFileSync(join(sdk, name), join(installed, name));
  const sources = ["report.ts", "latency.ts", "latency.json"];
  function copyApp() {
    mkdirSync(join(app, "src"), { recursive: true });
    for (const name of ["hosted-report.mjs", "latency-fixture.mjs", "review-upload.mjs",
      "../check-job-input.mjs", ...sources.map(s => "src/" + s)]) {
      copyFileSync(join(import.meta.dirname, name), join(app, name));
    }
  }
  copyApp();
  function restart() {
    // Fresh code and SDK, separate private records, no local SQLite database.
    rmSync(app, { recursive: true });
    app = join(root, "fresh");
    copyApp();
  }
  function local(...args) {
    const child = spawnSync(process.execPath, args, { cwd: app, input: sample, env: {}, encoding: "utf8", timeout: 8000 });
    assert.equal(child.status, 0, child.stderr);
  }
  local(join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./src/report.ts#buildReport");
  local("first-job/worker.mjs", "request", "chosen");
  local("first-job/worker.mjs", "work-next", "--id", "chosen");
  local("first-job/worker.mjs", "request", "waiting");

  const target = { projectId, environment: "development", baseUrl: "https://primitivesystems.dev" };
  const deploy = { schemaVersion: 1, operation: "deploy", name: "latency", planId: "plan_" + "1".repeat(32), digest: "2".repeat(64) };
  const entry = (file, path) => {
    const data = readFileSync(path);
    return { file, digest: hash("sha256", data), bytes: data.length };
  };
  const files = sources.map(name => entry("jobs/" + name, join(app, "src", name)));
  files.push(entry("node_modules/@primitivesystemsdev/sdk/index.mjs", join(sdk, "index.mjs")));
  const save = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value));
  const read = file => JSON.parse(readFileSync(join(dir, file)));
  save("preview.json", {
    ...deploy, mode: "offline", backend: "local-process", bodyHash: "a".repeat(64), target, files, entry: "jobs/latency.ts", status: "preview", timeoutSeconds: 30, maxAttempts: 2,
    priceRevision: "usage-usd-1", reservedSeconds: 180, maxIncrementalMicroUsd: 0, maxCreditMicroUsd: 18000,
  });
  save("deployed.json", { ...deploy, backend: "aws", scope: { ...target, backend: "aws" }, status: "active", mode: "hosted", versionId: "ver_" + "3".repeat(32) });

  writeFileSync(join(service, "activation.json"), JSON.stringify(read("deployed.json")), { mode: 0o600 });

  let approval;
  function command(action, scenario = "", exit = 0, input = sample, name = "chosen", approved) {
    const args = ["--import", join(app, "latency-fixture.mjs"), join(app, "hosted-report.mjs"), action, dir];
    if (action !== "read") args.push(name);
    if (action === "submit" && scenario !== "unapproved") args.push("--use-credit", approval ?? "0".repeat(64));
    if (action === "read" && name !== "chosen") args.push(name);
    if (action === "read" && approved) args.push("--reviewed", approved);
    const child = spawnSync(process.execPath, args, {
      cwd: dir, input, encoding: "utf8", timeout: 8000, env: { ...env, SCENARIO: scenario, FIXTURE_SERVICE: service },
    });
    assert.ifError(child.error);
    assert.equal(child.status, exit, action + " " + scenario + " " + child.stderr);
    assert.doesNotMatch(child.stderr, /São Paulo|durationsMs|fixture/);
    if (exit) return assert.equal(child.stdout, "");
    const result = JSON.parse(child.stdout);
    if (action === "review") approval = result.reviewSha256;
    return result;
  }
  const calls = () => existsSync(join(service, "calls")) ? readFileSync(join(service, "calls"), "utf8").trim().split("\n") : [];
  return { dir, command, calls, read, save, restart, service, queue: join(app, "first-job/requests.sqlite") };
}

test("review and submit once, then read only the saved run after a restart", t => {
  const { command, calls, queue } = fixture(t);
  const before = readFileSync(queue);
  const review = command("review", "read-only");
  assert.equal(review.quote.maxCreditMicroUsd, 18000);
  assert.equal(review.localId, "chosen");
  assert.match(review.reviewSha256, /^[a-f0-9]{64}$/);
  assert.equal(review.input, undefined);
  assert.deepEqual(calls(), ["GET /v1/me", "POST /v1/estimates", "GET /v1/jobs"]);
  const { runId } = command("submit");
  const accepted = calls().length;
  assert.deepEqual(calls().slice(3), ["GET /v1/me", "POST /v1/estimates", "GET /v1/jobs", create]);
  command("read", "", 1, "", "run_" + "a".repeat(32));
  assert.equal(calls().length, accepted);
  assert.equal(command("read", "running").status, "pending");
  assert.equal(command("read", "unsettled").status, "pending");
  const expected = { region: "São Paulo", requests: 20, p95Ms: 260, overBudget: 2 };
  assert.deepEqual(command("read", "read-only", 0, "", runId), expected);
  assert.deepEqual(command("read", "changed"), expected);
  for (const scenario of ["wrong-scope", "wrong-code", "other", "expired", "failed", "gone", "wrong", "over"]) {
    command("read", scenario, 1);
  }
  assert.ok(calls().slice(accepted).every(route => route.startsWith("GET ")));
  const count = calls().length;
  command("submit", "", 1);
  assert.equal(calls().length, count);
  assert.equal(calls().filter(route => route === create).length, 1);
  assert.deepEqual(readFileSync(queue), before);
});

test("no run without exact local bytes, explicit approval, matching deployment, identity and quote", t => {
  const { command, calls, dir, read, save } = fixture(t);
  if (process.platform !== "win32") {
    chmodSync(dir, 0o755);
    command("review", "", 1);
    chmodSync(dir, 0o700);
  }
  command("submit", "unapproved", 1);
  command("submit", "", 1);
  command("review", "", 1, sample, "waiting");
  command("review", "", 1, Buffer.concat([sample, Buffer.from("\n")]));
  assert.deepEqual(calls(), []);
  command("review");
  for (const scenario of ["wrong-scope", "local", "old-key", "invalid-key", "read-only", "price", "incremental", "changed", "wrong-code", "wrong-schema"]) {
    command("submit", scenario, 1);
  }
  const deploy = read("deployed.json");
  for (const changes of [{ backend: "hosted" }, { scope: { ...deploy.scope, backend: "hosted" } }]) {
    save("deployed.json", { ...deploy, ...changes });
    command("review", "", 1);
  }
  save("deployed.json", { ...deploy, versionId: "ver_" + "7".repeat(32) });
  const before = calls();
  command("submit", "", 1);
  assert.deepEqual(calls(), before);
  save("deployed.json", deploy);
  const preview = read("preview.json");
  save("preview.json", { ...preview, maxCreditMicroUsd: 18001 });
  command("submit", "", 1);
  preview.files[0].digest = "0".repeat(64);
  save("preview.json", preview);
  command("submit", "", 1);
  assert.equal(calls().includes(create), false);
  assert.equal(existsSync(join(dir, "run")), false);
  preview.files[0].digest = hash("sha256", readFileSync(new URL("src/report.ts", import.meta.url)));
  save("preview.json", preview);
  command("submit", "claimed", 1);
  assert(existsSync(join(dir, "run")));
  assert.equal(calls().includes(create), false);
});

test("recheck the original request, receipt and local calculation before reading", t => {
  const { command, calls, read, save, queue } = fixture(t);
  command("review");
  command("submit");
  const before = calls();
  const file = "run/request.json";
  const request = read(file);
  save(file, { ...request, reviewSha256: "a".repeat(64) });
  command("read", "", 1);
  save(file, request);
  const receipt = read("run/receipt.json");
  const other = "run_" + "8".repeat(32);
  save("run/receipt.json", { ...receipt, receipt: { ...receipt.receipt, id: other, statusUrl: "/v1/runs/" + other } });
  command("read", "", 1);
  save("run/receipt.json", receipt);
  const db = new DatabaseSync(queue);
  try {
    const result = JSON.stringify({ p95Ms: 1 });
    db.prepare("UPDATE requests SET result = ?, sha256 = ? WHERE id = 'chosen'").run(result, hash("sha256", result));
  } finally {
    db.close();
  }
  command("read", "", 1);
  assert.deepEqual(calls(), before);
});

for (const scenario of ["lost", "race", "bad-url"]) {
  test("no retry after " + scenario, t => {
    const { command, calls, dir, service } = fixture(t);
    const { reviewSha256 } = command("review");
    command("submit", scenario, 1);
    assert.ok(existsSync(join(service, "accepted.json")));
    assert.equal(existsSync(join(dir, "run/request.json")), true);
    assert.equal(existsSync(join(dir, "run/receipt.json")), false);
    assert.equal(existsSync(join(dir, "run/reconcile.json")), scenario !== "lost");
    const count = calls().length;
    command("read", "", 1);
    command("read", "read-only", 1, sample, "run_" + "5".repeat(32), reviewSha256);
    command("submit", "", 1);
    assert.equal(calls().length, count);
    assert.equal(calls().filter(route => route === create).length, 1);
  });
}

test("recover from a fresh process with no SQLite file using independently retained approval and ID", t => {
  const { command, calls, restart, service, queue, read, save } = fixture(t);
  const { reviewSha256 } = command("review", "read-only");
  const { runId } = command("submit");
  assert.equal(JSON.parse(readFileSync(join(service, "accepted.json"))).id, runId);
  restart();
  assert.equal(existsSync(queue), false);
  const before = calls();
  assert.equal(before.filter(route => route === create).length, 1);
  const reopen = (exit, input = sample, id = runId, approved = reviewSha256) =>
    command("read", "read-only", exit, input, id, approved);

  command("read", "read-only", 1); // Never silently skip missing SQLite validation.
  reopen(1, sample, "chosen"); // No independent run ID.
  reopen(1, sample, "run_" + "f".repeat(32));
  reopen(1, sample, runId, "0".repeat(64));
  reopen(1, Buffer.concat([sample, Buffer.from("\n")]));
  reopen(1, Buffer.alloc(262145, 32));

  // Locally consistent rewrites still cannot replace the operator's approval.
  const request = read("run/request.json");
  const bound = read("run/receipt.json");
  const changed = structuredClone(request);
  changed.plan.localId = "other";
  changed.reviewSha256 = hash("sha256", JSON.stringify(changed.plan));
  save("run/request.json", changed);
  save("run/receipt.json", { receipt: bound.receipt, binding: hash("sha256", JSON.stringify([changed, bound.receipt])) });
  reopen(1);
  save("run/request.json", request);
  save("run/receipt.json", bound);
  assert.deepEqual(calls(), before);

  assert.deepEqual(reopen(0), { region: "São Paulo", requests: 20, p95Ms: 260, overBudget: 2 });
  assert.deepEqual(calls().slice(before.length), ["GET /v1/me", "GET /v1/jobs", "GET /v1/runs/" + runId]);
  assert.equal(calls().filter(route => route === create).length, 1);
});
