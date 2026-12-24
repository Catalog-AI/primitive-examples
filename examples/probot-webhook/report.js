import { readJobStatusChecked, requestJobChecked } from './first-job/client.mjs';

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const UTC_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function parseTime(value) {
  const ms = typeof value === 'string' && UTC_SECOND.test(value) ? Date.parse(value) : NaN;
  // The round trip rejects dates such as February 30.
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== value.replace('Z', '.000Z')) {
    throw new TypeError('Invalid issue timestamp');
  }
  return ms;
}

// The trial passes its own client to simulate a lost reply. The app uses the default.
export async function saveReport(
  deliveryId,
  { id, created_at, closed_at },
  client = { requestJobChecked, readJobStatusChecked },
) {
  if (typeof deliveryId !== 'string' || !GUID.test(deliveryId)) {
    throw new TypeError('Invalid delivery ID');
  }
  if (!Number.isSafeInteger(id) || id <= 0) throw new TypeError('Invalid issue ID');
  if (parseTime(closed_at) < parseTime(created_at)) throw new TypeError('Reversed issue duration');

  // Fixed fields and key order give a redelivery identical bytes.
  const input = Buffer.from(JSON.stringify({ id, created_at, closed_at }));
  let reply = await client.requestJobChecked(deliveryId, input, { timeoutMs: 3000 });
  if (!reply.ok && reply.outcome === 'unknown') {
    // Compare the ID and bytes with the saved request. Do not submit again.
    reply = await client.readJobStatusChecked(deliveryId, input, { timeoutMs: 3000 });
  }
  if (!reply.ok) throw new Error(`Report save outcome: ${reply.outcome}`);
  return reply.receipt;
}
