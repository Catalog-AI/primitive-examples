// Run with Node 24.24+ on the 24.x line: node --test requests.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = (path) => fileURLToPath(new URL(path, import.meta.url));
const sample = readFileSync(source("./sample.json"));
const startDirectory = process.cwd();
const root = realpathSync(mkdtempSync(join(tmpdir(), "report-requests-")));

after(() => {
  process.chdir(startDirectory);
  rmSync(root, { recursive: true, force: true });
});

function run(...args) {
  const child = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 30_000 });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
}
const workNext = () => run("first-job/worker.mjs", "work-next");
const load = (path) => import(pathToFileURL(join(process.cwd(), path)).href);

// Create a new app directory and work from it, as the generated commands do.
function enterApp(name) {
  const app = join(root, name);
  mkdirSync(join(app, "src"), { recursive: true, mode: 0o700 });
  copyFileSync(source("./result.mts"), join(app, "result.mts"));
  copyFileSync(source("./requests.mts"), join(app, "requests.mts"));
  copyFileSync(source("./src/report.ts"), join(app, "src/report.ts"));
  writeFileSync(join(app, "package.json"), '{"private":true,"type":"module"}\n');
  process.chdir(app);
}

async function generatedApp(name) {
  enterApp(name);
  run(source("../first-worker.mjs"), "--init", "--from", "./src/report.ts#buildReport");
  return (await load("requests.mts")).handleReportRequest;
}

// Replace only the client, to force failures and record every call.
async function stubbedApp(name) {
  enterApp(name);
  mkdirSync("first-job");
  writeFileSync("first-job/client.mjs", `
    export const state = { outcome: "unknown", calls: [] };
    const answer = (...call) => {
      state.calls.push(call);
      return Promise.resolve({ ok: false, outcome: state.outcome });
    };
    export const requestJob = (id, input) => answer("request", id, Buffer.from(input));
    export const readJobStatus = (id) => answer("status", id);
  `);
  const { state } = await load("first-job/client.mjs");
  return { state, handle: (await load("requests.mts")).handleReportRequest };
}

const get = (path, headers) => new Request(`https://app.example${path}`, { headers });
const post = (path, body, type = "application/json") =>
  new Request(`https://app.example${path}`, { method: "POST", headers: { "content-type": type }, body });

// Compare the whole body so that an added ID, digest or result fails the test.
async function expectReply(response, status, body, location = null) {
  assert.deepEqual(await response.json(), body);
  assert.equal(response.status, status);
  assert.equal(response.headers.get("location"), location);
  assert.equal(response.headers.get("cache-control"), "no-store");
}
const pending = { status: "pending" };
const succeeded = { status: "succeeded" };
const unavailable = { error: "status_unavailable" };

test("an installed handler uses the selected app queue for saves, status and downloads", async () => {
  await generatedApp("bound/report-worker"); // The installed sample has its own first-job.
  process.chdir("..");
  const { bindReportWorker } = await load("report-worker/requests.mts");
  const accepts = value => Array.isArray(value) && value.length > 0 && value.every(Number.isSafeInteger);
  const path = "/reports/total";
  await assert.rejects(bindReportWorker("first-job", accepts)); // No fallback to the sample.
  await assert.rejects(bindReportWorker("report-worker/first-job", accepts), TypeError);
  await assert.rejects(bindReportWorker("first-job"), TypeError);

  writeFileSync("totals.mts", "export function total(ns: number[]) { return ns.reduce((a, b) => a + b, 0); }");
  const init = [source("../first-worker.mjs"), "--init", "--from", "./totals.mts#total"];
  run(...init);
  run(...init, "--name", "next");
  const current = await bindReportWorker("first-job", accepts);
  const next = await bindReportWorker("first-job-next", accepts, "/totals");
  const second = "/totals/total";
  await expectReply(await current(post(second, "[1]"), "user-a"), 404, { error: "not_found" });
  await expectReply(await next(post(path, "[1]"), "user-a"), 404, { error: "not_found" });
  await expectReply(await next(post("/totals-old/total", "[1]"), "user-a"), 404, { error: "not_found" });
  await assert.rejects(bindReportWorker("first-job-next", accepts, "//other"), TypeError);
  await assert.rejects(bindReportWorker("first-job-next", accepts, "/totals/"), TypeError);
  await expectReply(await next(post(second, "[1,2]"), " "), 401, { error: "unauthenticated" });
  await expectReply(await next(post(second, sample), "user-a"), 400, { error: "invalid_report" });
  await expectReply(await current(post(path, "[1,2]"), "user-a"), 202, pending, path);
  await expectReply(await next(post(second + "?source=app", "[3,4]"), "user-a"), 202, pending, second);
  await expectReply(await next(post(second, "[3,4]"), "user-a"), 202, pending, second);
  run("first-job-next/worker.mjs", "work-next");
  await expectReply(await current(get(path), "user-a"), 202, pending);
  await expectReply(await next(get(second), "user-a"), 200, succeeded);
  await expectReply(await next(post(second + "/confirm", "[3,4]"), "user-a"), 200, succeeded, second);
  await expectReply(await next(get(second + "/result"), "user-b"), 503, unavailable);
  assert.equal(await (await next(get(second + "/result"), "user-a")).json(), 7);
  assert.equal(existsSync("report-worker/first-job/requests.sqlite"), false);
});

test("keeps two users' jobs separate under the same report ID", async () => {
  const handle = await generatedApp("two-users");
  const path = "/reports/november";

  await expectReply(await handle(post(path, sample), "user-a"), 202, pending, path);
  await expectReply(await handle(get(path), "user-a"), 202, pending);

  const download = path + "/result";
  await expectReply(await handle(post(download, sample), "user-a"), 405, { error: "method_not_allowed" });
  await expectReply(await handle(get(download), "user-a"), 202, pending);

  // User B sees the same reply for A's report as for one that nobody requested.
  await expectReply(await handle(get(path), "user-b"), 503, unavailable);
  await expectReply(await handle(get("/reports/unused"), "user-b"), 503, unavailable);
  const claimsA = get(`${path}?userId=user-a`, { "x-user-id": "user-a" });
  await expectReply(await handle(claimsA, "user-b"), 503, unavailable);

  workNext();
  await expectReply(await handle(get(path), "user-a"), 200, succeeded);
  await expectReply(await handle(get(path), "user-b"), 503, unavailable);

  await expectReply(await handle(get(download + "?userId=user-a"), "user-b"), 503, unavailable);
  const report = await handle(get(download), "user-a");
  assert.equal(report.status, 200);
  assert.equal(report.headers.get("cache-control"), "no-store");
  assert.equal(report.headers.get("content-disposition"), 'attachment; filename="report.json"');
  assert.equal(report.headers.get("content-type"), "application/json");
  const original = '{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}';
  assert.equal(await report.text(), original);

  // B can use the same public ID with different input. A body field cannot change the owner.
  const inputB = JSON.stringify({ userId: "user-a", region: "Oslo", budgetMs: 50, durationsMs: [40, 60] });
  await expectReply(await handle(post(path, inputB), "user-b"), 202, pending, path);
  await expectReply(await handle(get(path), "user-b"), 202, pending);
  await expectReply(await handle(get(download), "user-b"), 202, pending);
  workNext();
  assert.equal((await (await handle(get(download), "user-b")).json()).region, "Oslo");
  assert.equal(await (await handle(get(download), "user-a")).text(), original);
});

test("checks a lost reply against the owner's exact bytes without creating a report", async () => {
  const handle = await generatedApp("confirm");
  const path = "/reports/november";
  const confirm = path + "/confirm";
  const changed = Buffer.concat([sample, Buffer.from("\n")]);
  const conflict = { error: "id_conflict" };

  await expectReply(await handle(post(confirm, sample), "user-a"), 503, unavailable);
  assert.equal(existsSync("first-job/requests.sqlite"), false);
  await handle(post(path, sample), "user-a"); // Lose the reply.
  await expectReply(await handle(get(confirm), "user-a"), 405, { error: "method_not_allowed" });
  await expectReply(await handle(post(confirm, sample), "user-b"), 503, unavailable);
  await expectReply(await handle(post(confirm, sample), "user-a"), 200, pending, path);
  await expectReply(await handle(post(confirm, changed), "user-a"), 409, conflict);
  await expectReply(await handle(post(path, changed), "user-a"), 409, conflict);
  workNext();
  await expectReply(await handle(post(confirm, sample), "user-a"), 200, succeeded, path);
  await expectReply(await handle(get(path), "user-b"), 503, unavailable);
});

test("replays a POST after a lost response without adding a job", async () => {
  const handle = await generatedApp("replay");
  const [first, second] = ["/reports/first", "/reports/second"];

  await handle(post(first, sample), "user-a"); // The caller never sees this response.
  await expectReply(await handle(post(first, sample), "user-a"), 202, pending, first);
  await expectReply(await handle(post(second, sample), "user-a"), 202, pending, second);

  // An extra job would use one of these two runs and leave a report pending.
  workNext();
  workNext();
  await expectReply(await handle(get(first), "user-a"), 200, succeeded);
  await expectReply(await handle(get(second), "user-a"), 200, succeeded);
  await expectReply(await handle(post(first, sample), "user-a"), 200, succeeded, first);
});

test("rejects bad requests before calling the client", async () => {
  const { handle, state } = await stubbedApp("invalid");
  const path = "/reports/november";
  const invalid = { error: "invalid_report" };
  const valid = { region: "Oslo", budgetMs: 50, durationsMs: [40] };

  for (const body of [
    "", "{", "null", "[]", "{}",
    Buffer.from([0x22, 0xff, 0x22]), // Not UTF-8.
    JSON.stringify({ ...valid, region: " " }),
    JSON.stringify({ ...valid, budgetMs: "50" }),
    JSON.stringify({ ...valid, durationsMs: [] }),
    JSON.stringify({ ...valid, durationsMs: [40, -1] }),
    '{"region":"Oslo","budgetMs":1e999,"durationsMs":[40]}',
  ]) await expectReply(await handle(post(path, body), "user-a"), 400, invalid);

  await expectReply(await handle(post(path, " ".repeat(262_145)), "user-a"), 413, { error: "too_large" });
  await expectReply(await handle(post(path, sample, "text/plain"), "user-a"), 415, { error: "json_required" });
  await expectReply(await handle(post("/reports/Not_Valid", sample), "user-a"), 404, { error: "not_found" });
  await expectReply(await handle(post(path, sample), ""), 401, { error: "unauthenticated" });
  assert.deepEqual(state.calls, []);
});

test("reports an unconfirmed save without retrying or checking status", async () => {
  const { handle, state } = await stubbedApp("unknown");
  const path = "/reports/november";

  // No checked methods in this older client. A confirmation must never fall back to a save.
  await expectReply(await handle(post(path + "/confirm", sample), "user-a"), 503, unavailable);
  assert.deepEqual(state.calls, []);
  await expectReply(await handle(post(path, sample), "user-a"), 503, { error: "save_unknown" });
  assert.equal(state.calls.length, 1);
  const [method, id, bytes] = state.calls[0];
  assert.equal(method, "request");
  assert.deepEqual(bytes, sample);

  // A replay reaches the same job. Another user's request does not.
  await handle(post(path, sample), "user-a");
  await handle(post(path, sample), "user-b");
  assert.equal(state.calls[1][1], id);
  assert.notEqual(state.calls[2][1], id);

  state.outcome = "not_started";
  await expectReply(await handle(post(path, sample), "user-a"), 503, { error: "not_saved" });
  await expectReply(await handle(get(path), "user-a"), 503, unavailable);
  assert.deepEqual(state.calls.map(([name]) => name), ["request", "request", "request", "request", "status"]);
});
