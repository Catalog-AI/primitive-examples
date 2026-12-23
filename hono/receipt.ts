// Client-side status reader for the capacity API in app.ts. No imports, so copy it as is.
// Your code creates and saves the UUID, then sends the POST. This function only sends GETs.
//
//   const submission = await sessionFetch(`${endpoint}/${id}`, { method: "POST", headers, body });
//   const outcome = await waitForCapacity({ endpoint, id, perMinute, submission, fetch: sessionFetch });
//
// Pass the POST response unread. This function reads or cancels its body.
// To resume later, call again with the same id and no submission.

export type CapacityResult = {
  perMinute: number;
  days: 10_000;
  overloadedDays: number;
  peakBacklog: number;
};
export type StopReason =
  | "cancelled" // Your signal fired. The job itself is not cancelled.
  | "unauthorized"
  | "not_found"
  | "changed" // The input, target, ID or status URL no longer matches.
  | "rate_limited"
  | "server_error"
  | "network"
  | "redirected"
  | "unknown_status"
  | "invalid_response";
export type CapacityOutcome =
  | { kind: "succeeded"; result: CapacityResult }
  | { kind: "failed"; status: string } // The run ended without a result.
  | { kind: "pending"; retryAfterMs: number } // Budget spent. Wait, then resume.
  | { kind: "unresolved" } // No confirmed run. Keep the UUID and decide whether to repeat the POST.
  | { kind: "stopped"; reason: StopReason; retryAfterMs?: number };
export type CapacityOptions = {
  endpoint: string; // Absolute URL of the mounted API, such as https://app.example/capacity.
  id: string;
  perMinute: number;
  fetch: (url: string, init: RequestInit) => Response | Promise<Response>; // Adds the user's session.
  submission?: Response;
  signal?: AbortSignal;
  maxReads?: number;
  maxMs?: number;
  intervalMs?: number;
};

// With "succeeded", these are all the run states in SDK 0.2.0. Anything else is unknown.
const active = ["queued", "starting", "running", "retry_wait", "cancel_requested"];
const ended = ["failed", "cancelled", "timed_out"];
const maxBytes = 1024; // Valid bodies are under 200 bytes.
const maxDelay = 2_147_483_647; // Longest wait setTimeout supports.

const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

const exact = (value: unknown, ...keys: string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const stopped = (reason: StopReason, retryAfterMs?: number): CapacityOutcome =>
  retryAfterMs === undefined ? { kind: "stopped", reason } : { kind: "stopped", reason, retryAfterMs };

function retryAfter(response: Response): number | undefined {
  const value = response.headers.get("Retry-After") ?? "";
  let ms = NaN;
  if (/^\d+$/.test(value)) ms = Number(value) * 1000;
  else if (/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value))
    ms = Date.parse(value) - Date.now();
  // Cap huge waits instead of ignoring them, which would poll sooner than asked.
  return Number.isNaN(ms) ? undefined : Math.min(maxDelay, Math.max(0, ms));
}

const discard = (response?: Response): void => {
  response?.body?.cancel().catch(() => {});
};

// Counts bytes as they arrive, so a missing or false Content-Length does not matter.
async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty body");
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += Math.max(1, value.byteLength); // Empty chunks count too, so they cannot loop forever.
      if (size > maxBytes) throw new Error("Body too large");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

function refusal(response: Response, url: string): StopReason | undefined {
  const { status } = response;
  // Browsers report an unfollowed redirect as status 0.
  if (response.redirected || (response.url && response.url !== url) || status === 0 ||
    (status >= 300 && status < 400)) return "redirected";
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return undefined;
}

export async function waitForCapacity({
  endpoint, id, perMinute, fetch, submission, signal,
  maxReads = 20, maxMs = 60_000, intervalMs = 2000,
}: CapacityOptions): Promise<CapacityOutcome> {
  const base = new URL(endpoint);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash)
    throw new TypeError("endpoint must be an http(s) URL without credentials, query or fragment");
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !integer(perMinute, 1, 100))
    throw new TypeError("Pass the original UUID and perMinute");
  if (!integer(maxReads, 1, 100) || !integer(maxMs, 1, 600_000) || !integer(intervalMs, 1000, 60_000))
    throw new RangeError("Use maxReads 1-100, maxMs 1-600000 and intervalMs 1000-60000");
  if (signal?.aborted) {
    discard(submission);
    return stopped("cancelled");
  }

  const url = `${base.origin}${base.pathname.replace(/\/+$/, "")}/${id}`;
  const deadline = Date.now() + maxMs;
  const request = new AbortController();
  const timers: ReturnType<typeof setTimeout>[] = [];
  let confirmed = false;
  let current = submission; // The latest response. Its unread body is cancelled on exit.
  let notBefore = 0; // Earliest time of the next read.
  const over = () => request.signal.aborted || Date.now() >= deadline;
  const pending = (): CapacityOutcome =>
    ({ kind: "pending", retryAfterMs: Math.max(notBefore - Date.now(), intervalMs) });
  // Your signal may also abort the fetch or body directly. Report that as a cancellation.
  const failure = (reason: StopReason) => stopped(signal?.aborted ? "cancelled" : reason);

  const poll = async (): Promise<CapacityOutcome> => {
    if (submission) {
      const refused = refusal(submission, url);
      if (refused === "server_error") return { kind: "unresolved" };
      if (refused) return stopped(refused, retryAfter(submission));
      if (submission.status === 409) return stopped("changed");
      if (submission.status !== 202 && submission.status !== 200) return stopped("invalid_response");
      const receipt: unknown = await readJson(submission, request.signal);
      if (!exact(receipt, "id", "run") || typeof receipt.run !== "string" ||
        !/^run_[a-f0-9]{32}$/.test(receipt.run)) return stopped("invalid_response");
      const location = submission.headers.get("Location");
      if (location === null && submission.status === 202) return stopped("invalid_response");
      if (receipt.id !== id || (location !== null && new URL(location, url).href !== url))
        return stopped("changed");
      confirmed = true;
      notBefore = Date.now() + (retryAfter(submission) ?? 0);
    }

    for (let reads = 0; reads < maxReads && !over() && notBefore < deadline; reads++) {
      const wait = notBefore - Date.now();
      if (wait > 0) await new Promise<void>((resolve) => { timers.push(setTimeout(resolve, wait)); });
      if (over()) break; // A late timer can cross the deadline. Do not start another read.

      let response: Response;
      try {
        response = await fetch(url, { method: "GET", redirect: "manual", signal: request.signal });
      } catch {
        return failure("network");
      }
      if (request.signal.aborted) { // The fetch ignored its signal and replied after we returned.
        discard(response);
        break;
      }
      current = response;
      const refused = refusal(response, url);
      if (refused) return stopped(refused, retryAfter(response));
      if (response.status !== 200 && response.status !== 409) return stopped("invalid_response");

      const body: unknown = await readJson(response, request.signal);
      if (response.status === 409) {
        if (exact(body, "status") && body.status === "unconfirmed")
          return confirmed ? stopped("changed") : { kind: "unresolved" };
        return stopped(exact(body, "error") ? "changed" : "invalid_response");
      }
      if (exact(body, "status", "result") && body.status === "succeeded") {
        const report = body.result;
        if (!exact(report, "perMinute", "days", "overloadedDays", "peakBacklog") ||
          !integer(report.perMinute, 1, 100) || report.days !== 10_000 ||
          !integer(report.overloadedDays, 0, 10_000) || !integer(report.peakBacklog, 0, 144_000))
          return stopped("invalid_response");
        if (report.perMinute !== perMinute) return stopped("changed");
        return {
          kind: "succeeded",
          result: {
            perMinute,
            days: 10_000,
            overloadedDays: report.overloadedDays,
            peakBacklog: report.peakBacklog,
          },
        };
      }
      if (!exact(body, "status") || typeof body.status !== "string" || body.status === "succeeded")
        return stopped("invalid_response");
      if (ended.includes(body.status)) return { kind: "failed", status: body.status };
      if (!active.includes(body.status)) return stopped("unknown_status");
      confirmed = true;
      notBefore = Date.now() + Math.max(intervalMs, retryAfter(response) ?? 0);
    }
    return pending();
  };

  // Time and cancellation win even if the injected fetch ignores its signal.
  const halted = new Promise<CapacityOutcome>((resolve) => {
    const halt = (outcome: CapacityOutcome) => { resolve(outcome); request.abort(); };
    timers.push(setTimeout(() => halt(pending()), maxMs));
    signal?.addEventListener("abort", () => halt(stopped("cancelled")),
      { once: true, signal: request.signal });
  });
  try {
    // Parsing errors can quote the body, so drop them.
    return await Promise.race([halted, poll().catch(() => failure("invalid_response"))]);
  } finally {
    for (const timer of timers) clearTimeout(timer);
    request.abort();
    discard(current);
  }
}
