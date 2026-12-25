// Check an already accepted forecast. This file never submits one.
//
// const controller = new AbortController();
// const read = (signal) => fetch("/forecasts/november", {
//   mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
// });
// const outcome = await watchForecast(read, controller.signal);

const delays = [1_000, 2_000, 4_000, 8_000]; // One read before each delay and one after the last.
const readLimit = 10_000; // Covers headers and body of one read.

const unknown = Object.freeze({ status: "unknown" });
const cancelled = Object.freeze({ status: "cancelled" });

/**
 * succeeded: finished, with stockoutPercent.
 * pending:   accepted but unfinished after the last read. Check again later.
 * cancelled: the caller aborted. Checking again later is safe.
 * not_found: check the account and access to this revision.
 * conflict:  check the original input and worker.
 * unknown:   check the original approval and queue. Never resubmit on an unknown outcome.
 *
 * @param {(signal: AbortSignal) => Promise<Response>} read GET of one fixed revision.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ status: "succeeded", stockoutPercent: number }
 *   | { status: "pending" | "cancelled" | "unknown" | "not_found" | "conflict" }>}
 */
export async function watchForecast(read, signal) {
  if (typeof read !== "function") throw new TypeError("read must be a function");
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) return cancelled;
    const outcome = await check(read, signal);
    if (signal?.aborted) return cancelled; // A late result must not win.
    if (outcome.status !== "pending" || attempt === delays.length) return outcome;
    await pause(delays[attempt], signal);
  }
}

// Settles on abort or timeout even if read ignores its signal.
async function check(read, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const stopped = new Promise((resolve) => {
    controller.signal.addEventListener("abort", () => resolve(unknown), { once: true });
  });
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, readLimit);
  try {
    return await Promise.race([stopped, readOnce(read, controller.signal)]);
  } catch {
    return unknown;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    stop(); // Ask fetch to release any unread body.
  }
}

async function readOnce(read, signal) {
  const response = await read(signal);
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (response.redirected || type !== "application/json") return unknown;
  if (![200, 202, 404, 409].includes(response.status)) return unknown;

  const data = await response.json();
  if (response.status !== 200) {
    if (!hasOnly(data, "status")) return unknown;
    if (response.status === 202 && data.status === "pending") return { status: "pending" };
    if (response.status === 404 && data.status === "not_found") return { status: "not_found" };
    if (response.status === 409 && data.status === "conflict") return { status: "conflict" };
    return unknown;
  }
  if (!hasOnly(data, "status", "result") || data.status !== "succeeded") return unknown;
  if (!hasOnly(data.result, "stockoutPercent")) return unknown;
  const { stockoutPercent } = data.result;
  return isPercent(stockoutPercent) ? { status: "succeeded", stockoutPercent } : unknown;
}

function hasOnly(value, ...keys) {
  return value !== null && typeof value === "object" &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

// The route rounds to two decimal places.
function isPercent(value) {
  return typeof value === "number" && value >= 0 && value <= 100 &&
    Math.round(value * 100) / 100 === value;
}

function pause(ms, signal) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}
