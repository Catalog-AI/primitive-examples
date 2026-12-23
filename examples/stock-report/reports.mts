import { hash } from "node:crypto";
import type { Handler } from "hono";
import { readJobResult, readJobStatus, requestJobChecked } from "./first-job-stock/client.mjs";

type Shop = {
  authenticate: (request: Request) => Promise<string | null>;
  // Look up a closed stock count this owner can still access.
  readCount: (owner: string, revision: string) => Promise<number | null>;
};

export function stockReport({ authenticate, readCount }: Shop): Handler {
  return async (c) => {
    c.header("Cache-Control", "private, no-store");
    const owner = await authenticate(c.req.raw);
    if (!owner?.trim()) return c.body(null, 401);
    const revision = c.req.param("revision") ?? "";
    if (!/^[1-9]\d{0,8}$/.test(revision)) return c.body(null, 400);
    const stock = await readCount(owner, revision);
    if (stock === null) return c.notFound();
    if (!Number.isSafeInteger(stock) || stock < 0 || stock > 999) return c.body(null, 500);

    // Retries of one immutable revision use the same ID and bytes.
    const id = hash("sha256", JSON.stringify([owner, revision]), "hex");
    if (c.req.method === "POST") {
      const saved = await requestJobChecked(id, Buffer.from(JSON.stringify(stock)));
      if (!saved.ok) {
        // Retrying cannot fix a confirmed mismatch. Any other failure leaves the save unconfirmed.
        if (saved.outcome === "conflict") return c.json({ error: "revision_conflict" }, 409);
        return c.json({ error: "save_unconfirmed" }, 503);
      }
      if (saved.receipt.status === "succeeded") return c.redirect(c.req.path, 303);
      c.header("Location", c.req.path);
      return c.json({ status: "pending" }, 202);
    }

    const job = await readJobStatus(id);
    if (!job.ok) return c.json({ error: "status_unavailable" }, 503);
    if (job.receipt.status === "pending") return c.json({ status: "pending" }, 202);
    const result = await readJobResult(job.receipt);
    if (!result.ok) return c.json({ error: "result_unavailable" }, 503);
    if (!matchesCount(result.value, stock)) return c.json({ error: "unexpected_report" }, 503);
    return c.body(JSON.stringify(result.value), 200, {
      "Content-Type": "application/json",
      "Content-Disposition": 'attachment; filename="stock-report.json"',
    });
  };
}

function matchesCount(value: unknown, stock: number) {
  return value !== null && typeof value === "object" && Object.keys(value).length === 2 &&
    "stock" in value && value.stock === stock &&
    "stockouts" in value && typeof value.stockouts === "number" &&
    Number.isInteger(value.stockouts) && value.stockouts >= 0 && value.stockouts <= 100_000;
}
