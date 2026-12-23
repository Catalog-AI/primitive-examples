import { checkResult } from "../first-export/check-result.mjs";

const topic = "csv-results";
class Pending extends Error {}

function validTicket(ticket) {
  return typeof ticket === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(ticket);
}

// The app already approved and saved the run. Only send its opaque ticket.
export function scheduleCheck(queue, ticket) {
  if (!validTicket(ticket)) throw new TypeError("Expected an app ticket.");
  return queue.send(topic, { ticket }, { idempotencyKey: ticket, retentionSeconds: 3600 });
}

export function resultCallback({ queue, jobs, store }) {
  return queue.handleCallback(async (message, { topicName }) => {
    const ticket = message?.ticket;
    if (topicName !== topic || !validTicket(ticket)) return;

    // Only the app can supply the run ID, reviewed version and original month.
    const row = await store.open(ticket);
    if (!row) return; // Already saved, superseded or no longer authorized.

    if (row.ticket !== ticket) throw new Error("Approval does not match the ticket.");
    const result = await checkResult(jobs, row, row.month);
    if (result.status !== "succeeded") throw new Pending();

    // Recheck ownership and the exact approval atomically after the download.
    await store.finishIfCurrent(row, result);
  }, {
    retry: (error) => ({ afterSeconds: error instanceof Pending ? 30 : 300 }),
  });
}
