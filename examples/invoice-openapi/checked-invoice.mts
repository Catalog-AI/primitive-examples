import type { getInvoiceWorkerForANodeAPI } from "./invoice.ts";
import {
  SubmitInvoiceBody, SubmitInvoice202Response, GetInvoice202Response, GetInvoice200Response,
} from "./invoice.zod.ts";

type Client = ReturnType<typeof getInvoiceWorkerForANodeAPI>;

// Use one authenticated account for the lifetime of this client.
export async function submitChecked(client: Client, draft: unknown) {
  const invoice = SubmitInvoiceBody.safeParse(draft);
  if (!invoice.success) return { status: "invalid-input" } as const;

  const { id, cents } = invoice.data;
  const path = `/invoices/${id}`;
  const total = cents.reduce((sum, amount) => sum + amount, 0);
  const saved = await client.submitInvoice(invoice.data).catch(() => null);
  if (saved?.status === 409) return { status: "conflict" } as const;
  if (saved && [400, 401, 413, 415].includes(saved.status)) {
    return { status: "rejected", code: saved.status } as const;
  }

  // An unknown POST outcome must never turn into a lookup by ID alone.
  const receipt = SubmitInvoice202Response.safeParse(saved?.data);
  if (saved?.status !== 202 || !receipt.success || receipt.data.statusUrl !== path ||
      saved.headers.get("location") !== path) {
    return { status: "unconfirmed" } as const;
  }

  async function read() {
    const job = await client.getInvoice(id).catch(() => null);
    if (!job || job.status === 503) return { status: "unknown" } as const;
    if (job.status === 401 || job.status === 404) {
      return { status: "rejected", code: job.status } as const;
    }
    if (job.status === 202) {
      const pending = GetInvoice202Response.safeParse(job.data);
      if (pending.success) return pending.data;
    }
    if (job.status === 200) {
      const done = GetInvoice200Response.safeParse(job.data);
      if (done.success) {
        const result = done.data.result;
        if (result.count !== cents.length || result.total !== total) {
          return { status: "mismatch" } as const;
        }
        return done.data;
      }
    }
    return { status: "invalid-response" } as const;
  }

  return { status: "accepted", read } as const;
}
