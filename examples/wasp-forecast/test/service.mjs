import { createServer } from "node:http";
import { once } from "node:events";
import job from "../dist/jobs/demand-forecast.js";

// A loopback service that accepts work, then drops the first response.
// Replaying the identical key recovers a receipt. No hosted API is used.
export async function service() {
  const scope = { workspaceId: "ws_test", projectId: "prj_test", environment: "development" };
  const values = { version: "ver_test", posts: [], runs: new Map(), gets: 0 };
  const server = createServer(async (req, res) => {
    const send = (data) => res.end(JSON.stringify(data));
    if (req.url === "/v1/me") return send(scope);
    if (req.url === "/v1/jobs") {
      return send({ items: [{ name: job.name, activeVersionId: values.version }] });
    }
    if (req.url === "/v1/jobs/demand-forecast/runs" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const key = req.headers["idempotency-key"];
      values.posts.push({ key, body });
      if (!values.runs.has(key)) {
        const input = job.input.parse(JSON.parse(body).input);
        values.runs.set(key, {
          id: "run_" + values.runs.size,
          job: job.name,
          versionId: values.version,
          status: "succeeded",
          output: await job.run(input),
        });
        return res.destroy();
      }
      return send(values.runs.get(key));
    }
    if (req.method === "GET" && req.url.startsWith("/v1/runs/")) {
      values.gets++;
      await values.beforeRead?.();
      return send([...values.runs.values()].find((_, i) => req.url === "/v1/runs/run_" + i));
    }
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    values,
    config: {
      FORECAST_HOSTED: "enabled",
      FORECAST_VERSION_ID: values.version,
      FORECAST_PROJECT_ID: scope.projectId,
      FORECAST_WORKSPACE_ID: scope.workspaceId,
      FORECAST_ENVIRONMENT: scope.environment,
      JOBS_API_KEY: "synthetic",
      JOBS_API_URL: "http://127.0.0.1:" + server.address().port,
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
