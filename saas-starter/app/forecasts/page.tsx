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
type Check = {
  status: string;
  csv?: "listed" | "expired" | "unavailable";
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
  const [checks, setChecks] = useState<Record<string, Check>>({});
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

  async function reportRequest(id: string, download = false) {
    const response = await fetch(
      url + "?id=" + id + (download ? "&download=1" : ""),
      { cache: "no-store", redirect: "error" },
    );
    if (response.status === 401) {
      setReports([]);
      setChecks({});
      setMessage("Sign in again to see your reports.");
      return;
    }
    if (response.status === 404) {
      setReports((last) => last.filter((report) => report.id !== id));
      setMessage("Report not found. Check your team access.");
      return;
    }
    return response;
  }

  async function check(id: string) {
    setBusy(true);
    try {
      const response = await reportRequest(id);
      if (!response) return;
      if (!response.ok)
        throw Error("Could not confirm the report. Check again later.");
      const { status, csv } = await response.json();
      setChecks((last) => ({ ...last, [id]: { status, csv } }));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check again later.");
    } finally {
      setBusy(false);
    }
  }

  async function download(id: string) {
    setBusy(true);
    setMessage("");
    try {
      // The file can expire between Check CSV and the download.
      const response = await reportRequest(id, true);
      if (!response) return;
      if (
        !response.ok ||
        response.headers.get("content-type")?.split(";")[0] !== "text/csv"
      ) {
        setChecks((last) => ({
          ...last,
          [id]: {
            status: "succeeded",
            csv: response.status === 410 ? "expired" : "unavailable",
          },
        }));
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "inventory.csv";
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
    } catch {
      setMessage("Download interrupted. Try the same report again.");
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
        download the CSV while you’re a member of the team. Save a copy before
        it expires. A new simulation may use more credit.
      </p>
      <p role="status">{message}</p>
      <ul>
        {reports.map(({ id, stock, monthly, created, pending, completion }) => {
          const status = completion ?? checks[id]?.status;
          const csv = status === "succeeded" ? checks[id]?.csv : undefined;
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
              ) : csv === "expired" ? (
                <p>CSV expired. Check your saved files.</p>
              ) : csv === "listed" ? (
                <button disabled={busy} onClick={() => download(id)}>
                  Download CSV
                </button>
              ) : (
                <>
                  {csv === "unavailable" && (
                    <p>CSV unavailable. Check again or contact support.</p>
                  )}
                  <button disabled={busy} onClick={() => check(id)}>
                    {status === "succeeded" ? "Check CSV" : "Check status"}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
