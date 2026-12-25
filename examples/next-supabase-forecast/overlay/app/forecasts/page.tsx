"use client";

import { useRef, useState } from "react";
import type { Review } from "@/lib/primitive-forecast/routes.mts";

function dollars(microUsd: number) {
  const digits = String(microUsd).padStart(7, "0");
  return "$" + digits.slice(0, -6) + "." + digits.slice(-6);
}
const button = "rounded-md bg-foreground px-4 py-2 text-background disabled:opacity-50";

export default function ForecastPage() {
  const [review, setReview] = useState<Review>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const attempted = useRef(false);
  const [locked, setLocked] = useState(false);

  async function quote() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/forecasts", {
        method: "POST", headers: { "x-forecast-intent": "review" }, redirect: "error",
      });
      if (!response.ok) throw new Error();
      setReview(await response.json());
    } catch {
      setMessage("Could not prepare a quote. Check your sign-in and forecast settings.");
    } finally {
      setBusy(false);
    }
  }

  async function approve(id: string) {
    if (attempted.current) return;
    attempted.current = true;
    setLocked(true);
    setMessage("Sending approval…");
    try {
      const response = await fetch("/api/forecasts/" + encodeURIComponent(id) + "/approve", {
        method: "POST", headers: { "x-forecast-intent": "approve" }, redirect: "error",
      });
      const { state } = await response.json();
      setMessage(state === "submitted" ? "Submitted. Open the saved forecast for progress."
        : "Approval returned " + state + ". Check the saved forecast before taking any further action.");
    } catch {
      setMessage("The reply was lost. Check the saved forecast. Do not submit again.");
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-6 py-12">
      <h1 className="text-3xl font-semibold">Plan four weeks of stock</h1>
      <p>Simulate 5,000 four-week periods using twelve weeks of sample sales.
        Check how many units would cover nine out of ten outcomes.</p>
      {!review ? (
        <button className={button} disabled={busy} onClick={quote}>
          {busy ? "Checking price…" : "Get a quote"}
        </button>
      ) : (
        <>
          <section className="space-y-2 break-all rounded-lg border p-4">
            <h2 className="font-semibold">Review the saved request</h2>
            <p>Workspace {review.workspaceId} · Project {review.projectId} · {review.environment}</p>
            <p>Forecast version {review.versionId}</p>
            <pre className="whitespace-pre-wrap">{review.payload}</pre>
            <p>Up to {review.maxAttempts} attempts of {review.timeoutSeconds} seconds each</p>
            <p>Quote {dollars(review.costMicroUsd)} · Maximum credit {dollars(review.maxCreditMicroUsd)}</p>
            <p>Approval limit at the final price check {dollars(review.sharedCapMicroUsd)}</p>
          </section>
          <p>Save <a className="underline" target="_blank" rel="noopener noreferrer" href={"/forecasts/" + review.id}>this forecast link</a> to check it later.
            The quote reserves nothing. The price or version could change before submission.
            Unclaimed requests expire after 15 minutes.</p>
          <button className={button} disabled={locked} onClick={() => approve(review.id)}>
            {locked ? "Approval attempted" : "Approve forecast"}
          </button>
        </>
      )}
      <p role="status">{message}</p>
    </main>
  );
}
