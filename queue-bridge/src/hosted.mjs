import { LIMITS } from "./allocation.mjs";
import { BridgeError } from "./executors.mjs";
import { digest, JOB_NAME } from "./operation.mjs";

const states = new Set([
  "queued",
  "starting",
  "running",
  "retry_wait",
  "succeeded",
  "failed",
  "timed_out",
  "cancel_requested",
  "cancelled",
]);
const permanent = (code) => new BridgeError(code, { permanent: true });
const paused = (error) => error?.status === 402 || error?.status === 429;
const bounded = (v, min, max) =>
  Number.isSafeInteger(v) && min <= v && v <= max;

// Bound a single call even if a custom client ignores its AbortSignal. A
// timeout says nothing about whether the remote side accepted a submission.
async function request(timeoutMs, call) {
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new BridgeError("request_timeout"));
      }, timeoutMs);
    });
    return await Promise.race([timeout, call(controller.signal)]);
  } finally {
    clearTimeout(timer);
  }
}

function validReceipt(r, job) {
  return (
    typeof r?.id === "string" &&
    /^run_[0-9a-f]{32}$/.test(r.id) &&
    r.job === job &&
    typeof r.versionId === "string" &&
    /^ver_[0-9a-f]{32}$/.test(r.versionId) &&
    states.has(r.status) &&
    typeof r.createdAt === "string" &&
    Number.isFinite(Date.parse(r.createdAt)) &&
    r.statusUrl === "/v1/runs/" + r.id
  );
}

export async function runHosted(op, store, hosted, maxSubmitAttempts) {
  const {
    client,
    jobName = JOB_NAME,
    pollAttempts = 1,
    pollDelayMs = 1000,
    requestTimeoutMs = 15000,
  } = hosted ?? {};
  if (
    !client ||
    !bounded(pollAttempts, 1, 10) ||
    !bounded(pollDelayMs, 0, 30000) ||
    !bounded(requestTimeoutMs, 1, 30000) ||
    !bounded(maxSubmitAttempts, 1, 20) ||
    !/^[a-z][a-z0-9_-]{0,62}$/.test(jobName)
  )
    throw permanent("hosted_unconfigured");

  if (Buffer.byteLength(op.inputJson) > LIMITS.maxInputBytes)
    throw permanent("input_too_large");
  if (
    hosted.expectedVersionId != null &&
    !/^ver_[0-9a-f]{32}$/.test(hosted.expectedVersionId)
  )
    throw permanent("hosted_unconfigured");

  // Decide an exhausted submission locally, even if the credential expired
  // before the worker could save the hold. A known ID can still be polled.
  const exhausted = () =>
    new BridgeError("submit_unconfirmed", { terminal: "blocked" });
  const limit = Math.min(
    op.submitLimit ?? maxSubmitAttempts,
    maxSubmitAttempts,
  );
  if (
    !op.remoteRunId &&
    ((op.submitAttempts > 0 && op.submitLimit == null) ||
      op.submitAttempts >= limit)
  )
    throw exhausted();

  // Idempotency is scoped to project and environment. Retrying against a
  // different credential/endpoint must never accidentally create a second run.
  let identity;
  try {
    identity = await request(requestTimeoutMs, () => client.me());
  } catch (error) {
    if (paused(error)) throw permanent("identity_paused_" + error.status);
    if ([401, 403].includes(error?.status)) throw permanent("identity_denied");
    throw new BridgeError("identity_unavailable");
  }
  const { workspaceId, projectId, environment } = identity ?? {};
  if (
    ![client.baseUrl, workspaceId, projectId, environment].every(
      (s) => typeof s === "string" && s.length,
    ) ||
    (hosted.projectId && projectId !== hosted.projectId) ||
    (hosted.environment && environment !== hosted.environment)
  ) {
    throw permanent("unexpected_project");
  }
  const target = digest([
    client.baseUrl,
    workspaceId,
    projectId,
    environment,
    jobName,
  ]);
  if (op.hostedTarget && op.hostedTarget !== target)
    throw permanent("hosted_target_changed");

  if (!op.remoteRunId) {
    op.submitLimit = limit;
    if (!op.hostedTarget)
      op.expectedVersionId = hosted.expectedVersionId ?? null;
    op.hostedTarget = target;
    op.compare ??= hosted.compare !== false;
    op.submitAttempts++;
    await store.save(op); // commit before the first byte can leave this process
    let receipt;
    try {
      receipt = await request(requestTimeoutMs, (signal) =>
        client.runs.create(jobName, {
          input: JSON.parse(op.inputJson),
          idempotencyKey: op.operationKey,
          signal,
        }),
      );
      if (!validReceipt(receipt, jobName)) throw new BridgeError("bad_receipt");
    } catch (error) {
      // A limit on this attempt cannot rule out an earlier accepted POST.
      if (paused(error))
        throw new BridgeError("submit_paused_" + error.status, {
          terminal: "blocked",
        });
      if (error?.status === 409 && error.code === "idempotency_conflict") {
        throw new BridgeError("idempotency_conflict", { terminal: "conflict" });
      }
      if (
        [400, 401, 403, 404, 422].includes(error?.status) &&
        error.code !== "BAD_RESPONSE"
      ) {
        throw permanent("submit_rejected_" + error.status);
      }
      // This includes malformed successful responses, timeouts, and the
      // SDK's 413 LIMIT error when the *response* was too large to read.
      if (op.submitAttempts >= limit) throw exhausted();
      throw new BridgeError("submit_unknown");
    }
    op.remoteRunId = receipt.id;
    op.remoteVersionId = receipt.versionId;
    await store.save(op);
  }
  if (op.expectedVersionId && op.remoteVersionId !== op.expectedVersionId) {
    // The saved receipt is immutable. A new delivery cannot fix its version.
    throw new BridgeError("unexpected_job_version", { terminal: "failed" });
  }
  for (let i = 0; i < pollAttempts; i++) {
    let run;
    try {
      run = await request(requestTimeoutMs, (signal) =>
        client.runs.get(op.remoteRunId, signal),
      );
    } catch (error) {
      if (paused(error)) throw permanent("status_paused_" + error.status);
      if (error?.status === 404) throw permanent("remote_missing");
      if ([401, 403].includes(error?.status)) throw permanent("read_denied");
      throw new BridgeError("status_unknown");
    }
    if (
      !validReceipt(run, jobName) ||
      run.id !== op.remoteRunId ||
      run.versionId !== op.remoteVersionId
    ) {
      throw permanent("bad_run");
    }
    if (run.status === "succeeded") {
      if (run.output == null) throw permanent("result_unavailable");
      if (Buffer.byteLength(JSON.stringify(run.output)) > LIMITS.maxOutputBytes)
        throw permanent("output_too_large");
      return run.output;
    }
    if (["failed", "timed_out", "cancelled"].includes(run.status)) {
      throw new BridgeError("remote_" + run.status, { terminal: "failed" });
    }
    if (i + 1 < pollAttempts)
      await new Promise((resolve) => setTimeout(resolve, pollDelayMs));
  }
  throw new BridgeError("remote_pending");
}
