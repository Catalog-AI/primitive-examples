/**
 * Wait for one accepted forecast. Sends only GETs to its known status path.
 *
 * accepted: the 202 Response from your own approved POST. Its body is not read.
 * knownPath: the status path you expect, or its full URL on this origin.
 * timeoutMs: required limit for all waiting and reading, from this call.
 * signal: optional AbortSignal. It stops the wait, not the job.
 *
 * Resolves with the first nonpending reply, unchanged. Check `state`: it can be
 * "unconfirmed" or "failed" as well as "succeeded".
 * Rejects with the signal's reason, a "TimeoutError", or an Error. For an
 * unexpected HTTP status, the Error has a numeric `status`.
 */
export async function waitForForecast(accepted, knownPath, { timeoutMs, signal } = {}) {
  const { pathname } = new URL(knownPath, location.origin);
  const url = location.origin + pathname;
  // Exact matches exclude other origins, queries, fragments and "..".
  if (pathname.startsWith("//") || (knownPath !== pathname && knownPath !== url)) {
    throw new TypeError("Pass the known status path on this origin, without a query or fragment.");
  }
  // Browsers run timers above this limit immediately.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError("timeoutMs must be an integer from 1 to 2147483647.");
  }
  if (
    accepted.status !== 202 ||
    accepted.redirected ||
    accepted.url.split(/[?#]/, 1)[0] !== url ||
    accepted.headers.get("Location") !== pathname
  ) {
    throw new Error("The response does not accept the known forecast.");
  }
  let waitMs = retryAfterMs(accepted);

  const stop = new AbortController();
  const active = AbortSignal.any(signal ? [signal, stop.signal] : [stop.signal]);
  const expire = () =>
    stop.abort(new DOMException("Stopped waiting. The forecast may still be running.", "TimeoutError"));
  const endsAt = Date.now() + timeoutMs;
  const timer = setTimeout(expire, timeoutMs);
  try {
    for (;;) {
      await pause(Math.min(waitMs, timeoutMs), active);
      if (Date.now() >= endsAt) expire(); // Timers can run late after sleep.
      active.throwIfAborted();

      let reply, data;
      try {
        reply = await fetch(url, {
          method: "GET",
          mode: "same-origin",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: active,
        });
        if (reply.status === 200) data = await reply.json();
      } catch {
        active.throwIfAborted();
        // The original error can quote the reply, so do not attach it.
        throw new Error("Could not read the forecast status.");
      }
      // A suspended tab may finish reading before its overdue timer fires.
      if (Date.now() >= endsAt) expire();
      active.throwIfAborted();
      if (reply.status !== 200) {
        throw Object.assign(new Error(`Forecast status returned HTTP ${reply.status}.`), {
          status: reply.status,
        });
      }
      if (["ready", "unconfirmed", "succeeded", "cancelled", "failed", "timed_out"].includes(data?.state))
        return data;
      if (data?.state !== "pending") throw new Error("The forecast status is invalid.");
      waitMs = retryAfterMs(reply);
    }
  } finally {
    clearTimeout(timer);
    stop.abort(); // Also closes an unread error body.
  }
}

function retryAfterMs(response) {
  const seconds = response.headers.get("Retry-After");
  if (!/^[1-9]\d*$/.test(seconds)) throw new Error("Retry-After must be a positive integer.");
  return Number(seconds) * 1000;
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}
