// Local only. A separate thread computes each synthetic report, even when
// the first HTTP reply is lost. Restarting this launcher discards the demo.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { comparePrices } from "./jobs/lib/price-audit.ts";

if (!isMainThread) {
  const { summary } = comparePrices(workerData);
  if (summary.review) throw new Error("Expected the two-row sample");
  parentPort.postMessage({ currency: "USD", compared: summary.compared, changed: summary.changed });
}

export function provider() {
  const tickets = new Map();
  const runs = new Map();
  return createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization !== "Bearer fixture-only") return res.writeHead(401).end();
    if (req.method === "GET") {
      const run = runs.get(req.url);
      return run ? res.end(JSON.stringify(run)) : res.writeHead(404).end();
    }
    const key = req.headers["idempotency-key"];
    if (req.method !== "POST" || req.url !== "/v1/jobs/price-audit/runs" || !key)
      return res.writeHead(400).end();

    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return res.writeHead(413).end();
      }
      const saved = tickets.get(key);
      if (saved) {
        if (saved.body !== body) return res.writeHead(409).end();
        return res.writeHead(202).end(JSON.stringify(saved.receipt));
      }
      if (tickets.size >= 16) return res.writeHead(429).end();

      const receipt = { id: "run_" + randomUUID().replaceAll("-", ""), job: "price-audit", status: "queued" };
      const worker = new Worker(new URL(import.meta.url), { workerData: JSON.parse(body).input });
      const run = { ...receipt };
      tickets.set(key, { body, receipt });
      runs.set("/v1/runs/" + run.id, run);
      worker.once("message", output => Object.assign(run, { status: "succeeded", output }));
      worker.once("error", () => { run.status = "failed"; });
      res.destroy();
    } catch {
      res.writeHead(400).end();
    }
  });
}

if (isMainThread && import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), "nuxt-audit-"));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  const api = provider();
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  api.unref();
  process.env.AUDIT_FIXTURE_DB = join(dir, "app.sqlite");
  process.env.AUDIT_FIXTURE_PORT = String(api.address().port);
  process.env.NITRO_HOST = "127.0.0.1";
  process.env.NITRO_PORT = "0";
  await import("./.output/server/index.mjs");
}
