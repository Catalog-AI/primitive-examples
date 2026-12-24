import type { getInvoiceWorkerForANodeAPI } from "./invoice.ts";
import {
  SubmitInvoiceBody, SubmitInvoice202Response, ConfirmInvoice200Response,
  GetInvoice202Response, GetInvoice200Response,
} from "./invoice.zod.ts";

type Client = ReturnType<typeof getInvoiceWorkerForANodeAPI>;
type Invoice = Parameters<Client["submitInvoice"]>[0];
type Reply = Awaited<ReturnType<Client["submitInvoice" | "confirmInvoice"]>>;

// Use one authenticated account for the lifetime of this client.
/** Save the invoice, or find the same one already saved. */
export async function submitChecked(client: Client, draft: unknown) {
  const invoice = SubmitInvoiceBody.safeParse(draft);
  if (!invoice.success) return { status: "invalid-input" } as const;
  const reply = await client.submitInvoice(invoice.data).catch(() => null);
  const receipt = SubmitInvoice202Response.safeParse(reply?.data);
  const statusUrl = reply?.status === 202 && receipt.success ? receipt.data.statusUrl : null;
  return openJob(client, invoice.data, reply, statusUrl);
}

/** Check for a saved invoice after a lost reply. Never submits. */
export async function confirmChecked(client: Client, draft: unknown) {
  const invoice = SubmitInvoiceBody.safeParse(draft); // Both routes take the same input.
  if (!invoice.success) return { status: "invalid-input" } as const;
  const reply = await client.confirmInvoice(invoice.data).catch(() => null);
  const receipt = ConfirmInvoice200Response.safeParse(reply?.data);
  const statusUrl = reply?.status === 200 && receipt.success ? receipt.data.statusUrl : null;
  return openJob(client, invoice.data, reply, statusUrl);
}

// Makes no request itself. Only a matching receipt gives the caller read().
function openJob(client: Client, { id, cents }: Invoice, reply: Reply | null, statusUrl: string | null) {
  if (reply?.status === 409) return { status: "conflict" } as const;
  if (reply && [400, 401, 413, 415].includes(reply.status)) {
    return { status: "rejected", code: reply.status } as const;
  }

  // An unknown POST outcome must never turn into a lookup by ID alone.
  const path = `/invoices/${id}`;
  if (!reply || statusUrl !== path || reply.headers.get("location") !== path) {
    return { status: "unconfirmed" } as const;
  }
  const total = cents.reduce((sum, amount) => sum + amount, 0);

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
