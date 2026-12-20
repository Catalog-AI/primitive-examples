"use client";

import { useEffect, useState } from "react";
import styles from "./page.module.css";

type Report = {
  id: string;
  stock: number;
  monthly: boolean;
  created: string;
  pending: boolean;
  completion: "succeeded" | "failed" | "timed_out" | "cancelled" | null;
};
const url = "/api/forecasts";
const terminal: Record<string, string> = {
  succeeded: "Job complete",
  failed: "Job failed",
  timed_out: "Timed out",
  cancelled: "Cancelled",
};

function label(status: string | undefined) {
  if (!status) return "Submitted";
  return terminal[status] ?? status.replaceAll("_", " ");
}

async function read(path: string, options?: RequestInit) {
  const response = await fetch(path, { ...options, cache: "no-store" });
  const body = await response.json();
  if (!response.ok) throw Error(body.error ?? "Could not confirm the report.");
  return body;
}

export default function Forecasts() {
  const [reports, setReports] = useState<Report[]>([]);
  const [states, setStates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading your reports…");

  async function refresh() {
    const { reports } = await read(url);
    setReports(reports);
    setMessage(reports.length ? "" : "Your first report will appear here.");
  }

  useEffect(() => {
    refresh().catch((error) => setMessage(error.message));
  }, []);

  async function submit(id: string, stock: number, monthly: boolean) {
    setBusy(true);
    try {
      await read(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, stock, monthly }),
      });
      await refresh();
      setMessage("Request accepted. Come back here to check the result.");
    } catch (error) {
      // Even when the connection drops, the server may already have saved this request.
      await refresh().catch(() => {});
      setMessage(
        error instanceof Error
          ? error.message
          : "Refresh to check your requests.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function check(id: string) {
    setBusy(true);
    try {
      const { status } = await read(url + "?id=" + id);
      setStates((last) => ({ ...last, [id]: status }));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <h1>Stockout reports</h1>
      <p>
        Estimate how often a month’s demand exceeds the stock on hand. Each
        report simulates 100,000 months using sample data.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void submit(
            crypto.randomUUID(),
            Number(data.get("stock")),
            data.get("format") === "monthly",
          );
        }}
      >
        <label>
          Units in stock
          <input
            name="stock"
            type="number"
            min="0"
            max="10000"
            required
            defaultValue={300}
          />
        </label>
        <label>
          CSV format
          <select name="format" defaultValue="summary">
            <option value="summary">One-row summary</option>
            <option value="monthly">All 100,000 months</option>
          </select>
        </label>
        <button disabled={busy}>Run simulation</button>
      </form>
      <h2>Your reports</h2>
      <p>
        You can close this tab and return after the run finishes. Only you can
        download the CSV while you’re a member of the team.
      </p>
      <p role="status">{message}</p>
      <ul>
        {reports.map(({ id, stock, monthly, created, pending, completion }) => {
          const status = completion ?? states[id];
          return (
            <li key={id}>
              <div>
                <strong>
                  {stock} units · {monthly ? "All months" : "Summary"}
                </strong>
                <br />
                <time dateTime={created}>
                  {new Date(created).toLocaleString()}
                </time>
              </div>
              <span>{pending ? "Unconfirmed" : label(status)}</span>
              {pending ? (
                <button
                  disabled={busy}
                  onClick={() => submit(id, stock, monthly)}
                >
                  Resume request
                </button>
              ) : status === "succeeded" ? (
                <a href={url + "?id=" + id + "&download=1"}>Download CSV</a>
              ) : (
                <button disabled={busy} onClick={() => check(id)}>
                  Check status
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
