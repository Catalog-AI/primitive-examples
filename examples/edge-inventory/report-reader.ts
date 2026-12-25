export type ReportState =
  | { kind: "idle" | "checking" | "pending" | "sign-in" | "unavailable" | "review" | "expired" | "unconfirmed" }
  | { kind: "ready", csv: Blob };

async function result(reply: Response): Promise<ReportState> {
  if (reply.redirected) return { kind: "unconfirmed" };
  switch (reply.status) {
    case 202: return { kind: "pending" };
    case 401: return { kind: "sign-in" };
    case 404: return { kind: "unavailable" };
    case 409: return { kind: "review" };
    case 410: return { kind: "expired" };
    case 200: {
      const type = reply.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (type !== "text/csv") break;
      const csv = await reply.blob();
      if (csv.size) return { kind: "ready", csv };
    }
  }
  return { kind: "unconfirmed" };
}

// Keep one reader per panel. The app supplies its own authenticated GET adapter.
export function createReportReader(
  read: (exportId: string, init: RequestInit) => Promise<Response>,
  show: (state: ReportState) => void,
) {
  let active: AbortController | undefined;
  return {
    reset() {
      active?.abort();
      active = undefined;
      show({ kind: "idle" });
    },
    async check(exportId: string) {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      show({ kind: "checking" });
      let state: ReportState;
      try {
        const reply = await read(exportId, {
          method: "GET", cache: "no-store", redirect: "error", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        state = await result(reply);
      } catch {
        state = { kind: "unconfirmed" };
      }
      // A newer check or sign-out can overtake even a successful body read.
      if (controller.signal.aborted) return;
      active = undefined;
      show(state);
    },
  };
}
