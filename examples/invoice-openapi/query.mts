import { QueryObserver, type QueryClient } from "@tanstack/query-core";
import type { Client } from "openapi-fetch";
import type { paths } from "./invoice.d.ts";

type Reads = paths["/invoices/{id}"]["get"]["responses"];
type Invoice = paths["/invoices"]["post"]["requestBody"]["content"]["application/json"];
type Progress = Reads[200]["content"]["application/json"] | Reads[202]["content"]["application/json"];
type Read = Progress | { status: "unavailable" | "rejected" };
type Reply = { data?: { statusUrl: string; status?: string }; response: Response };
export type View = Read | { status: "unconfirmed" | "conflict" };

// One signed-in view, one immutable request. Close before changing account or input.
export function invoiceView(
  cache: QueryClient, api: Client<paths>, input: Invoice,
  show: (value: View | undefined) => void,
) {
  const body = structuredClone(input);
  const key = ["invoice", crypto.randomUUID()];
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let posting = false;
  let stopped = false;
  let observer: QueryObserver<Read> | undefined;

  // Both use the same private copy. Only send can save.
  const send = () => post(202, (signal) => api.POST("/invoices", { body, signal }));
  const confirm = () => post(200, (signal) => api.POST("/invoices/requests/confirm", { body, signal }));

  async function post(expected: 200 | 202, call: (signal: AbortSignal) => Promise<Reply>) {
    if (signal.aborted || posting || stopped || observer) return;
    posting = true;
    show(undefined);
    if (signal.aborted) return;
    const reply = await call(AbortSignal.any([signal, AbortSignal.timeout(15_000)])).catch(() => undefined);
    posting = false;
    if (signal.aborted) return;

    const status = reply?.response.status;
    if (status === 409 || status === 400 || status === 401 || status === 413 || status === 415) {
      stopped = true;
      return show({ status: status === 409 ? "conflict" : "rejected" });
    }
    const path = `/invoices/${body.id}`;
    const job = reply?.data;
    const known = expected === 202 || job?.status === "pending" || job?.status === "succeeded";
    if (status !== expected || !known || job?.statusUrl !== path || reply?.response.headers.get("location") !== path) {
      return show({ status: "unconfirmed" });
    }

    // A new observer cannot inherit the previous login's placeholder data.
    observer = new QueryObserver<Read>(cache, {
      queryKey: key,
      enabled: false, retry: false, gcTime: 0, networkMode: "always",
      placeholderData: undefined, initialData: undefined, refetchInterval: false,
      notifyOnChangeProps: "all",
      queryFn: async ({ signal: reading }) => {
        signal.throwIfAborted();
        const { data, response } = await api.GET("/invoices/{id}", {
          params: { path: { id: body.id } },
          signal: AbortSignal.any([reading, signal, AbortSignal.timeout(15_000)]),
        });
        if (response.status === 202 && data?.status === "pending") return data;
        if (response.status === 200 && data?.status === "succeeded") return data;
        if (response.status === 401 || response.status === 404) return { status: "rejected" };
        return { status: "unavailable" };
      },
    });
    observer.subscribe(({ data, isError, isFetching }) => {
      if (signal.aborted || stopped) return;
      if (isFetching) return show(undefined);
      if (isError) return show({ status: "unavailable" });
      stopped = data?.status === "succeeded" || data?.status === "rejected";
      show(data);
    });
    await refresh();
  }

  // Only a confirmed POST allows a GET. Share an in-flight read across clicks.
  async function refresh() {
    if (!signal.aborted && !stopped) await observer?.refetch({ cancelRefetch: false });
  }

  function close() {
    if (signal.aborted) return;
    lifetime.abort();
    observer?.destroy();
    observer = undefined;
    cache.removeQueries({ queryKey: key, exact: true });
    show(undefined);
  }

  return { send, confirm, refresh, close };
}
