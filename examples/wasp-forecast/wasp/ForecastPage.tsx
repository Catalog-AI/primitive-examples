import { useEffect, useState } from "react";
import { listForecasts, requestForecast, useQuery } from "wasp/client/operations";

export function ForecastPage() {
  const { data, error, refetch } = useQuery(listForecasts);
  const pending = data?.tickets.some((ticket) => ticket.state === "pending");
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void refetch(), 5_000);
    return () => window.clearInterval(timer);
  }, [pending, refetch]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function request(engine: "local" | "hosted", recheck?: string) {
    if (
      engine === "hosted" &&
      !window.confirm(
        "Use the configured service with the synthetic sample? A run can incur charges.",
      )
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      await requestForecast({ engine, recheck });
      await refetch();
    } catch {
      setNotice("Could not confirm the request. Refresh to check the saved forecast.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert">Forecasts unavailable. Sign in as an admin.</p>;
  if (!data) return <p>Loading forecasts…</p>;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <a href="/admin" className="underline">
        Back to analytics
      </a>
      <h1 className="text-3xl font-semibold">28-day demand forecast</h1>
      <p>
        250,000 simulations from four synthetic weeks. Each method uses the same sample for a UTC
        day. Each admin gets one result per method per day.
      </p>
      <div className="flex gap-3">
        <button
          className="rounded border px-4 py-2"
          disabled={busy}
          onClick={() => request("local")}
        >
          Run on a local thread
        </button>
        {data.hostedEnabled && (
          <button
            className="rounded border px-4 py-2"
            disabled={busy}
            onClick={() => request("hosted")}
          >
            Run hosted · may incur charges
          </button>
        )}
      </div>
      <p aria-live="polite">{notice}</p>
      <h2 className="text-xl font-semibold">Recent forecasts</h2>
      {!data.tickets.length && <p>No forecasts yet.</p>}
      <ul className="divide-y">
        {data.tickets.map((ticket) => (
          <li className="flex flex-wrap justify-between gap-2 py-4" key={ticket.id}>
            <span>
              {ticket.day} · {ticket.engine}
            </span>
            {ticket.forecast ? (
              <strong>
                Median {ticket.forecast.p50} units · 90th percentile {ticket.forecast.p90}
              </strong>
            ) : ticket.state === "pending" ? (
              <span>Pending · checked every minute</span>
            ) : (
              <button
                className="underline"
                disabled={busy || (ticket.engine === "hosted" && !data.hostedEnabled)}
                onClick={() => request(ticket.engine === "local" ? "local" : "hosted", ticket.id)}
              >
                Stopped · recheck original request
              </button>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
