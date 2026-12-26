// Node 24. No package installs. The CLI only sends requests with --run-free-sample.
import { createHash, randomUUID } from "node:crypto";
import { writeSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const origin = "https://primitivesystems.dev";
const job = "/v1/jobs/worker-crash/runs";
const jsonCap = 65536;
const fileCap = 1048576;
const tokenShape = /^[A-Za-z0-9_.-]{16,256}$/;
const active = [
  "queued",
  "starting",
  "running",
  "retry_wait",
  "cancel_requested",
];
const expectedCsv = Buffer.from(
  "id,total\n" +
    Array.from(
      { length: 200 },
      (_, i) => i + 1 + "," + (i + 1) * 10 + "\n",
    ).join(""),
);

// Messages are fixed strings and only the status comes from the response. Keep
// request URLs, IDs, credentials, upstream messages and raw exceptions out.
class TrialError extends Error {
  constructor(reason, status) {
    super(reason);
    this.status = status;
  }
}
const requireCheck = (valid, reason) => {
  if (!valid) throw new TrialError(reason);
};
const sanitize = (error) =>
  error instanceof TrialError
    ? error
    : new TrialError("Unexpected client failure");
const isId = (value, prefix) =>
  typeof value === "string" &&
  new RegExp("^" + prefix + "_[a-f0-9]{32}$").test(value);
const isCount = (value, low, high) =>
  Number.isSafeInteger(value) && value >= low && value <= high;

// Unread bodies are dropped without letting a cancel failure hide the status.
const discard = (reply) => {
  reply.body?.cancel().catch(() => {});
};

async function read(reply, cap) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of reply.body ?? []) {
      size += chunk.length;
      if (size > cap) break;
      chunks.push(chunk);
    }
  } catch {
    throw new TrialError("Network or TLS failure");
  }
  requireCheck(size <= cap, "Response exceeded its size limit");
  return Buffer.concat(chunks);
}

function parse(bytes) {
  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new TrialError("Response was not valid JSON");
  }
  requireCheck(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "Response was not a JSON object",
  );
  return value;
}

export function failureMessage(error, { workerCli = false } = {}) {
  const known = error instanceof TrialError;
  const status = known ? error.status : null;
  const cleanup =
    known && error.revoked
      ? "Deletion requested and token revocation confirmed."
      : known && error.stage === "admission"
        ? "The client did not receive a trial token it could use."
        : "Cleanup remains unconfirmed.";
  if (status === 429 || (known && error.cleanupLimited)) {
    const offline = workerCli
      ? "Replace the hosted flag with --json and omit any --save-csv option and filename to check SQLite retries locally. Expect one record with the same request ID and two with a changed ID. "
      : "From the examples repository root, run node examples/check.mjs for the local SQLite proof, or node --test examples/hosted-export.test.mjs for simulated API checks. ";
    return (
      "Free trial verification incomplete (HTTP 429). A request or capacity limit was reached. " +
      cleanup + " Stop submitting jobs. Do not open a new trial, switch keys or buy credits to retry. " +
      offline +
      "Report these as offline results. The hosted check is incomplete."
    );
  }
  return (
    "Free trial verification incomplete" +
    (status ? " (HTTP " + status + ")" : "") +
    ". " +
    (known ? error.message + ". " : "") +
    cleanup +
    " Do not resubmit blindly. Check service status and trial capacity. Unclaimed access expires within one hour."
  );
}

// A terminal write can fail if the tab closes. Use a synchronous write so
// report can handle that here, before the next request.
export function terminalProgress(text) {
  if (process.stderr.isTTY) writeSync(2, text + "\n");
}

export async function runFreeSample(options) {
  return (await runFreeSampleWithCsv(options)).receipt;
}

// Keep the downloaded bytes separate from the printable receipt. Release
// neither until all checks, including token revocation, have passed.
export async function runFreeSampleWithCsv({ request = fetch, wait = pause, progress } = {}) {
  async function report(text) {
    try {
      await progress?.(text);
    } catch {
      // Losing the display must not interrupt trial cleanup.
    }
  }
  let bearer;
  const call = async (
    path,
    { method = "GET", body, key, anonymous = false } = {},
  ) => {
    const headers = {};
    if (!anonymous && bearer) headers.Authorization = "Bearer " + bearer;
    if (body) headers["Content-Type"] = "application/json";
    if (key) headers["Idempotency-Key"] = key;
    let reply;
    try {
      // The deadline covers the whole exchange, including the body read.
      reply = await request(origin + path, {
        method,
        headers,
        body,
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new TrialError("Network or TLS failure");
    }
    if (reply.status === 429) {
      discard(reply);
      throw new TrialError("Rate or capacity limit", 429);
    }
    return reply;
  };
  async function load(path, options, status = 200, cap = jsonCap) {
    const reply = await call(path, options);
    if (reply.status !== status) {
      discard(reply);
      throw new TrialError("Unexpected HTTP status", reply.status);
    }
    return read(reply, cap);
  }
  const json = async (...args) => parse(await load(...args));
  let trial;
  report("Starting the hosted sample. This can take a few minutes.");
  try {
    trial = await json("/v1/trials", { method: "POST", body: "{}" }, 201);
    requireCheck(
      isId(trial.id, "tr") &&
        typeof trial.token === "string" &&
        tokenShape.test(trial.token),
      "Unexpected trial response",
    );
  } catch (error) {
    throw Object.assign(sanitize(error), { stage: "admission" });
  }
  bearer = trial.token;
  const trialPath = "/v1/trials/" + trial.id;
  let result, verifiedCsv, failure;
  const start = Date.now();
  try {
    requireCheck(
      trial.chargeMicroUsd === 0 && isCount(trial.remaining, 1, 10),
      "A free run is unavailable",
    );
    const submission = {
      method: "POST",
      key: randomUUID(),
      body: '{"input":{"rows":200}}',
    };
    const submit = () => json(job, submission, 202);
    const first = await submit();
    requireCheck(
      isId(first.id, "run") &&
        first.job === "worker-crash" &&
        isId(first.versionId, "ver") &&
        typeof first.createdAt === "string" &&
        first.createdAt.length > 0,
      "Unexpected receipt",
    );
    const sameRun = (other) =>
      ["id", "job", "versionId", "createdAt"].every(
        (key) => other[key] === first[key],
      );
    // The second POST is an intentional replay, never a second logical job.
    requireCheck(sameRun(await submit()), "Replay changed the run");
    report("The retry found the same run. Waiting for it to finish.");
    const path = "/v1/runs/" + first.id;
    let run;
    for (let i = 0; i < 100; i++) {
      run = await json(path);
      requireCheck(sameRun(run), "Unexpected run");
      if (run.status === "succeeded") break;
      requireCheck(active.includes(run.status), "Run ended without success");
      const checks = i + 1;
      if (checks % 10 === 0 && checks < 100)
        report("Still waiting after " + checks + " of up to 100 checks.");
      await wait(5000);
    }
    requireCheck(
      run?.status === "succeeded" && run.costMicroUsd === 0,
      "A free result was not confirmed",
    );
    report("The run finished. Checking the write count and file.");
    const proof = await json(path + "/evidence");
    const v = proof.verification;
    requireCheck(
      proof.runId === run.id &&
        proof.status === "succeeded" &&
        proof.costMicroUsd === 0,
      "Evidence mismatch",
    );
    requireCheck(
      proof.attemptCount === 2 &&
        Array.isArray(proof.attempts) &&
        proof.attempts.length === 2 &&
        proof.attempts[0]?.exitCode === 42 &&
        proof.attempts[1]?.exitCode === 0,
      "Expected a crash and one retry",
    );
    requireCheck(
      v?.effect === "fixture.export_committed" &&
        v.verdict === "one_confirmed" &&
        v.observedCount === 1 &&
        v.coverage === "complete" &&
        Array.isArray(v.missing) &&
        v.missing.length === 0,
      "A single write could not be verified",
    );
    const file = run.artifacts?.[0];
    requireCheck(
      Array.isArray(run.artifacts) &&
        run.artifacts.length === 1 &&
        isId(file?.id, "art") &&
        file.id === run.output?.artifactId &&
        file.name === "report.csv" &&
        file.contentType === "text/csv" &&
        isCount(file.size, 1, fileCap) &&
        typeof file.digest === "string",
      "Unexpected file metadata",
    );
    const download = "/v1/artifacts/" + file.id + "/download";
    const denied = await call(download, { anonymous: true });
    const deniedBody = await read(denied, jsonCap);
    requireCheck(
      [401, 403, 404, 410].includes(denied.status) &&
        !deniedBody.includes(expectedCsv),
      "Private download check failed",
    );
    const bytes = await load(download, {}, 200, file.size);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    requireCheck(
      bytes.length === file.size && sha256 === file.digest,
      "Download integrity check failed",
    );
    // A worker can publish the right hash for the wrong rows. For this
    // deterministic sample the entire expected report is known up front.
    requireCheck(bytes.equals(expectedCsv), "Unexpected CSV rows");
    verifiedCsv = bytes;
    const timing = (value) => (isCount(value, 0, 1e9) ? value : undefined);
    result = {
      backend: trial.backend === "fixture" ? "fixture" : undefined,
      rows: 200,
      attempts: proof.attempts.map((a) => a.exitCode),
      replayMatched: true,
      writes: v.observedCount,
      bytes: bytes.length,
      sha256,
      anonymousStatus: denied.status,
      costMicroUsd: run.costMicroUsd,
      queueMs: timing(run.queueMs),
      executionMs: timing(run.executionMs),
      elapsedMs: Date.now() - start,
    };
  } catch (error) {
    failure = sanitize(error);
  }
  // Clean up once after success, a 429 or an ambiguous send. Keep the first
  // failure and record whether revocation was confirmed.
  let revoked = false;
  report("Requesting trial cleanup.");
  try {
    const removed = await json(trialPath, { method: "DELETE" });
    requireCheck(
      removed.status === "deleting" && removed.id === trial.id,
      "Deletion not confirmed",
    );
    const expired = await call(trialPath);
    discard(expired);
    requireCheck(expired.status === 401, "Token revocation not confirmed");
    revoked = true;
  } catch (error) {
    const problem = sanitize(error);
    failure ??= problem;
    failure.cleanupLimited = problem.status === 429;
  }
  bearer = undefined;
  if (failure) throw Object.assign(failure, { revoked });
  return {
    receipt: { ...result, deletionRequested: true, tokenRevoked: true },
    csv: verifiedCsv,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length !== 3 || process.argv[2] !== "--run-free-sample") {
    console.log(
      "Offline by default. Review this file, then use node examples/hosted-export.mjs --run-free-sample to send one 200-row synthetic job, verify the download and delete the trial. No signup or payment.",
    );
  } else {
    try {
      console.log(JSON.stringify(await runFreeSample({ progress: terminalProgress }), null, 2));
    } catch (e) {
      console.error(failureMessage(e));
      process.exitCode = 1;
    }
  }
}
