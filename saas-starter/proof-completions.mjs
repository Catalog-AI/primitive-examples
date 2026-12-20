// Simulate a Primitive relay. No production credentials or outbound requests.
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";

export function delivery(env) {
  const secret = randomBytes(32).toString("hex");
  const event = {
    version: 1,
    id: "evt_1",
    runId: "run_" + "1".padStart(32, "0"),
    type: "succeeded",
    at: new Date().toISOString(),
  };
  const original = JSON.stringify(event, null, 2);
  async function send(code, options = {}) {
    const {
      raw = original,
      signed = raw,
      timestamp = Math.floor(Date.now() / 1000),
      type = "application/json",
      chunked = false,
    } = options;
    const signature = createHmac("sha256", secret)
      .update(timestamp + ".")
      .update(signed)
      .digest("hex");
    const endpoint = new URL("/api/completions", env.BASE_URL);
    assert.equal(endpoint.hostname, "127.0.0.1");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": type,
        "X-Jobs-Timestamp": String(timestamp),
        "X-Jobs-Signature": signature,
      },
      body: chunked ? new Blob([raw]).stream() : raw,
      duplex: "half",
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    assert.equal(response.status, code);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(await response.text(), "");
  }

  return {
    enable() {
      env.PRIMITIVE_SIGNING_SECRET = secret;
    },
    send,
    event,
    async checkRejections() {
      await send(400, { signed: JSON.stringify(event) });
      await send(400, { timestamp: Math.floor(Date.now() / 1000) - 600 });
      await send(400, { raw: JSON.stringify({ ...event, type: "running" }) });
      await send(415, { type: "text/plain" });
      await send(413, { raw: "x".repeat(4097) });
      await send(413, { raw: "x".repeat(4097), chunked: true });
    },
    async deliver(sql) {
      // A burst, a replay with a new timestamp and conflicting deliveries.
      await Promise.all(Array.from({ length: 6 }, () => send(204)));
      await send(204, {
        timestamp: Math.floor(Date.now() / 1000) - 20,
        chunked: true,
      });
      for (const change of [
        { type: "failed" },
        { at: new Date(0).toISOString() },
        { runId: "run_" + "a".repeat(32) },
        { id: "evt_2" },
      ]) {
        await send(409, { raw: JSON.stringify({ ...event, ...change }) });
      }
      assert.equal(sql("SELECT count(*) FROM inventory_completions"), "1");
      assert.equal(
        sql("SELECT event_id || '/' || status FROM inventory_completions"),
        "evt_1/succeeded",
      );
    },
    async terminal(id, runId, type) {
      await send(204, {
        raw: JSON.stringify({ ...event, id, runId, type }),
      });
    },
  };
}
