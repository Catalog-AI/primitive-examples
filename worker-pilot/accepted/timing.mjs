// Simulate a successful save with zero network delay. See examples/hono-forecast.
const MAX_MS = 120_000;
const GET_DELAYS_MS = [0, 1000, 2000, 4000, 8000];

function assertMs(name, value, min) {
  if (!Number.isInteger(value) || value < min || value > MAX_MS) {
    throw new RangeError(`${name} must be an integer from ${min} to ${MAX_MS}`);
  }
}

export function timeline({ finishMs, reopenMs, lostReply }) {
  assertMs("finishMs", finishMs, 1);
  assertMs("reopenMs", reopenMs, 0);
  if (typeof lostReply !== "boolean") throw new TypeError("lostReply must be a boolean");

  // The approval is saved at t=0 even when the client never receives the 202.
  const events = [{ method: "POST", atMs: 0, code: 202, received: !lostReply }];
  let lastCheckMs = reopenMs;
  let succeeded = false;

  for (const delay of GET_DELAYS_MS) {
    lastCheckMs += delay;
    succeeded = lastCheckMs >= finishMs;
    events.push({ method: "GET", atMs: lastCheckMs, code: succeeded ? 200 : 202, received: true });
    if (succeeded) break;
  }

  return {
    events,
    clientOutcome: succeeded ? "succeeded" : "pending",
    savedJobs: 1, // Approvals saved, including finished work. GET never adds one.
    serverFinishedAtMs: finishMs, // The client cannot see this time.
    lastCheckMs,
    resultSeenAtMs: succeeded ? lastCheckMs : null,
  };
}
