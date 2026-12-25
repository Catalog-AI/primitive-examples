import { createORPCClient, type InferClientInputs } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { ClientRetryPlugin } from "@orpc/client/plugins";
import type { RouterClient } from "@orpc/server";
import type { InvoiceRouter } from "./router.mts";

type API = RouterClient<InvoiceRouter>;
type Invoice = InferClientInputs<API>["submit"];
type Send = (request: Request, init: RequestInit) => Promise<Response>;
class LostReply extends Error {}

export function invoiceClient(url: string, send: Send = (request, init) => fetch(request, init)) {
  const link = new RPCLink({
    url,
    async fetch(request, init) {
      try {
        return await send(request, init);
      } catch (cause) {
        if (!(cause instanceof TypeError) || request.signal.aborted) throw cause;
        throw new LostReply("No response from the server", { cause });
      }
    },
    plugins: [new ClientRetryPlugin({
      default: {
        retry: ({ path }) => path.length === 1 && path[0] === "check" ? 1 : 0,
        shouldRetry: ({ error, signal }) => error instanceof LostReply && !signal?.aborted,
        retryDelay: 250,
      },
    })],
  });
  const api: API = createORPCClient(link);

  // Keep the original amounts even when the user edits the form during a retry.
  return {
    submit: (input: Invoice, signal?: AbortSignal) => api.submit(structuredClone(input), { signal }),
    check: (input: Invoice, signal?: AbortSignal) => api.check(structuredClone(input), { signal }),
  };
}
