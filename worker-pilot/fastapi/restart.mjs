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

// Replay the fixed, already approved invoice example. Each choice starts at the lost reply.
export function replayInvoice(choice = "check") {
  if (!["check", "next", "recover"].includes(choice)) throw new TypeError("Unknown invoice choice");
  const queue = [2, 1].map(owner => ({ owner, id: "march", state: "pending" }));
  const [other, target] = queue;
  const before = target.state;
  const otherBefore = other.state;
  if (choice === "next") queue[0].state = "succeeded";
  if (choice === "recover") {
    const approved = queue.find(row => row.owner === 1 && row.id === "march");
    approved.state = "succeeded";
  }
  return {
    id: target.id,
    lostStatus: 202,
    owner: target.owner,
    before,
    after: target.state,
    minimumInvoices: target.state === "succeeded" ? 2 : null,
    otherOwner: other.owner,
    otherBefore,
    otherAfter: other.state,
  };
}
