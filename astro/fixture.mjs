import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Jobs } from "@primitivesystemsdev/sdk";
import job from "./jobs/link-review.ts";

// Only the loopback exercise uses this substitute for a remote jobs service.
// Hold completion for navigation, then execute the same bounded job as the worker.
export async function fixture({ delay = 3000, drop = true, limited = false } = {}) {
  const token = randomUUID();
  const version = "ver_" + "b".repeat(32);
  const requests = [], runs = new Map();
  const server = createServer(async (req, res) => {
    function send(status, data) {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    }
    if (req.headers.authorization !== "Bearer " + token) return send(401, {});
    if (req.method === "POST" && req.url === "/v1/jobs/link-review/runs") {
      const key = req.headers["idempotency-key"];
      if (!key) return send(400, {});
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 262144) return send(413, {});
      }
      requests.push({ key, body });
      if (limited || runs.size >= 100 && !runs.has(key)) return send(429, {});
      const prior = runs.get(key);
      if (prior) return prior.body === body ? send(202, prior.run) : send(409, {});
      let data;
      try { data = job.input.parse(JSON.parse(body).input); }
      catch { return send(400, {}); }
      const run = {
        id: "run_" + randomUUID().replaceAll("-", ""), job: job.name, versionId: version,
        status: "running", createdAt: new Date().toISOString(),
      };
      runs.set(key, { run, body });
      setTimeout(async () => {
        run.output = await job.run(data, { signal: new AbortController().signal });
        run.status = "succeeded";
      }, delay).unref();
      if (drop) return res.destroy();
      return send(202, run);
    }
    const item = [...runs.values()].find(r => req.url === "/v1/runs/" + r.run.id);
    if (req.method === "GET" && item) return send(200, item.run);
    send(404, {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const client = new Jobs({ baseUrl, apiKey: token, retries: 0 });
  const jobs = { client, version, target: "local/" + randomUUID(), label: "Local simulation" };
  return { jobs, requests, runs, server, token };
}
