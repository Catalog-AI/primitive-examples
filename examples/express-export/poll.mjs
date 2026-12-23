// Resume a saved export from a trusted page on the API's own origin.
// It only reads status. It never creates, stores or downloads anything.
//
// const result = await resumeExport({ key, month, signal });
//
//   { status: "ready", href, month, rows, bytes, sha256 }
//   { status: "pending", reason: "budget-elapsed" }             resume later
//   { status: "pending", reason: "server-busy", retryAfterMs }  last reply was 503
//   { status: "missing" }  Check the account and key before starting another.
//   { status: "failed", reason, httpStatus? }  don't retry automatically
//
// Cancelling rejects with signal.reason. The size and digest come from the
// server's receipt. This module doesn't download the file to check them.
const INTERVAL_MS = 2_000;

export async function resumeExport({
  key, month, signal = new AbortController().signal,
  fetch = globalThis.fetch, sleep = wait, maxPolls = 30, budgetMs = 60_000,
}) {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(budgetMs) || budgetMs < 1 || budgetMs > 2_147_483_647 ||
      !Number.isSafeInteger(maxPolls) || maxPolls < 1 ||
      typeof key !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(key) ||
      typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { status: "failed", reason: "invalid-input" };
  }

  const path = `/exports/${key}`; // The key check leaves nothing to escape.
  const end = performance.now() + budgetMs;
  const deadline = AbortSignal.timeout(budgetMs); // Also ends a stalled request.
  const options = {
    method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store",
    signal: AbortSignal.any([signal, deadline]),
  };

  const elapsed = { status: "pending", reason: "budget-elapsed" };
  for (let poll = 1; ; poll++) {
    signal.throwIfAborted();
    if (deadline.aborted || performance.now() >= end) return elapsed;
    let response, receipt;
    try {
      response = await fetch(path, options);
      if (response.status === 200) receipt = await response.json();
      else void response.body?.cancel().catch(() => {});
    } catch (error) {
      signal.throwIfAborted();
      if (deadline.aborted || performance.now() >= end) return elapsed;
      // Fetch reports a rejected redirect and a lost connection the same way.
      const reason = error instanceof SyntaxError ? "malformed-response" : "network-or-redirect";
      return { status: "failed", reason };
    }
    signal.throwIfAborted();
    if (deadline.aborted || performance.now() >= end) return elapsed;

    const httpStatus = response.status;
    if (httpStatus === 404) return { status: "missing" };
    if (httpStatus === 401 || httpStatus === 403) return { status: "failed", reason: "auth", httpStatus };
    const busy = httpStatus === 503;
    if (!busy) {
      if (httpStatus !== 200) return { status: "failed", reason: "unexpected-status", httpStatus };
      const reason = problem(receipt, month);
      if (reason) return { status: "failed", reason };
      if (receipt.status === "succeeded") {
        const { rows, bytes, sha256 } = receipt;
        return { status: "ready", href: `${path}/file`, month, rows, bytes, sha256 };
      }
    }

    // Never retry before Retry-After. Hand back a wait that won't fit the budget.
    const retryAfterMs = busy ? parseRetryAfter(response.headers.get("Retry-After")) : 0;
    const delay = Math.max(INTERVAL_MS, retryAfterMs);
    if (poll >= maxPolls || delay >= end - performance.now()) {
      return busy
        ? { status: "pending", reason: "server-busy", retryAfterMs: delay }
        : elapsed;
    }
    try {
      await sleep(delay, options.signal);
    } catch (error) {
      signal.throwIfAborted();
      if (deadline.aborted) return elapsed;
      throw error;
    }
  }
}

function problem(receipt, month) {
  if (typeof receipt?.month !== "string") return "malformed-response";
  if (receipt.month !== month) return "month-mismatch";
  if (receipt.status === "pending") return null;
  const valid = receipt.status === "succeeded" &&
    Number.isSafeInteger(receipt.rows) && receipt.rows >= 0 &&
    Number.isSafeInteger(receipt.bytes) && receipt.bytes > 0 &&
    typeof receipt.sha256 === "string" && /^[a-f0-9]{64}$/.test(receipt.sha256);
  return valid ? null : "malformed-response";
}

// Retry-After is either whole seconds or an HTTP date.
function parseRetryAfter(value) {
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return ms > 0 ? Math.min(ms, Number.MAX_SAFE_INTEGER) : 0; // A missing or invalid value falls back to INTERVAL_MS.
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}
