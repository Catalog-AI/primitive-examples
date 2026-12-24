// One trusted operator, one private records directory, one development run.
// Only submit can create a run. Never retry an uncertain submission.
import { ok } from "node:assert/strict";
import { hash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { timestamp } from "./review-upload.mjs";
import { isDeepStrictEqual as same } from "node:util";
import { Jobs } from "@primitivesystemsdev/sdk";
import { parseJobInput } from "../check-job-input.mjs";
import spec from "./src/latency.json" with { type: "json" };
import job from "./src/latency.ts";
import { buildReport } from "./src/report.ts";

const baseUrl = "https://primitivesystems.dev";
const environment = "development";
const { JOBS_API_KEY: apiKey, JOBS_PROJECT_ID: projectId, JOBS_WORKSPACE_ID: workspaceId } = process.env;
const [action, dir, id, flag, approval, ...extra] = process.argv.slice(2);
const sha = data => hash("sha256", data);
const digest = value => sha(JSON.stringify(value));
const source = name => readFileSync(new URL("./src/" + name, import.meta.url));
// Fail closed if this prepaid example's limits or rates change. This is not a server-side cap.
const quote = {
  reservedSeconds: 180, costMicroUsd: 18000, incrementalMicroUsd: 0,
  minimumCreditMicroUsd: 6000, maxCreditMicroUsd: 18000, microUsdPerSecond: 100,
};
const privateDir = path => {
  const stat = lstatSync(path);
  ok(stat.isDirectory() && !(stat.mode & 0o077));
};
const read = path => {
  const stat = lstatSync(path);
  ok(stat.isFile() && stat.size <= 512 * 1024);
  return JSON.parse(readFileSync(path, "utf8"));
};
const save = (file, data) => writeFileSync(join(dir, "run", file), JSON.stringify(data), {
  flag: "wx", mode: 0o600, flush: true,
});

// Use read DIR RUN_ID --reviewed REVIEW_SHA256 < original.json on a fresh machine.
// Get both values independently from the operator, never from the records being checked.
const portable = action === "read" && flag === "--reviewed";
const validDigest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
let step = "Use review DIR LOCAL_ID, submit DIR LOCAL_ID --use-credit REVIEW_SHA256, read DIR [RUN_ID] or read DIR RUN_ID --reviewed REVIEW_SHA256.";

async function inputBytes() {
  ok(!process.stdin.isTTY);
  const parts = [];
  let length = 0;
  for await (const part of process.stdin) {
    length += part.length;
    ok(length <= 262144);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function boundRequest(localId, bytes) {
  const parsed = parseJobInput(bytes);
  const input = job.input.parse(parsed);
  ok(same(input, parsed));
  const expected = buildReport(input);
  return { localId, inputSha256: sha(bytes), resultSha256: digest(expected), input, expected };
}

async function localRequest(localId) {
  step = "Check the completed local request, original function, input bytes and saved result.";
  ok(typeof localId === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(localId));
  const queue = join(import.meta.dirname, "first-job");
  const file = join(queue, "requests.sqlite");
  ok(lstatSync(queue).isDirectory() && lstatSync(file).isFile());
  const binding = read(join(queue, "job.json"));
  ok(same(binding, { spec: "./src/report.ts#buildReport", sha256: sha(source("report.ts")) }));
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  let row;
  try {
    row = db.prepare("SELECT binding, input, result, sha256 FROM requests WHERE id = ?").get(localId);
  } finally {
    db.close();
  }
  ok(row?.binding === JSON.stringify(binding) && typeof row.result === "string" && sha(row.result) === row.sha256);
  ok(typeof row.input === "string");
  const bytes = Buffer.from(row.input);
  const local = boundRequest(localId, bytes);
  ok(JSON.stringify(local.expected) === row.result);
  if (action !== "read") ok(bytes.equals(await inputBytes()));
  return local;
}

function deployment() {
  step = "Check the development target, reviewed files, deployment receipt and reservation.";
  ok(/^prj_[a-f0-9]{32}$/.test(projectId) && /^ws_[a-f0-9]{32}$/.test(workspaceId));
  const preview = read(join(dir, "preview.json"));
  const deployed = read(join(dir, "deployed.json"));
  const { planId, versionId, digest, scope } = deployed;
  ok(typeof planId === "string" && /^plan_[a-f0-9]{32}$/.test(planId));
  ok(typeof versionId === "string" && /^ver_[a-f0-9]{32}$/.test(versionId));
  ok(validDigest(digest) && validDigest(preview.bodyHash));
  for (const target of [preview.target, scope]) {
    ok(target.baseUrl === baseUrl && target.projectId === projectId && target.environment === environment &&
      (target.workspaceId === undefined || target.workspaceId === workspaceId));
  }
  for (const record of [preview, deployed]) {
    ok(record.schemaVersion === 1 && record.operation === "deploy" && record.name === "latency" &&
      record.planId === planId && record.digest === digest);
  }
  ok(deployed.mode === "hosted" && deployed.status === "active" &&
    deployed.backend === "aws" && scope.backend === "aws");
  ok(preview.mode === "offline" && preview.backend === "local-process");
  ok(preview.status === "preview" && preview.entry === "jobs/latency.ts" && preview.files.length === 4);
  for (const name of ["latency.ts", "report.ts", "latency.json"]) {
    const item = preview.files.find(f => f.file === "jobs/" + name);
    const data = source(name);
    ok(item?.digest === sha(data) && item.bytes === data.length);
  }
  const sdk = preview.files.find(f => f.file === "node_modules/@primitivesystemsdev/sdk/index.mjs");
  const sdkBytes = readFileSync(new URL(import.meta.resolve("@primitivesystemsdev/sdk")));
  ok(sdk?.digest === sha(sdkBytes) && sdk.bytes === sdkBytes.length);
  ok(job.name === spec.name && job.timeoutSeconds === spec.timeoutSeconds && job.maxAttempts === spec.maxAttempts);
  ok(spec.name === "latency" && spec.timeoutSeconds === 30 && spec.maxAttempts === 2 &&
    preview.timeoutSeconds === spec.timeoutSeconds && preview.maxAttempts === spec.maxAttempts);
  ok(preview.priceRevision === "usage-usd-1" && preview.reservedSeconds === quote.reservedSeconds &&
    preview.maxCreditMicroUsd === quote.maxCreditMicroUsd && preview.maxIncrementalMicroUsd === 0);
  return { baseUrl, workspaceId, projectId, environment, job: spec.name, planId, versionId, digest,
    previewSha256: sha(JSON.stringify(preview)), deploymentSha256: sha(JSON.stringify(deployed)),
    timeoutSeconds: spec.timeoutSeconds, maxAttempts: spec.maxAttempts, priceRevision: preview.priceRevision, quote };
}

async function connect(plan) {
  step = "Check the hosted identity, key scopes and original development project.";
  ok(apiKey?.trim() && (process.env.JOBS_API_URL ?? baseUrl) === baseUrl &&
    (process.env.JOBS_ENVIRONMENT ?? environment) === environment);
  const jobs = new Jobs({ apiKey, baseUrl, retries: 0 });
  const me = await jobs.me();
  ok(me.backend === "aws" && me.workspaceId === workspaceId && me.projectId === projectId &&
    me.environment === environment && (me.expiresAt === null || timestamp(me.expiresAt) > Date.now()));
  const scopes = me.scopes.toSorted();
  ok(same(scopes, ["read", "run"]) || (action !== "submit" && same(scopes, ["read"])));

  if (action !== "read") {
    step = "The current estimate must match the reviewed prepaid reservation.";
    const estimate = await jobs.estimate({ timeoutSeconds: spec.timeoutSeconds, maxAttempts: spec.maxAttempts });
    ok(same(estimate, quote));
  }
  step = "Check the reviewed latency version, schema, digest and limits.";
  const matches = (await jobs.jobs.list()).items.filter(item => item.name === spec.name);
  ok(matches.length === 1);
  const versions = matches[0].versions.filter(v => v.id === plan.versionId);
  const [v] = versions;
  ok(versions.length === 1 && v.name === spec.name && v.digest === plan.digest &&
    v.timeoutSeconds === spec.timeoutSeconds && v.maxAttempts === spec.maxAttempts && same(v.inputSchema, spec.inputSchema));
  // A later activation must not redirect a read of the original version.
  if (action !== "read") {
    ok(v.active === true && matches[0].activeVersionId === v.id);
    ok(matches[0].versions.filter(item => item.active === true).length === 1);
  }
  return jobs;
}

function checkReceipt(receipt, plan) {
  ok(typeof receipt.id === "string" && /^run_[a-f0-9]{32}$/.test(receipt.id) &&
    receipt.job === plan.job && receipt.versionId === plan.versionId &&
    receipt.statusUrl === "/v1/runs/" + receipt.id &&
    Number.isFinite(timestamp(receipt.createdAt)));
  ok(["queued", "starting", "running", "retry_wait", "cancel_requested", "succeeded",
    "failed", "cancelled", "timed_out"].includes(receipt.status));
}

async function start() {
  step = "This directory already has a request. Keep run/ and check the saved receipt.";
  ok(!existsSync(join(dir, "run")));
  const plan = { ...deployment(), ...await localRequest(id) };
  const reviewSha256 = digest(plan);
  step = "The approved request changed. Review it again before submitting.";
  if (action === "submit") ok(approval === reviewSha256);
  const jobs = await connect(plan);
  if (action === "review") {
    const { input, expected, ...summary } = plan;
    return { ...summary, reviewSha256, warning: "The active version and price can change before acceptance." };
  }

  step = "Cannot claim this request. Keep run/ and check the original receipt.";
  mkdirSync(join(dir, "run"), { mode: 0o700 });
  const request = { plan, reviewSha256, idempotencyKey: randomUUID() };
  save("request.json", request);
  step = "Submission uncertain. Keep run/request.json and reconcile. Do not submit again.";
  const reply = await jobs.runs.create(plan.job, { input: plan.input, idempotencyKey: request.idempotencyKey });
  const { id: runId, job, versionId, status, statusUrl, createdAt } = reply;
  const receipt = { id: runId, job, versionId, status, statusUrl, createdAt };
  try {
    checkReceipt(receipt, plan);
    save("receipt.json", { receipt, binding: digest([request, receipt]) });
  } catch {
    // A version may activate between the last check and the POST. Preserve the ID only.
    if (typeof runId === "string" && /^run_[a-f0-9]{32}$/.test(runId)) {
      save("reconcile.json", { runId });
      step = "Unconfirmed receipt. Reconcile the ID in run/reconcile.json. Do not submit again.";
    }
    throw Error(step);
  }
  return { runId: receipt.id, status: "accepted" };
}

async function readResult() {
  step = "A matching saved request and receipt are required. Reconcile a missing receipt.";
  privateDir(join(dir, "run"));
  const request = read(join(dir, "run/request.json"));
  const { receipt, binding } = read(join(dir, "run/receipt.json"));
  ok(binding === digest([request, receipt]) && request.reviewSha256 === digest(request.plan));
  ok(typeof request.idempotencyKey === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(request.idempotencyKey));
  ok(id === undefined || id === receipt.id);
  step = "Check the original run ID, approved digest, exact input bytes and reviewed records.";
  if (portable) ok(id === receipt.id && approval === request.reviewSha256);
  const deploy = deployment();
  step = "Provide the original input bytes and approved digest for this exact run.";
  const local = portable
    ? boundRequest(request.plan.localId, await inputBytes())
    : await localRequest(request.plan.localId);
  const plan = { ...deploy, ...local };
  step = "The saved request or receipt differs from the reviewed plan.";
  ok(same(plan, request.plan) && digest(plan) === request.reviewSha256);
  checkReceipt(receipt, plan);
  const jobs = await connect(plan);
  step = "Cannot confirm the original run. Keep the receipt and check access.";
  const run = await jobs.runs.get(receipt.id);
  checkReceipt(run, plan);
  ok(run.id === receipt.id && run.createdAt === receipt.createdAt);
  if (run.finishedAt === null) return { runId: run.id, status: "pending" };
  step = "Check the finished run, reservation and unexpired report against the local result.";
  ok(run.status === "succeeded" && run.error === null && timestamp(run.finishedAt) >= timestamp(run.createdAt));
  // The reported cost is provisional until the reservation settles.
  if (run.usage.settledAt === null) return { runId: run.id, status: "pending" };
  ok(timestamp(run.usage.settledAt) >= timestamp(run.createdAt));
  ok(run.usage.reservedSeconds === quote.reservedSeconds && run.usage.priceRevision === plan.priceRevision &&
    Number.isSafeInteger(run.costMicroUsd) && run.costMicroUsd >= 0 && run.costMicroUsd <= quote.maxCreditMicroUsd);
  ok(run.contentExpiresAt === undefined || timestamp(run.contentExpiresAt) > Date.now());
  ok(same(run.output, plan.expected));
  return run.output;
}

try {
  ok(dir && !extra.length);
  if (action === "read") ok(flag === undefined || (portable && id && validDigest(approval)));
  else if (action === "review") ok(id && flag === undefined);
  else ok(action === "submit" && id && flag === "--use-credit" && validDigest(approval));
  privateDir(dir);
  console.log(JSON.stringify(await (action === "read" ? readResult() : start())));
} catch {
  console.error(step);
  process.exitCode = 1;
}
