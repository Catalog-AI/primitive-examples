import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";

export async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

// Only the HTTP service is simulated. Run the actual TypeScript and SDK.
export async function fixture(job) {
  const runs = new Map();
  const state = { posts: 0, reads: 0, writes: 0, mode: "queued" };
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.headers.authorization, "Bearer fixture");
      const { method, url } = request;
      const reply = (body) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(body));
      };
      if (url === "/v1/jobs/inventory-report/runs" && method === "POST") {
        state.posts++;
        let body = "";
        for await (const chunk of request) body += chunk;
        const { input } = JSON.parse(body);
        assert.deepEqual(Object.keys(input).sort(), [
          ...(input.monthly === true ? ["monthly"] : []),
          "seed",
          "stock",
          "trials",
        ]);
        const key = request.headers["idempotency-key"];
        assert.match(key, /^inventory\/[a-f0-9-]{36}$/);
        let run = runs.get(key);
        if (!run) {
          const id = "run_" + (runs.size + 1).toString(16).padStart(32, "0");
          const receipt = { id, job: job.name, status: "queued" };
          run = { receipt, input };
          runs.set(key, run);
          if (runs.size === 1) return request.socket.destroy();
        }
        assert.deepEqual(input, run.input);
        response.statusCode = 202;
        return reply(run.receipt);
      }
      assert.equal(method, "GET");
      state.reads++;
      const first = runs.values().next().value;
      if (url === "/v1/runs/" + first.receipt.id) {
        const record = { ...first.receipt };
        if (state.mode === "queued") return reply(record);
        if (!first.file) {
          first.output = await job.run(job.input.parse(first.input), {
            signal: new AbortController().signal,
            progress: async () => {},
            artifacts: {
              put: async (name, body, contentType) => {
                state.writes++;
                const chunks = [];
                if (typeof body === "string" || body instanceof Uint8Array)
                  chunks.push(Buffer.from(body));
                else
                  for await (const chunk of body)
                    chunks.push(Buffer.from(chunk));
                first.bytes = Buffer.concat(chunks);
                first.file = {
                  id: "file_0",
                  name,
                  contentType,
                  size: first.bytes.length,
                  digest: hash("sha256", first.bytes),
                  expiresAt: new Date(Date.now() + 86400000).toISOString(),
                };
                return { id: first.file.id };
              },
            },
          });
        }
        const file = { ...first.file };
        if (state.replacement) {
          file.size = state.replacement.length;
          file.digest = hash("sha256", state.replacement);
        }
        if (state.mode === "expired")
          file.expiresAt = new Date(0).toISOString();
        if (state.mode === "expiring") {
          state.deadline = Date.now() + 1200;
          file.expiresAt = new Date(state.deadline).toISOString();
        }
        if (state.mode === "wrong-run") record.id = "run_other";
        if (state.mode === "wrong-file") file.id = "file_other";
        if (state.mode === "wrong-size") file.size++;
        if (state.mode === "wrong-digest-field") {
          // Same valid bytes and hash, but a field absent from the API.
          file.sha256 = file.digest;
          delete file.digest;
        }
        if (state.mode === "wrong-digest") file.digest = "0".repeat(64);
        if (state.mode === "too-large")
          file.size = (first.input.monthly ? 3 * 1024 * 1024 : 1024) + 1;
        return reply({
          ...record,
          status: "succeeded",
          // The API hides expired files. The output may outlive the file,
          // then disappear itself when the run's retention window closes.
          artifacts: ["hidden", "unavailable", "retired"].includes(state.mode)
            ? []
            : [file],
          output: ["retired", "unavailable"].includes(state.mode)
            ? null
            : first.output,
          contentExpiresAt:
            state.mode === "retired"
              ? new Date(0).toISOString()
              : state.mode === "unavailable"
                ? undefined
                : new Date(Date.now() + 86400000).toISOString(),
        });
      }
      assert.equal(url, "/v1/artifacts/file_0/download");
      if (state.beforeDownload) await state.beforeDownload();
      if (state.fileMissing) {
        response.statusCode = 404;
        return reply({ error: { code: "NOT_FOUND", message: "No file" } });
      }
      response.end(
        state.mode === "corrupt"
          ? Buffer.alloc(first.bytes.length)
          : (state.replacement ?? first.bytes),
      );
    } catch (error) {
      state.failure = error;
      response.writeHead(500).end();
    }
  });
  const port = await listen(server);
  return { state, runs, server, url: "http://127.0.0.1:" + port };
}
