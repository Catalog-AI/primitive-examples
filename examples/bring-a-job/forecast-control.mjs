// Browser only. Each click reads the forecastGET route once. It never polls or submits.
const validId = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);

const idle = "Not checked yet.";
const unreadable = "The status could not be read. No answer is shown. This does not say whether the job finished.";
const stopped = "No verified answer is available. Ask the operator to review the original request.";
const later = "You can check this status again later.";

// Every reply without an answer, with the only HTTP code forecastGET sends for it.
const replies = new Map([
  ["pending", [202, `Pending. No verified answer yet. ${later}`]],
  ["missing", [404, "Missing. No saved forecast is available. Check access, project and request ID."]],
  ["prepared", [409, `Prepared. ${stopped}`]],
  ["failed", [409, `Failed. ${stopped}`]],
  ["different", [409, `Different. ${stopped}`]],
  ["unknown", [409, `Unknown. The original submission might still be completing. ${later} ` +
    "If this does not change, ask the operator to reconcile the original request."]],
  ["unverified", [503, `Unverified. The saved forecast could not be verified. ${later}`]],
]);

// Same limits as forecast() in forecast-route.ts.
function validResult(value) {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return false;
  const { trials, stockouts, totalShortfall } = value;
  return [trials, stockouts, totalShortfall].every(Number.isSafeInteger) &&
    trials >= 1 && trials <= 1_000_000 && stockouts >= 0 && stockouts <= trials &&
    totalShortfall >= stockouts && totalShortfall <= 600 * stockouts;
}

function describe(code, body) {
  const { status, result } = body;
  const fields = Object.keys(body).length;
  if (status === "matched" && code === 200 && fields === 2 && validResult(result)) {
    return `Matched. Trials: ${result.trials}. Stockouts: ${result.stockouts}. ` +
      `Total shortfall: ${result.totalShortfall}.`;
  }
  const known = replies.get(status);
  return known && known[0] === code && fields === 1 ? known[1] : unreadable;
}

async function read(transport, id, signal) {
  const response = await transport(`/api/forecasts/${id}`, {
    method: "GET", mode: "same-origin", credentials: "same-origin",
    cache: "no-store", redirect: "error", signal,
  });
  if (response.redirected) return unreadable;
  return describe(response.status, await response.json());
}

// Takes over an empty element. Returns a cleanup function.
// Clean up and mount again whenever the forecast ID or signed-in account changes.
export function mountForecastControl(root, { id, fetch: transport = globalThis.fetch, timeoutMs = 15_000 }) {
  root.replaceChildren();
  if (!validId(id)) throw new TypeError("Use a valid forecast request ID.");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new TypeError("Use a timeout from 1 to 60000 ms.");
  }
  const document = root.ownerDocument;
  const group = document.createElement("div");
  const button = document.createElement("button");
  const output = document.createElement("p");
  let active = null;

  function show(text, busy = false) {
    // aria-disabled keeps keyboard focus on the button. check() ignores extra clicks.
    button.setAttribute("aria-disabled", String(busy));
    output.textContent = text;
  }

  async function check() {
    if (active) return;
    const request = active = new AbortController();
    show("Checking saved forecast…", true);
    // Stop waiting on abort even if the transport ignores its signal.
    const aborted = new Promise((_, reject) => {
      request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
    });
    const timer = setTimeout(() => request.abort(), timeoutMs);
    // Network, timeout and parse errors all leave the status unread.
    const text = await Promise.race([read(transport, id, request.signal), aborted]).catch(() => unreadable);
    clearTimeout(timer);
    if (active !== request) return;
    active = null;
    show(text);
  }

  function reset() {
    active?.abort();
    active = null;
    show(idle);
  }

  group.setAttribute("role", "group");
  group.setAttribute("aria-label", `Saved forecast ${id}`);
  button.type = "button";
  button.textContent = "Check saved forecast";
  output.setAttribute("role", "status");
  show(idle);
  button.addEventListener("click", check);
  // The Back button can restore a page after sign-out. Do not restore its answer.
  document.defaultView?.addEventListener("pagehide", reset);
  group.append(button, output);
  root.replaceChildren(group);

  return () => {
    button.removeEventListener("click", check);
    document.defaultView?.removeEventListener("pagehide", reset);
    reset();
    group.remove();
  };
}
