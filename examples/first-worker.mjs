#!/usr/bin/env node
// Node 24.20+. Runs the two local cases in worker-crash.mjs and reports what
// they show. Needs no account or network and writes nothing in your directory.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const usage = `Usage: primitive-first-worker [--json | --help]

Stops a local worker after it saves a CSV, retries it with the same request ID,
then repeats the exercise with a changed ID. Needs Node 24.20+ on the 24.x line.

  --json  Print one JSON observation for CI
  --help  Print this help without running anything

Exit codes: 0 finding reported, 1 exercise failed, 2 bad arguments`;

const script = fileURLToPath(new URL("./worker-crash.mjs", import.meta.url));
const guide = "https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md";
const deadlineMs = 30_000; // Per case.
const exits = [42, 0];
const rows = 100_000;
const sha256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";

function runCase(requestId, flags, records) {
  const child = spawnSync(process.execPath, [script, ...flags], {
    encoding: "utf8",
    env: {},
    killSignal: "SIGKILL",
    maxBuffer: 64 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: deadlineMs,
  });
  const fail = (reason) => {
    throw Error(`The ${requestId} request ID case ${reason}.`);
  };
  if (child.error?.code === "ETIMEDOUT") fail(`exceeded ${deadlineMs / 1000} seconds`);
  if (child.error) fail(`could not complete (${child.error.code})`);
  if (child.status !== 0) fail(`stopped with ${child.signal ?? `exit code ${child.status}`}`);
  // The exercise prints exactly one line, so compare all of it.
  if (child.stdout !== JSON.stringify({ exits, writes: records, rows, sha256 }) + "\n") {
    fail("printed an unexpected result");
  }
  return { requestId, exits, records, rows, sha256 };
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && !["--json", "--help"].includes(args[0]))) {
  console.error(`Unexpected arguments.\n\n${usage}`);
  process.exitCode = 2;
} else if (args[0] === "--help") {
  console.log(usage);
} else {
  try {
    const cases = [runCase("same", [], 1), runCase("changed", ["--duplicate"], 2)];
    if (args[0] === "--json") {
      console.log(JSON.stringify({ schemaVersion: 1, exercise: "first-worker", csvsEqual: true, cases }));
    } else {
      console.log(`Both retries produce identical CSVs. Count the saved records.

  Same request ID on retry       1 record
  Changed request ID on retry    2 records

The worker stopped after saving and before acknowledging, so it was retried.
Reusing the original request ID let the database reject a second write.

Keep a workload local if a worker you already run meets its deadline.
See ${guide}`);
    }
  } catch (error) {
    console.error(`No finding to report. ${error.message}
This exercise needs Node 24.20+ on the 24.x line. You are running ${process.version}.`);
    process.exitCode = 1;
  }
}
