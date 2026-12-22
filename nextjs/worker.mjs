// A disposable HTTP fixture on loopback. It implements three SDK operations.
// The fixture computes the actual TypeScript job and can lose one HTTP response.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { hash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { once } from "node:events";
import job from "./jobs/report.ts";

const dir = resolve(process.env.DEMO_DIR || ".receipts");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(dir, "worker.sqlite"));
db.exec(
  "CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, run TEXT UNIQUE, file TEXT UNIQUE, bytes BLOB NOT NULL, digest TEXT NOT NULL)",
);
const receipt = db.prepare("SELECT run FROM receipts WHERE key=?");
const auth = randomBytes(32).toString("hex");
const port = Number(process.env.DEMO_WORKER_PORT || 4471);
const uid = (what) => what + "_" + randomBytes(16).toString("hex");
const trial = async (file) => {
  const input = job.input.parse({ accountId: "demo", month: "2026-11" });
  let csv = "";
  const output = await job.run(input, {
    attempt: 1,
    signal: new AbortController().signal,
    log() {},
    async progress() {},
    artifacts: {
      async put(name, chunks, type) {
        if (name !== "report.csv" || type !== "text/csv")
          throw Error("Unexpected report format");
        for await (const chunk of chunks) csv += chunk;
        return { id: file };
      },
    },
  });
  if (output?.artifactId !== file) throw Error("Unexpected report file");
  return Buffer.from(csv);
};
const http = createServer(async (req, res) => {
  const reply = (code, data) =>
    res
      .writeHead(code, {
        "content-type": "application/json",
        "cache-control": "no-store",
      })
      .end(JSON.stringify(data));
  if (req.headers.authorization !== "Bearer " + auth)
    return reply(401, { error: "Unauthorized" });
  try {
    if (req.method === "POST" && req.url === "/v1/jobs/report/runs") {
      const key = req.headers["idempotency-key"];
      if (!/^report:[a-f0-9]{64}$/.test(key))
        return reply(422, { error: "Invalid key" });
      let body = "";
      for await (const b of req) {
        body += b;
        if (body.length > 1024) return reply(413, {});
      }
      const input = JSON.parse(body).input;
      if (
        JSON.stringify(input) !==
        JSON.stringify({ accountId: "demo", month: "2026-11" })
      )
        return reply(422, { error: "Synthetic report only" });
      // A retry after a lost reply must work even if the job has changed.
      const saved = receipt.get(key);
      if (saved) return reply(202, { id: saved.run, status: "queued" });
      const fileId = uid("art");
      const csv = await trial(fileId);
      const { changes } = db
        .prepare("INSERT OR IGNORE INTO receipts VALUES(?,?,?,?,?)")
        .run(key, uid("run"), fileId, csv, hash("sha256", csv));
      const item = receipt.get(key);
      if (changes && process.env.DEMO_DROP_FIRST === "1") {
        req.socket.destroy();
        return;
      }
      return reply(202, { id: item.run, status: "queued" });
    }
    const run = req.url.match(/^\/v1\/runs\/(run_[0-9a-f]{32})$/)?.[1];
    const file = req.url.match(
      /^\/v1\/artifacts\/(art_[0-9a-f]{32})\/download$/,
    )?.[1];
    if (req.method === "GET" && run) {
      const row = db.prepare("SELECT * FROM receipts WHERE run=?").get(run);
      if (row)
        return reply(200, {
          id: row.run,
          job: "report",
          status: "succeeded",
          output: { artifactId: row.file },
          artifacts: [
            {
              id: row.file,
              name: "report.csv",
              size: row.bytes.length,
              digest: row.digest,
              contentType: "text/csv",
            },
          ],
        });
    }
    if (req.method === "GET" && file) {
      const row = db
        .prepare("SELECT bytes FROM receipts WHERE file=?")
        .get(file);
      if (row)
        return res
          .writeHead(200, {
            "content-type": "text/csv",
            "cache-control": "no-store",
          })
          .end(row.bytes);
    }
    return reply(404, { error: "Unknown fixture request" });
  } catch {
    return reply(400, { error: "Invalid fixture request" });
  }
});
http.listen(port, "127.0.0.1");
await once(http, "listening");
// A second launch on a busy port must not invalidate the running demo's key.
writeFileSync(resolve(dir, "loopback-key"), auth, { mode: 0o600 });
console.log("Local report fixture listening on 127.0.0.1:" + port);
