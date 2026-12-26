// Add export controls to an empty <form> on the API's own origin.
//
//   const form = document.querySelector("#export");
//   let dispose;
//   window.addEventListener("pageshow", () => { dispose = mountExportButton(form, { key, month }); });
//   window.addEventListener("pagehide", () => dispose());
//
// Take key and month from the signed-in user's export history, saved before
// mounting. Reuse both after a reload. This module stores nothing. Dispose
// before mounting the form again. Disposing leaves a saved export running.
//
// Only submitting the form sends a PUT. The reply never proves the result, so
// resumeExport then reads the same key with GET. Start stays disabled until a
// read returns 404 for this account and key. Other options go to resumeExport.
import { resumeExport } from "./poll.mjs";

export function mountExportButton(form, { key, month, submitTimeoutMs = 15_000, ...options }) {
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(key) ||
      typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new TypeError("Expected a saved export key and a YYYY-MM month");
  }
  if (!Number.isSafeInteger(submitTimeoutMs) || submitTimeoutMs < 1 || submitTimeoutMs > 2_147_483_647) {
    throw new RangeError("Expected a positive submission timeout in milliseconds");
  }
  const { fetch = globalThis.fetch } = options;
  const controller = new AbortController();
  const { signal } = controller;

  const make = (tag, props) => Object.assign(form.ownerDocument.createElement(tag), props);
  const start = make("button", { type: "submit", textContent: `Start ${month} export` });
  const check = make("button", { type: "button", textContent: "Check status" });
  const status = make("output"); // Screen readers announce its changes.
  const link = make("a"); // Attached only while a validated receipt is showing.

  let running = false;
  let canStart = true;
  let resumeAt = 0;

  async function run(starting) {
    if (running || (starting && !canStart)) return;
    const waitMs = resumeAt - performance.now();
    if (waitMs > 0) {
      status.textContent = busyText(waitMs);
      return;
    }
    if (starting) canStart = false;
    link.remove();
    status.textContent = starting ? "Sending the request…" : "Checking…";
    setRunning(true);
    let result;
    try {
      if (starting) result = await submit();
      result ??= await resumeExport({ ...options, key, month, signal });
    } catch {
      result = { status: "failed", reason: "unexpected-error" };
    }
    if (signal.aborted) return; // A late reply must not touch a disposed form.
    show(result);
    setRunning(false);
  }

  // Returns a result only when the server asked us to wait before reading.
  async function submit() {
    let response;
    try {
      response = await fetch(`/exports/${key}`, {
        method: "PUT", credentials: "same-origin", redirect: "error", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(submitTimeoutMs)]),
      });
      void response.body?.cancel().catch(() => {});
    } catch {} // The server may have saved the request. Find out with GET.
    signal.throwIfAborted();
    status.textContent = response?.ok
      ? "Request saved. Waiting for the file…"
      : "Checking whether the request was saved…";
    if (response?.status !== 503) return;
    const value = response.headers.get("Retry-After");
    const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
    return { status: "pending", reason: "server-busy", retryAfterMs: Math.max(2_000, ms || 0) };
  }

  function show({ status: outcome, reason, httpStatus, retryAfterMs = 0, href, rows }) {
    canStart = outcome === "missing";
    resumeAt = performance.now() + retryAfterMs;
    if (outcome === "ready") {
      form.append(Object.assign(link, { href, textContent: `Download CSV (${rows.toLocaleString("en-US")} rows)` }));
      status.textContent = `The ${month} export is ready.`;
    } else if (outcome === "pending") {
      status.textContent = retryAfterMs ? busyText(retryAfterMs) : "Not finished yet. Check again later.";
    } else if (outcome === "missing") {
      status.textContent = `No ${month} export found here. Check the account and key. Starting again may create new work.`;
    } else if (reason === "auth") {
      status.textContent = httpStatus === 403
        ? "Export access is unavailable. Check status after access is restored."
        : "Sign in again, then check the status.";
    } else if (reason === "month-mismatch") {
      status.textContent = "This key belongs to a different month. Reopen it from your export history.";
    } else {
      status.textContent = `Couldn't confirm the export (${reason}). It may still be saved. Check again.`;
    }
  }

  function setRunning(value) {
    running = value;
    start.disabled = running || !canStart;
    check.disabled = running;
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); void run(true); }, { signal });
  check.addEventListener("click", () => { void run(false); }, { signal });
  form.append(start, check, status);

  return function dispose() {
    controller.abort();
    for (const element of [start, check, status, link]) element.remove();
  };
}

const busyText = (ms) => `The server is busy. Check again in ${Math.ceil(ms / 1_000)} s.`;
