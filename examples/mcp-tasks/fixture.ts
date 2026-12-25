import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { Worker } from "node:worker_threads";
import { Jobs } from "@primitivesystemsdev/sdk";
import { input } from "./risk.ts";

// Single local run. Hold the worker until the client has observed the task.
export async function fixture(fault?: "failed" | "wrong-id") {
  const apiKey = randomUUID();
  const id = "run_" + randomUUID().replaceAll("-", "");
  const run = { id, job: "stock-risk", status: "queued", output: undefined as unknown };
  let worker: Worker | undefined;
  let key: string | undefined;
  let stock: number | undefined;
  let posts = 0;
  const observed = Promise.withResolvers<void>();
  let held = true;
  function start() {
    if (held || !key || worker) return;
    run.status = "running";
    worker = new Worker(new URL("./worker.ts", import.meta.url), { workerData: { stock } });
    worker.once("message", (output) => {
      run.output = output;
    });
    worker.once("error", () => {
      run.status = "failed";
    });
    worker.once("exit", (code) => {
      run.status = code === 0 && run.output && fault !== "failed" ? "succeeded" : "failed";
    });
  }
  const provider = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== "Bearer " + apiKey) return send(401, {});
    if (req.method === "GET" && req.url === "/v1/runs/" + id && key) {
      observed.resolve();
      return send(200, fault === "wrong-id" ? { ...run, id: "run_" + "0".repeat(32) } : run);
    }
    if (req.method !== "POST" || req.url !== "/v1/jobs/stock-risk/runs") return send(404, {});
    posts++;
    const requestKey = req.headers["idempotency-key"];
    if (posts !== 1 || typeof requestKey !== "string" || !requestKey) return send(409, {});
    try {
      let body = "";
      for await (const part of req) body += part;
      stock = input.parse(JSON.parse(body).input).stock;
      key = requestKey;
      send(202, run);
    } catch {
      return send(400, {});
    }
    start();
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("Expected loopback");
  const jobs = new Jobs({
    apiKey,
    baseUrl: "http://127.0.0.1:" + address.port,
    retries: 0,
    timeoutMs: 3000,
  });
  return {
    jobs,
    id,
    fixtureKey: apiKey, // Random loopback-only value for the stdio child.
    firstRead: observed.promise,
    get posts() {
      return posts;
    },
    get key() {
      return key;
    },
    release() {
      held = false;
      start();
    },
    async close() {
      await worker?.terminate();
      const closed = once(provider, "close");
      provider.close();
      provider.closeAllConnections();
      await closed;
    },
  };
}
