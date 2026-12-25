"use client";

import { useEffect, useState } from "react";
import { createApi, fakeBaseQuery, QueryStatus } from "@reduxjs/toolkit/query/react";

type Outcome =
  | { status: "succeeded"; stockoutPercent: number }
  | { status: "pending" | "not_found" | "conflict" | "unknown" };

type View = {
  // Nonsecret identity for this session and grant. Change it when either changes.
  viewKey: string;
  revision: string;
};

const readLimit = 10_000; // Covers headers and body of one read.
const pollDelay = 5_000;
const watchLimit = 10 * 60_000; // Then automatic checks stop until resumed.
const validRevision = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);
const unknown: Outcome = { status: "unknown" };

// Every outcome, including unknown, is stored as data. A failed read therefore
// replaces an earlier pending or succeeded result instead of leaving it behind.
export const forecastApi = createApi({
  reducerPath: "forecastApi",
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    getForecast: build.query<Outcome, View>({
      keepUnusedDataFor: 0,
      async queryFn({ revision }, { signal }) {
        if (!validRevision(revision) || signal.aborted) return { data: unknown };
        const controller = new AbortController();
        const stop = () => controller.abort();
        signal.addEventListener("abort", stop, { once: true });
        const timeout = setTimeout(stop, readLimit);
        try {
          const response = await fetch(`/forecasts/${revision}`, {
            method: "GET", mode: "same-origin", credentials: "same-origin",
            cache: "no-store", redirect: "error", signal: controller.signal,
          });
          return { data: await parse(response) };
        } catch {
          return { data: unknown }; // Keep error details out of the store.
        } finally {
          clearTimeout(timeout);
          signal.removeEventListener("abort", stop);
          stop(); // Release any unread body.
        }
      },
    }),
  }),
});

async function parse(response: Response): Promise<Outcome> {
  const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return unknown;
  const body: unknown = await response.json();
  if (response.status !== 200) {
    if (!hasOnly(body, "status")) return unknown;
    if (response.status === 202 && body.status === "pending") return { status: "pending" };
    if (response.status === 404 && body.status === "not_found") return { status: "not_found" };
    if (response.status === 409 && body.status === "conflict") return { status: "conflict" };
    return unknown;
  }
  if (!hasOnly(body, "status", "result") || body.status !== "succeeded") return unknown;
  if (!hasOnly(body.result, "stockoutPercent")) return unknown;
  const { stockoutPercent } = body.result;
  return typeof stockoutPercent === "number" && stockoutPercent >= 0 && stockoutPercent <= 100
    ? { status: "succeeded", stockoutPercent } : unknown;
}

function hasOnly(value: unknown, ...keys: string[]): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const found = Object.keys(value);
  return found.length === keys.length && keys.every((key) => found.includes(key));
}

// `status` is the cache request status. `data` can be left over from an earlier
// read, so check both. Kept at module scope so its identity is stable.
function pollWhilePending({ status, data }: { status: QueryStatus; data?: unknown }): number {
  return status === QueryStatus.fulfilled && hasOnly(data, "status") && data.status === "pending"
    ? pollDelay : 0;
}

function describe(outcome: Outcome): string {
  switch (outcome.status) {
    case "succeeded": return `Estimated stockout risk is ${outcome.stockoutPercent}%.`;
    case "pending": return "Saved. Not finished at the last check.";
    case "not_found": return "Forecast unavailable for this session.";
    case "conflict": return "The input or worker changed. Review the approval.";
    case "unknown": return "Could not confirm the forecast. Check the original approval and queue. Do not resubmit.";
  }
}

export function ForecastStatus({ viewKey, revision }: View) {
  if (!viewKey.trim() || !validRevision(revision)) return <p>Choose an approved forecast.</p>;
  return <Status key={JSON.stringify([viewKey, revision])} viewKey={viewKey} revision={revision} />;
}

function Status(view: View) {
  const [watching, setWatching] = useState(true);
  // currentData belongs to these arguments. `data` may belong to earlier ones.
  const { currentData, isError, isFetching, refetch } = forecastApi.useGetForecastQuery(view, {
    pollingInterval: watching ? pollWhilePending : 0,
  });

  useEffect(() => {
    if (!watching) return undefined;
    const timer = setTimeout(() => setWatching(false), watchLimit);
    return () => clearTimeout(timer);
  }, [watching]);

  const outcome = isError ? unknown : currentData;
  const pending = outcome?.status === "pending";
  // Keep the pending text during a poll so screen readers don't repeat it.
  const message = !outcome || (isFetching && !pending) ? "Checking…" : describe(outcome);

  return (
    <div role="group" aria-label="Stock forecast status">
      <p role="status">{message}</p>
      {pending && <p>{watching ? "Checking automatically." : "Automatic checks are stopped."}</p>}
      <button type="button" disabled={isFetching} onClick={() => { void refetch(); }}>Check now</button>
      {(!outcome || pending) && (
        <button type="button" onClick={() => setWatching(!watching)}>
          {watching ? "Stop automatic checks" : "Resume automatic checks"}
        </button>
      )}
    </div>
  );
}
