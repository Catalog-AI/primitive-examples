import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Jobs } from "@primitivesystemsdev/sdk";
import { QueueClient } from "@vercel/queue";
import { buildCsv } from "../first-export/worker.mjs";
import { resultCallback, scheduleCheck } from "./consumer.mjs";

// Deliver each request explicitly, even in a development shell.
process.env.NODE_ENV = "test";
const ticket = "approval-17";
const project = { workspaceId: "ws_" + "a".repeat(32), projectId: "prj_" + "b".repeat(32) };
const versionId = "ver_" + "c".repeat(32);
const runId = "run_" + "d".repeat(32);
const file = {
  id: "art_" + "f".repeat(32), name: "export.csv", contentType: "text/csv",
  size: 2_377_880, digest: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
};

// Local stand-in for the application's shared database. A new approval gets a new ticket.
function appStore(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE reports (
    ticket TEXT PRIMARY KEY, owner TEXT, approvedOwner TEXT, runId TEXT,
    versionId TEXT, month TEXT, summary TEXT
  )`);
  db.prepare("INSERT INTO reports VALUES (?, 'alice', 'alice', ?, ?, '2026-11', NULL)")
    .run(ticket, runId, versionId);

  return {
    open(id) {
      const row = db.prepare(`SELECT ticket, owner, runId, versionId, month FROM reports
        WHERE ticket = ? AND owner = approvedOwner AND summary IS NULL`).get(id);
      return row && { ...project, ...row };
    },
    finishIfCurrent(row, result) {
      return db.prepare(`UPDATE reports SET summary = ?
        WHERE ticket = ? AND owner = ? AND owner = approvedOwner AND runId = ?
          AND versionId = ? AND month = ? AND summary IS NULL`)
        .run(JSON.stringify(result), row.ticket, row.owner, row.runId, row.versionId, row.month).changes;
    },
    transfer() { db.exec("UPDATE reports SET owner = 'bob'"); },
    saved() { return JSON.parse(db.prepare("SELECT summary FROM reports").get().summary); },
  };
}

async function fixture(t) {
  const store = appStore(t);
  const queue = () => new QueueClient({
    telemetry: { isEnabled: false }, region: "iad1", token: "fixture", deploymentId: "dpl_fixture",
    resolveBaseUrl: () => new URL("https://queue.invalid"),
  });
  const jobs = new Jobs({ apiKey: "fixture", baseUrl: "https://jobs.invalid", retries: 0 });
  const run = {
    id: runId, job: "csv-export", versionId, status: "succeeded", finishedAt: "2026-12-01T00:00:00Z",
    output: { artifactId: file.id }, artifacts: [{ ...file, id: "art_" + "e".repeat(32) }, file],
  };

  const controls = { run, store, loseAck: false, onDownload: () => buildCsv("2026-11") };
  const queueUrl = "https://queue.invalid/api/v3/topic/csv-results";
  const calls = [];
  let message, delivery = 0;
  t.mock.method(globalThis, "fetch", async (url, { method, headers, body }) => {
    if (url === queueUrl && method === "POST") {
      assert.equal(headers.get("vqs-idempotency-key"), ticket);
      assert.equal(headers.get("vqs-retention-seconds"), "3600");
      message = body;
      return Response.json({ messageId: "msg1" });
    }
    if (url === queueUrl + "/consumer/exports/lease/receipt-" + delivery) {
      calls.push(method === "PATCH" ? JSON.parse(body).visibilityTimeoutSeconds : method);
      return new Response(null, { status: controls.loseAck && method === "DELETE" ? 503 : 204 });
    }
    calls.push(method + " " + url);
    assert.equal(method, "GET");
    if (url === "https://jobs.invalid/v1/me")
      return Response.json({ ...project, environment: "development", scopes: ["read"] });
    if (url === "https://jobs.invalid/v1/runs/" + runId) return Response.json(run);
    if (url === "https://jobs.invalid/v1/artifacts/" + file.id + "/download") {
      return new Response(controls.onDownload());
    }
    throw Error("Unexpected request");
  });

  assert.throws(() => scheduleCheck(queue(), run), /app ticket/);
  await scheduleCheck(queue(), ticket);
  assert.deepEqual(JSON.parse(Buffer.from(message)), { ticket });
  controls.deliver = async () => {
    delivery++;
    const post = resultCallback({ queue: queue(), jobs, store });
    const response = await post(new Request("https://app.invalid/api/queues/results", {
      method: "POST", body: message,
      headers: {
        "content-type": "application/json", "ce-type": "com.vercel.queue.v2beta",
        "ce-vqsqueuename": "csv-results", "ce-vqsconsumergroup": "exports",
        "ce-vqsmessageid": "msg1", "ce-vqsreceipthandle": "receipt-" + delivery,
        "ce-vqsdeliverycount": String(delivery),
      },
    }));
    assert.equal(response.status, 200);
    return calls.splice(0);
  };
  return controls;
}

const lookup = ["GET https://jobs.invalid/v1/me", "GET https://jobs.invalid/v1/runs/" + runId];
const download = "GET https://jobs.invalid/v1/artifacts/" + file.id + "/download";

test("defer a pending run, then recover after saving the summary but losing the ack", async (t) => {
  const f = await fixture(t);
  const done = { ...f.run };
  Object.assign(f.run, { status: "retry_wait", output: null, artifacts: [], finishedAt: null });
  assert.deepEqual(await f.deliver(), [...lookup, 30]);
  assert.equal(f.store.saved(), null);

  Object.assign(f.run, done);
  const competing = f.store.open(ticket);
  f.loseAck = true;
  assert.deepEqual(await f.deliver(), [...lookup, download, "DELETE", 300]);
  const summary = { status: "succeeded", rows: 100_000, bytes: file.size, sha256: file.digest };
  assert.deepEqual(f.store.saved(), summary);
  assert.equal(f.store.finishIfCurrent(competing, summary), 0);
  f.loseAck = false;
  assert.deepEqual(await f.deliver(), ["DELETE"]);
  assert.deepEqual(f.store.saved(), summary);
});

test("reject another version and recheck ownership when committing", async (t) => {
  const f = await fixture(t);
  f.run.versionId = "ver_" + "0".repeat(32);
  assert.deepEqual(await f.deliver(), [...lookup, 300]);
  assert.equal(f.store.saved(), null);

  f.run.versionId = versionId;
  f.onDownload = () => "truncated";
  assert.deepEqual(await f.deliver(), [...lookup, download, 300]);
  assert.equal(f.store.saved(), null);

  f.onDownload = () => {
    f.store.transfer();
    return buildCsv("2026-11");
  };
  assert.deepEqual(await f.deliver(), [...lookup, download, "DELETE"]);
  assert.equal(f.store.saved(), null);
  assert.deepEqual(await f.deliver(), ["DELETE"]);
});
