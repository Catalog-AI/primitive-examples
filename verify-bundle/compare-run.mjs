// Offline check for the trusted four-unit example and unedited CLI 0.2.0 / API records.
// No network calls. Only "prepare" creates a file, once, before the first submission.
import { deepStrictEqual as equal, ok, partialDeepStrictEqual as fields } from "node:assert";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [, , step, dir] = process.argv;
let stage = "usage: node compare-run.mjs plan|prepare|key|result PRIVATE_DIRECTORY";
function read(name) {
  stage = name + ".json";
  return JSON.parse(readFileSync(join(dir, stage), "utf8"));
}

function fingerprint(text) {
  return createHash("sha256").update(text).digest("hex");
}

function check() {
  ok(process.argv.length === 4 && ["plan", "prepare", "key", "result"].includes(step));
  stage = "expected target";
  const { JOBS_API_URL: baseUrl, JOBS_PROJECT_ID: projectId, JOBS_WORKSPACE_ID: workspaceId, JOBS_ENVIRONMENT: environment } = process.env;
  const hosted = baseUrl === "https://primitivesystems.dev";
  ok(hosted || /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(baseUrl));
  ok(/^ws_[a-f0-9]{32}$/.test(workspaceId) && /^prj_[a-f0-9]{32}$/.test(projectId));
  equal(environment, "development");
  const target = { baseUrl, projectId, environment };
  const backend = hosted ? "aws" : "local-docker";
  const scope = { projectId, environment, backend };
  const mode = hosted ? "hosted" : "sandbox-local";
  function receipt(file, operation, expected) {
    const data = read(file);
    fields(data, { schemaVersion: 1, operation, mode, backend, scope, ...expected });
    return data;
  }

  const { digest, bodyHash, output, rejectedInputs } = read("local");
  for (const value of [digest, bodyHash]) ok(/^[a-f0-9]{64}$/.test(value));
  equal(output, { cents: 500 });
  equal(rejectedInputs, 4);
  const deploy = receipt("doctor-deploy", "doctor", {
    ...target, workspaceId, status: "ok", version: "0.2.0",
  });
  equal([...deploy.scopes].sort(), ["deploy", "read"]);
  const settings = { name: "total", digest, timeoutSeconds: 30, maxAttempts: 2 };
  const plan = read("preview");
  fields(plan, { ...settings, schemaVersion: 1, operation: "deploy", status: "preview",
    entry: "jobs/total.ts", bodyHash, target, reservedSeconds: 180 });
  ok(/^plan_[a-f0-9]{32}$/.test(plan.planId));
  if (step === "plan") {
    if (hosted) ok(Date.parse(deploy.expiresAt) > Date.now());
    const before = receipt("before", "jobs", {});
    equal(before.items, []);
    stage = "preview.json";
    ok(Date.parse(plan.expiresAt) > Date.now());
    return { previewMatches: true, reservedSeconds: 180 };
  }

  const { versionId, scope: applied } = receipt("apply", "deploy", {
    status: "active", planId: plan.planId, name: "total", digest,
  });
  equal(applied.baseUrl, baseUrl);
  ok(/^ver_[a-f0-9]{32}$/.test(versionId));
  const me = read("me");
  fields(me, { workspaceId, ...scope });
  equal([...me.scopes].sort(), ["read", "run"]);
  if (hosted && step !== "result") ok(Date.parse(me.expiresAt) > Date.now());
  const jobs = read("published").items.filter(job => job.name === "total");
  equal(jobs.length, 1);
  equal(jobs[0].activeVersionId, versionId);
  const versions = jobs[0].versions.filter(v => v.id === versionId);
  equal(versions.length, 1);
  fields(versions[0], { ...settings, active: true });
  equal(versions[0].inputSchema, {
    type: "object", required: ["units"], additionalProperties: false,
    properties: { units: { type: "integer", minimum: 1, maximum: 1000 } },
  });

  const intent = { ...target, workspaceId, job: "total", reviewedVersion: versionId, input: { units: 4 } };
  if (step === "prepare") {
    stage = "new request.json (never replace a saved request)";
    const text = JSON.stringify({ ...intent, key: randomUUID() }) + "\n";
    writeFileSync(join(dir, "request.json"), text, { flag: "wx", mode: 0o600 });
    return { saved: true, submitted: false, requestSha256: fingerprint(text) };
  }
  stage = "request.json";
  const text = readFileSync(join(dir, stage), "utf8");
  const { key, ...saved } = JSON.parse(text);
  ok(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key));
  equal(saved, intent);
  equal(read("prepared"), { saved: true, submitted: false, requestSha256: fingerprint(text) });
  if (step === "key") return key;
  const { runId, createdAt } = receipt("receipt", "run", { versionId });
  ok(/^run_[a-f0-9]{32}$/.test(runId) && typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt)));
  const detail = read("detail");
  fields(detail, { id: runId, job: "total", versionId, createdAt, status: "succeeded",
    statusUrl: "/v1/runs/" + runId, lineage: null, error: null, usage: { settlementCount: 1 } });
  equal(detail.output, output);
  ok(Array.isArray(detail.attempts) && [1, 2].includes(detail.attempts.length));
  fields(detail.attempts.at(-1), { status: "succeeded", exitCode: 0, launched: true });
  const verified = receipt("verify", "verify", { runId, status: "succeeded", platformVerified: true,
    attemptCount: detail.attempts.length, usage: { settlementCount: 1 } });
  equal(verified.attempts, detail.attempts);
  equal(verified.usage, detail.usage);
  return { backend, matchesSavedRecords: true, output, attempts: detail.attempts.length };
}

try {
  const result = check();
  // The submit block captures the key in a shell variable. Never log it.
  console.log(step === "key" ? result : JSON.stringify(result));
} catch {
  // Never echo an assertion diff, a path, a response body or the request key.
  console.error("Cannot confirm. Check " + stage);
  process.exitCode = 1;
}
