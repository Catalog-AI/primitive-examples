import { hash } from "node:crypto";
import { os } from "@orpc/server";
import { BodyLimitPlugin, RPCHandler } from "@orpc/server/fetch";
import { z } from "zod";
import {
  readJobResult, readJobStatusChecked, requestJobChecked,
} from "./invoice-worker/first-job/client.mjs";

// Plain decimal strings keep a JSON parser from rounding fractional cents.
const invoice = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  cents: z.array(z.string().regex(/^(0|[1-9][0-9]{0,7}|100000000)$/)).min(1).max(1000),
});
const report = z.strictObject({
  count: z.int().min(1).max(1000),
  total: z.int().min(0).max(100_000_000_000),
});

const signedIn = os.$context<{ owner: string | null }>()
  .errors({
    UNAUTHORIZED: {},
    CONFLICT: { message: "Different amounts or worker version." },
    RECEIPT_UNKNOWN: { status: 503, message: "Check the original queue." },
  })
  .use(({ context, errors, next }) => {
    if (!context.owner?.trim()) throw errors.UNAUTHORIZED();
    return next({ context: { owner: context.owner } });
  })
  .input(invoice)
  .use(({ context, next }, input) => {
    // Both procedures use the same owner, revision and ordered amounts.
    const key = hash("sha256", JSON.stringify([context.owner, input.id]));
    const bytes = Buffer.from(JSON.stringify(input.cents.map(Number)));
    return next({ context: { key, bytes } });
  });

const router = {
  submit: signedIn.handler(async ({ context, input, errors }) => {
    const saved = await requestJobChecked(context.key, context.bytes);
    if (!saved.ok) {
      if (saved.outcome === "conflict") throw errors.CONFLICT();
      throw errors.RECEIPT_UNKNOWN();
    }
    return { id: input.id, status: saved.receipt.status };
  }),

  check: signedIn.handler(async ({ context, input, errors }) => {
    const read = await readJobStatusChecked(context.key, context.bytes);
    if (!read.ok) {
      if (read.outcome === "conflict") throw errors.CONFLICT();
      throw errors.RECEIPT_UNKNOWN();
    }
    if (read.receipt.status === "pending") return { status: "pending" } as const;

    // Only use the completed receipt for this exact input to read the saved result.
    const saved = await readJobResult(read.receipt);
    if (!saved.ok) throw errors.RECEIPT_UNKNOWN();
    const result = report.safeParse(saved.value);
    if (!result.success || result.data.count !== input.cents.length) throw errors.RECEIPT_UNKNOWN();
    return { status: "succeeded", result: result.data } as const;
  }),
};
export type InvoiceRouter = typeof router;

const handler = new RPCHandler(router, {
  plugins: [new BodyLimitPlugin({ maxBodySize: 16_384 })],
});

// Mount at /rpc. Only the server supplies the account from the authenticated session.
export async function handle(request: Request, owner: string | null) {
  const headers = { "cache-control": "private, no-store" };
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, allow: "POST" } });
  }
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return new Response(null, { status: 415, headers });
  }
  const { response } = await handler.handle(request, { prefix: "/rpc", context: { owner } });
  if (!response) return new Response(null, { status: 404, headers });
  response.headers.set("cache-control", headers["cache-control"]);
  return response;
}
