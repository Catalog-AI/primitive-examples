import { hash } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import {
  readJobResult, readJobStatus, readJobStatusChecked, requestJobChecked,
} from "./invoice-worker/first-job/client.mjs";

const t = initTRPC.context<{ owner: string | null }>().create({
  isDev: false,
  errorFormatter: ({ shape }) => ({ ...shape, message: shape.data.code }),
});

const signedIn = t.procedure.use(({ ctx, next }) => {
  if (!ctx.owner?.trim()) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { owner: ctx.owner } });
});

function invoiceId(value: unknown) {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) throw Error("Invalid ID");
  return value;
}

function invoice(value: unknown) {
  if (!value || typeof value !== "object" || !("id" in value) || !("cents" in value) ||
      Object.keys(value).length !== 2 || !Array.isArray(value.cents) ||
      !value.cents.length || value.cents.length > 1_000) throw Error("Invalid invoice");

  // Use canonical strings on the wire so JSON parsing cannot round fractional cents.
  const cents = value.cents.map((amount: unknown) => {
    if (typeof amount !== "string" || !/^(0|[1-9][0-9]{0,7})$/.test(amount)) throw Error("Invalid cents");
    return amount;
  });
  return { id: invoiceId(value.id), cents };
}

// Two accounts can use the same invoice ID. Never return the internal queue key.
const key = (owner: string, id: string) => hash("sha256", JSON.stringify([owner, id]));

// Submit and confirm must produce identical bytes for the same amounts.
const encode = (cents: string[]) => Buffer.from(JSON.stringify(cents.map(Number)));

export const router = t.router({
  submit: signedIn.input(invoice).mutation(async ({ ctx, input }) => {
    const saved = await requestJobChecked(key(ctx.owner, input.id), encode(input.cents));
    if (!saved.ok) {
      throw new TRPCError({ code: saved.outcome === "conflict" ? "CONFLICT" : "SERVICE_UNAVAILABLE" });
    }
    return { id: input.id };
  }),

  // This only reads. As a mutation, tRPC requires POST and keeps cents out of the URL.
  confirm: signedIn.input(invoice).mutation(async ({ ctx, input }) => {
    const read = await readJobStatusChecked(key(ctx.owner, input.id), encode(input.cents));
    if (!read.ok) {
      throw new TRPCError({ code: read.outcome === "conflict" ? "CONFLICT" : "SERVICE_UNAVAILABLE" });
    }
    return { status: read.receipt.status };
  }),

  status: signedIn.input(invoiceId).query(async ({ ctx, input }) => {
    const read = await readJobStatus(key(ctx.owner, input));
    // A missing request and an unreadable queue must never look like success.
    if (!read.ok) throw new TRPCError({ code: "SERVICE_UNAVAILABLE" });
    if (read.receipt.status === "pending") return { status: "pending" } as const;
    const saved = await readJobResult(read.receipt);
    const result = saved.ok && saved.value;
    if (!result || typeof result !== "object" || !("count" in result) || !("total" in result) ||
        typeof result.count !== "number" || !Number.isSafeInteger(result.count) || result.count < 1 ||
        typeof result.total !== "number" || !Number.isSafeInteger(result.total) || result.total < 0) {
      throw new TRPCError({ code: "SERVICE_UNAVAILABLE" });
    }
    return { status: "succeeded", count: result.count, total: result.total } as const;
  }),
});

// Mount at /trpc. Derive owner once from server authentication for the whole batch.
export function handle(req: Request, owner: string | null) {
  return fetchRequestHandler({
    endpoint: "/trpc", req, router, createContext: () => ({ owner }),
    allowMethodOverride: true, maxBatchSize: 4,
    responseMeta: () => ({ headers: new Headers({ "cache-control": "private, no-store" }) }),
  });
}
