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
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("Loading your reports…");

  async function refresh(signal?: AbortSignal) {
    const { reports } = await read(url, { signal });
    if (signal?.aborted) return;
    setReports(reports);
    setMessage(reports.length ? "" : "Your first report will appear here.");
  }

  async function reload(signal?: AbortSignal) {
    setBusy(true);
    try {
      await refresh(signal);
    } catch {
      if (signal?.aborted) return;
      setReports([]);
      setChecks({});
      setMessage(
        "Could not load saved requests. Check your sign-in and refresh the list.",
      );
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, []);

  async function submit(id: string, stock: number, monthly: boolean) {
    setBusy(true);
    const reference = "Request " + id.slice(0, 8);
    setMessage(reference + " · Sending…");
    let note: string;
    try {
      const receipt = await read(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, stock, monthly }),
      });
      if (receipt.id !== id || receipt.status !== "accepted")
        throw Error("No matching receipt. Check your saved requests.");
      note = "Accepted. Check this report when you return.";
    } catch (error) {
      // A failed response cannot tell us whether the first attempt ran.
      note =
        error instanceof Error && error.name === "Error"
          ? error.message
          : "No response. Check your saved requests.";
    }
    try {
      await refresh();
    } catch {
      setReports([]);
      setChecks({});
      note += " Refresh the list before starting another simulation.";
    } finally {
      setMessage(reference + " · " + note);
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
      <div className={styles.listHeader}>
        <h2>Your reports</h2>
        <button type="button" disabled={busy} onClick={() => void reload()}>
          Refresh list
        </button>
      </div>
      <p>
        You can close this tab and return after the run finishes. Only you can
        download the CSV while you’re a member of the team. Save a copy before
        it expires.
      </p>
      <p>
        <strong>Run simulation</strong> starts a new request that may use
        credit, even with the same settings. <strong>Refresh list</strong>{" "}
        checks saved requests without starting work.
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
                <code title={id}>Request {id.slice(0, 8)}</code> ·{" "}
                <time dateTime={created}>
                  {new Date(created).toLocaleString()}
                </time>
              </div>
              <span>{pending ? "Unconfirmed" : label(status)}</span>
              {pending ? (
                <div className={styles.recovery}>
                  <p id={"resume-" + id}>
                    If the service accepted this request, resuming retrieves its
                    run. Otherwise it can start a run and use credit. If you saw
                    a limit warning, check with the operator first.
                  </p>
                  <button
                    disabled={busy}
                    aria-label={"Resume request " + id.slice(0, 8)}
                    aria-describedby={"resume-" + id}
                    onClick={() => submit(id, stock, monthly)}
                  >
                    Resume request
                  </button>
                </div>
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
