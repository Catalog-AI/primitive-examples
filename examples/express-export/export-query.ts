import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { resumeExport } from "./poll.mjs";

// scope is an opaque client-side label that changes on every sign-in or tenant switch.
// The server gets the identity from the session, never from this label.
export type Report = Readonly<{ scope: string; key: string; month: string }>;

function path({ scope, key, month }: Report) {
  if (typeof scope !== "string" || !scope || typeof key !== "string" || typeof month !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(key) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Expected a signed-in session, export key and YYYY-MM month");
  }
  return `/exports/${key}`;
}

export class LostReply extends Error {}

// Only call mutate() from a user action. Never queue this write for reconnect.
export function saveExport(report: Report) {
  const url = path(report);
  const { month } = report;
  return mutationOptions({
    retry: false,
    networkMode: "always",
    gcTime: 0,
    async mutationFn() {
      let reply: Response;
      try {
        reply = await fetch(url, {
          method: "PUT", body: JSON.stringify({ month }), headers: { "Content-Type": "application/json" },
          cache: "no-store", credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new LostReply("No save reply. Check this request before sending again.");
      }
      if (reply.status !== 200 && reply.status !== 202) {
        void reply.body?.cancel().catch(() => {});
        if (reply.status === 503) throw new Error(`Busy. Wait ${reply.headers.get("Retry-After") ?? "1"}s before checking.`);
        throw new Error(`Save returned HTTP ${reply.status}. Check the account, key and month.`);
      }
      const expected = reply.status === 202 ? "pending" : "succeeded";
      const receipt = await reply.json().catch(() => null);
      if (reply.headers.get("Location") !== url || receipt?.month !== month || receipt.status !== expected) {
        throw new LostReply("Save not confirmed. Check this request before sending again.");
      }
    },
  });
}

// Create once when opening the status view. Each view gets a fresh cache entry.
export function watchExport(report: Report) {
  path(report);
  const { scope, key, month } = report;
  const deadline = Date.now() + 60_000;
  let checks = 0;
  return queryOptions({
    queryKey: ["express-export", scope, key, month, crypto.randomUUID()] as const,
    gcTime: 0, staleTime: "static", placeholderData: undefined,
    retry: false, retryOnMount: false, refetchOnMount: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false, refetchIntervalInBackground: false,
    async queryFn({ signal }) {
      const left = deadline - Date.now();
      if (left <= 0 || checks >= 30) return { status: "paused", retryAfterMs: 0 } as const;
      checks++;
      // One GET per tick. The shared reader validates the month, size and digest fields.
      const read = await resumeExport({ key, month, signal, maxPolls: 1, budgetMs: Math.min(left, 10_000) });
      if (read.status !== "pending") return read;
      const delay = read.reason === "server-busy" ? read.retryAfterMs : 2_000;
      if (checks >= 30 || delay >= deadline - Date.now()) {
        return { status: "paused", retryAfterMs: delay } as const;
      }
      return { status: "waiting", delay } as const;
    },
    refetchInterval({ state }) {
      return state.fetchStatus === "idle" && state.status === "success" && state.data?.status === "waiting"
        ? state.data.delay : false;
    },
  });
}
