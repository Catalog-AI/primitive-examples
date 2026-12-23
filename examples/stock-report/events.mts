import type { Handler } from "hono";

// Wrap stockReport on the existing route. Ordinary downloads and saves pass through.
export function stockReportEvents(report: Handler): Handler {
  return async (c, next) => {
    if (c.req.query("watch") !== "1") return report(c, next);
    c.header("Cache-Control", "private, no-store");
    if (c.req.method !== "GET") return c.body(null, 405, { Allow: "GET" });
    const { signal } = c.req.raw;
    if (signal.aborted) return c.body(null, 204);

    // Recheck access and verify any finished report with the same GET handler.
    const reply = await report(c, next);
    if (!(reply instanceof Response)) return c.body(null, 503);
    if (reply.status !== 200 && reply.status !== 202) return reply;
    await reply.body?.cancel();
    c.header("Content-Disposition", undefined);
    if (signal.aborted) return c.body(null, 204);

    // One state per connection. EventSource reconnects after EOF until the page closes it.
    const state = reply.status === 200 ? "ready" : "pending";
    return c.body(`retry: 5000\ndata: ${state}\n\n`, 200, { "Content-Type": "text/event-stream" });
  };
}
