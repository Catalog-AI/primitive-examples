"use client";
import { useEffect, useState } from "react";
type Item = { id: string; run: string | null; rejected: number };
const api = "/api/exports";
export default function Page() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  async function load() {
    const response = await fetch(api, { cache: "no-store" });
    if (!response.ok) throw Error("Open the demo on http://127.0.0.1:4470.");
    setItems((await response.json()).exports);
  }
  useEffect(() => {
    load()
      .catch((e) => setNotice(e.message))
      .finally(() => setBusy(false));
  }, []);
  async function submit(id: string) {
    setBusy(true);
    try {
      const result = await fetch(api + "?id=" + id, { method: "POST" });
      const data = await result.json();
      setNotice(
        result.ok
          ? "Receipt saved. You can close this tab and return later."
          : data.error || "Check the local worker and retry.",
      );
      await load();
    } catch {
      setNotice("Reopen this page to recover your last request.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <header>
        <strong>Primitive Systems</strong>
        <span>LOCAL DEMO</span>
      </header>
      <p className="tag">NEXT.JS / PRIVATE EXPORTS</p>
      <h1>November report</h1>
      <p>
        Generate 200 synthetic rows with the local worker. Receipts survive a
        server restart. Only this browser session can retrieve its exports.
      </p>
      <button disabled={busy} onClick={() => submit(crypto.randomUUID())}>
        {busy ? "Connecting…" : "Generate CSV"}
      </button>
      <p role="status">{notice}</p>
      <section>
        <h2>Recent requests</h2>
        {!items.length && <p>No requests in this session yet.</p>}
        {items.map((item) => (
          <article key={item.id}>
            <div>
              <b>
                {item.run
                  ? "Receipt saved"
                  : item.rejected
                    ? "Request rejected"
                    : "Confirmation missing"}
              </b>
              <code>{item.id.slice(0, 12)}</code>
            </div>
            {item.run ? (
              <a href={api + "?id=" + item.id + "&file=1"}>
                Verify and download ↓
              </a>
            ) : item.rejected ? (
              <span>Check the local demo input.</span>
            ) : (
              <button disabled={busy} onClick={() => submit(item.id)}>
                Recover request
              </button>
            )}
          </article>
        ))}
      </section>
      <footer>
        Local SQLite fixture · No hosted jobs or charges ·{" "}
        <a href="https://primitivesystems.dev/examples/nextjs-csv">
          Integration guide
        </a>
      </footer>
    </main>
  );
}
