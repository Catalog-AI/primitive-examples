"use client";

import { Suspense, useState } from "react";
import { useParams } from "next/navigation";

function SavedForecast() {
  const { id } = useParams<{ id: string }>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: string; message: string }>();

  async function check() {
    setBusy(true);
    try {
      const response = await fetch("/api/forecasts/" + encodeURIComponent(id), {
        cache: "no-store", redirect: "error",
      });
      const { state, p90 } = await response.json();
      if (!response.ok && state !== "mismatch") throw new Error();
      const message = state === "succeeded" ? "90th percentile demand is " + p90 + " units."
        : state === "submission_unknown" ? "The job may have run. Check the project before spending again."
        : state === "pending_approval" ? "No claim recorded yet. An approval may still be in flight."
        : "Forecast state is " + state + ".";
      setResult({ id, message });
    } catch {
      setResult({ id, message: "Could not read this request. Check your account, then try reading it again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-6 py-12">
      <h1 className="text-3xl font-semibold">Saved stock forecast</h1>
      <p>Checking this request never starts a run. Allow a few seconds between checks.</p>
      <button className="rounded-md border px-4 py-2" disabled={busy} onClick={check}>
        {busy ? "Checking…" : "Check result"}
      </button>
      <p role="status">{result?.id === id ? result.message : ""}</p>
    </main>
  );
}

export default function SavedPage() {
  return <Suspense fallback={<p>Opening forecast…</p>}><SavedForecast /></Suspense>;
}
