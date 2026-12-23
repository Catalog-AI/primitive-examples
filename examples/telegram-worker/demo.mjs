import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { report } from "./report.mjs";

// Invoke the same request path as /staff 3, with two synthetic IDs.
const phase = process.argv[2];
if (phase === "request") {
  assert.equal((await report(7, 101, 3)).status, "pending");
  console.log("Queued /staff 3.");
} else if (phase === "collect") {
  const job = await report(7, 101, 3);
  assert.equal(job.status, "ready");
  assert.equal(hash("sha256", job.csv), "f0c06436afd87dc1827a8cf902e3def4a7265d5a8681e5cf5db1956d0b20adec");
  console.log(job.caption);
  console.log(job.csv.trimEnd());
} else {
  const client = step => execFileSync(process.execPath, [import.meta.filename, step],
    { env: {}, stdio: ["ignore", "inherit", "inherit"] });
  client("request");
  console.log("Requester exited. Starting the worker.");
  const worker = spawn(process.execPath, ["first-job/worker.mjs", "serve"],
    { env: {}, stdio: ["ignore", "pipe", "inherit"] });
  const timer = setTimeout(() => worker.kill("SIGTERM"), 35_000);
  let log = "";
  worker.stdout.setEncoding("utf8").on("data", chunk => {
    log += chunk;
    if (!worker.killed && log.includes("Completed 1.\n")) worker.kill("SIGTERM");
  });
  const [code] = await once(worker, "close").finally(() => clearTimeout(timer));
  assert.equal(code, 0);
  assert.match(log, /Stopped after 1 completed\./);
  console.log("Worker stopped. Repeating /staff 3 in a new process.");
  client("collect");
}
