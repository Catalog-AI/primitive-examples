import "server-only";
import { type CompletionEvent, verifyWebhook } from "@primitivesystems/sdk";
import { client as sql } from "@/lib/db/drizzle";

export const runtime = "nodejs";

const reply = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

async function readBytes(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(parts, bytes);
      bytes += value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

// The receipt *is* the report's completion state. A lookup by the saved run
// ID makes either arrival order work without a second update or a worker.
async function record(event: CompletionEvent) {
  const when = new Date(event.at).toISOString();
  return sql.begin(async (tx) => {
    await tx`SET LOCAL lock_timeout = '750ms'`;
    await tx`SET LOCAL statement_timeout = '1200ms'`;
    const [added] = await tx`
      INSERT INTO inventory_completions (event_id, run_id, status, occurred_at)
      VALUES (${event.id}, ${event.runId}, ${event.type}, ${when}::timestamptz)
      ON CONFLICT DO NOTHING RETURNING event_id`;
    if (added) return true;

    // A separate statement at READ COMMITTED sees the winning transaction.
    // A reused ID with different content must never change the first result.
    const [duplicate] = await tx`
      SELECT 1 FROM inventory_completions
      WHERE event_id = ${event.id} AND run_id = ${event.runId}
        AND status = ${event.type} AND occurred_at = ${when}::timestamptz`;
    return Boolean(duplicate);
  });
}

export async function POST(request: Request) {
  const secret = process.env.PRIMITIVE_SIGNING_SECRET;
  if (!secret || secret.trim().length < 32) return reply(503);
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json" ||
    request.headers.has("content-encoding")
  )
    return reply(415);
  if (!request.body) return reply(400);
  if (Number(request.headers.get("content-length")) > 4096) return reply(413);

  let event: CompletionEvent;
  try {
    const raw = await readBytes(request.body);
    if (!raw) return reply(413);
    event = verifyWebhook(raw, request.headers, secret);
  } catch {
    return reply(400);
  }
  try {
    return reply((await record(event)) ? 204 : 409);
  } catch {
    // Don't acknowledge a failed or uncertain commit. Redelivery is safe.
    return reply(503);
  }
}
