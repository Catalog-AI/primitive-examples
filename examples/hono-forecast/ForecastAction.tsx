"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  // Nonsecret identity for this session and grant. Change it when either changes.
  viewKey: string;
  revision: string;
  newApproval?: { csrfToken: string } | undefined;
};

const unknown = "Could not confirm the forecast. Check the original approval and queue. Do not resubmit.";

async function describe(response: Response): Promise<string> {
  if (response.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return unknown;
  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || !("status" in data)) return unknown;
  if (response.status === 202 && data.status === "pending") return "Saved. Check again after the worker finishes.";
  if (response.status === 404 && data.status === "not_found") return "Forecast unavailable for this session.";
  if (response.status === 409 && data.status === "conflict") return "The input or worker changed. Review the approval.";
  if (response.status !== 200 || data.status !== "succeeded" || !("result" in data)) return unknown;
  const result = data.result;
  if (!result || typeof result !== "object" || !("stockoutPercent" in result)) return unknown;
  const risk = result.stockoutPercent;
  return typeof risk === "number" && risk >= 0 && risk <= 100
    ? `Estimated stockout risk is ${risk}%.` : unknown;
}

export function ForecastAction(props: Props) {
  const { viewKey, revision } = props;
  if (!viewKey.trim() || !/^[A-Za-z0-9_-]+$/.test(revision)) return <p>Choose an approved forecast.</p>;
  return <Controls key={JSON.stringify([viewKey, revision])} {...props} />;
}

function Controls({ revision, newApproval }: Props) {
  const active = useRef<AbortController | null>(null);
  const started = useRef(false);
  const [state, setState] = useState({ busy: false, message: "" });
  const token = newApproval?.csrfToken ?? "";
  const canRun = !state.message && token.trim().length > 0;

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  async function request(method: "GET" | "POST") {
    if (active.current || (method === "POST" && (started.current || !canRun))) return;
    started.current = true;
    const controller = new AbortController();
    active.current = controller;
    setState({ busy: true, message: method === "POST" ? "Saving request…" : "Checking result…" });
    function finish(message: string) {
      if (active.current !== controller) return;
      active.current = null;
      setState({ busy: false, message });
    }
    const timeout = setTimeout(() => {
      controller.abort();
      finish(unknown);
    }, 10_000);
    controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    try {
      const response = await fetch(`/forecasts/${revision}`, {
        method, mode: "same-origin", credentials: "same-origin", cache: "no-store",
        redirect: "error", signal: controller.signal,
        headers: method === "POST" ? { "X-CSRF-Token": token } : {},
      });
      finish(await describe(response));
    } catch {
      finish(unknown); // The server may already have saved the request.
    } finally {
      clearTimeout(timeout);
    }
  }

  return (
    <div role="group" aria-label="Stock forecast">
      {canRun && <button type="button" onClick={() => request("POST")}>Run forecast</button>}
      <button type="button" disabled={state.busy} onClick={() => request("GET")}>Check result</button>
      <p role="status">{state.message}</p>
    </div>
  );
}
