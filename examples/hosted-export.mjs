// Node 24. No package installs. The CLI only sends requests with --run-free-sample.
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const origin = "https://primitivesystems.dev";
const job = "/v1/jobs/worker-crash/runs";
const id = /^[a-z]+_[a-f0-9]{32}$/;
const requireCheck = (valid, message) => {
  if (!valid) throw new Error(message);
};

// The dependency arguments let the offline tests exercise failure paths.
export async function runFreeSample({ request = fetch, wait = pause } = {}) {
  let bearer;
  const call = async (
    path,
    { method = "GET", body, key, anonymous = false } = {},
  ) => {
    const headers = {};
    if (!anonymous && bearer) headers.Authorization = "Bearer " + bearer;
    if (body) headers["Content-Type"] = "application/json";
    if (key) headers["Idempotency-Key"] = key;
    return request(origin + path, {
      method,
      headers,
      body,
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
    });
  };
  async function json(path, options, status = 200) {
    const reply = await call(path, options);
    requireCheck(
      reply.status === status,
      "HTTP " + reply.status + ". Stop before creating another trial or run.",
    );
    return reply.json();
  }
  const trial = await json("/v1/trials", { method: "POST", body: "{}" }, 201);
  requireCheck(
    id.test(trial.id) &&
      typeof trial.token === "string" &&
      trial.token.length > 0,
    "Unexpected trial response",
  );
  bearer = trial.token;
  const trialPath = "/v1/trials/" + trial.id;
  let result;
  const start = Date.now();
  try {
    requireCheck(
      trial.chargeMicroUsd === 0 && trial.remaining > 0,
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
      id.test(first.id) && first.job === "worker-crash",
      "Unexpected receipt",
    );
    // The second POST is an intentional replay, never a second logical job.
    const replay = await submit();
    requireCheck(
      replay.id === first.id && replay.createdAt === first.createdAt,
      "Replay changed the run",
    );
    const path = "/v1/runs/" + first.id;
    let run;
    for (let i = 0; i < 100; i++) {
      run = await json(path);
      requireCheck(run.id === first.id, "Unexpected run");
      if (run.status === "succeeded") break;
      requireCheck(
        [
          "queued",
          "starting",
          "running",
          "retry_wait",
          "cancel_requested",
        ].includes(run.status),
        "Run ended without success",
      );
      await wait(5000);
    }
    requireCheck(
      run?.status === "succeeded" && run.costMicroUsd === 0,
      "A free result was not confirmed",
    );
    const proof = await json(path + "/evidence");
    const v = proof.verification;
    requireCheck(
      proof.runId === run.id &&
        proof.status === "succeeded" &&
        proof.costMicroUsd === 0,
      "Evidence mismatch",
    );
    requireCheck(
      proof.attempts?.length === 2 &&
        proof.attempts[0].exitCode === 42 &&
        proof.attempts[1].exitCode === 0,
      "Expected a crash and one retry",
    );
    requireCheck(
      v?.verdict === "one_confirmed" &&
        v.observedCount === 1 &&
        v.coverage === "complete" &&
        v.missing?.length === 0,
      "A single write could not be verified",
    );
    const file = run.artifacts?.[0];
    requireCheck(
      run.artifacts?.length === 1 &&
        id.test(file.id) &&
        file.name === "report.csv" &&
        Number.isSafeInteger(file.size) &&
        file.size > 0 &&
        file.size <= 1048576,
      "Unexpected file metadata",
    );
    const download = "/v1/artifacts/" + file.id + "/download";
    const denied = await call(download, { anonymous: true });
    await denied.body?.cancel();
    requireCheck(
      [401, 403, 404, 410].includes(denied.status),
      "Private download check failed",
    );
    const response = await call(download);
    requireCheck(response.status === 200, "Download failed");
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      requireCheck(size <= file.size, "Download exceeds declared size");
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    requireCheck(
      size === file.size && sha256 === file.digest,
      "Download integrity check failed",
    );
    const [header, ...rows] = bytes.toString("utf8").trimEnd().split(/\r?\n/);
    requireCheck(
      header === "id,total" &&
        rows.length === 200 &&
        new Set(rows.map((x) => x.split(",")[0])).size === 200,
      "Unexpected CSV rows",
    );
    result = {
      backend: trial.backend,
      rows: rows.length,
      attempts: proof.attempts.map((a) => a.exitCode),
      replayMatched: true,
      writes: v.observedCount,
      bytes: size,
      sha256,
      anonymousStatus: denied.status,
      costMicroUsd: run.costMicroUsd,
      queueMs: run.queueMs,
      executionMs: run.executionMs,
      elapsedMs: Date.now() - start,
    };
  } finally {
    const removed = await json(trialPath, { method: "DELETE" });
    requireCheck(
      removed.status === "deleting" && removed.id === trial.id,
      "Cleanup not confirmed",
    );
    const expired = await call(trialPath);
    await expired.body?.cancel();
    requireCheck(
      expired.status === 401,
      "Trial token revocation not confirmed",
    );
    bearer = undefined;
  }
  return { ...result, deletionRequested: true, tokenRevoked: true };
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
      console.log(JSON.stringify(await runFreeSample(), null, 2));
    } catch (e) {
      // Never log a response body, credential, request, identifier or raw exception.
      const safe = String(e?.message ?? "").match(/^HTTP (\d{3})\./)?.[1];
      console.error(
        "Free trial verification incomplete" +
          (safe ? " (HTTP " + safe + ")" : "") +
          ". Do not resubmit blindly. Check service status and trial capacity. Unclaimed access expires within one hour.",
      );
      process.exitCode = 1;
    }
  }
}
