// In-memory model of a hard stop after HTTP 202, then an API restart. It runs no jobs.
const points = ["accepted", "running", "saved"];

function replayApp(point, pickUp, savesRequest) {
  // Only what is on disk survives the stop. The callback never does.
  const known = { request: savesRequest, receipt: savesRequest, result: point === "saved" };
  let starts = point === "accepted" ? 0 : 1;
  let commits = known.result ? 1 : 0;
  // Restart alone runs nothing. A manual pickup needs a saved, unfinished request.
  const pickedUp = pickUp && known.request && !known.result;
  if (pickedUp) {
    starts++; // Repeats the calculation if the first start was interrupted.
    commits++; // Assumes the pickup itself is not interrupted.
  }
  return { known, pickedUp, starts, commits };
}

// known: on disk at restart, before any pickup. starts and commits: totals after it.
export function replayStop(point, pickUp = false) {
  if (!points.includes(point)) throw new TypeError('point must be "accepted", "running" or "saved"');
  if (typeof pickUp !== "boolean") throw new TypeError("pickUp must be a boolean");
  return {
    point,
    callback: replayApp(point, pickUp, false),
    durable: replayApp(point, pickUp, true),
  };
}
