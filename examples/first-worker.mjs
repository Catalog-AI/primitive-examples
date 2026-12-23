#!/usr/bin/env node
// Node 24.20+. Runs the two local cases in worker-crash.mjs and reports what
// they show. Only --init writes files in your directory. Only --run-free-sample
// loads the hosted client and uses the network.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const usage = `Usage: primitive-first-worker [--json | --check-input | --init [--from ./file.ts#exportName [--name LABEL]] | --run-free-sample | --help]

Stops a local worker after it saves a CSV, retries it with the same request ID,
then repeats the exercise with a changed ID. Needs Node 24.20+ on the 24.x line.

  --json  Print one JSON observation for CI
  --check-input
          Read one synthetic JSON value from stdin offline (262144 bytes max).
          Print only byte counts or a diagnostic. Never save or submit the sample.
  --init  Create a new first-export directory with the SQLite worker and tests
  --init --from ./src/report.ts#buildReport
          Create first-job for your trusted .ts, .mts or .mjs function.
          Only work-next imports it. Review the code before running it.
          Request a job from Node with first-job/client.mjs.
          On macOS or Linux, keep picking up requests in the foreground
          with node first-job/worker.mjs serve after reviewing your code.
          Append --name v2 to create a separate first-job-v2 directory.
          Use 1-32 lowercase letters, digits or hyphens. Start with a letter or digit.
  --help  Print this help without running anything

  --run-free-sample
          Start a real job on primitivesystems.dev with 200 synthetic rows.
          Get explicit approval before using the shared, limited capacity.
          The client requests cleanup when it has a trial token.
          Every other option stays offline.

Exit codes: 0 success, 1 exercise, sample or input check failed, 2 bad arguments`;

const script = fileURLToPath(new URL("./worker-crash.mjs", import.meta.url));
const guide = "https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md";
const deadlineMs = 30_000; // Per case.
const exits = [42, 0];
const rows = 100_000;
const sha256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";

function runCase(requestId, flags, records) {
  const child = spawnSync(process.execPath, [script, ...flags], {
    encoding: "utf8",
    // Sandboxed runners may allow writes only in their chosen temporary directory.
    // Pass that path alone so the exercise never inherits the caller's other settings.
    env: { [process.platform === "win32" ? "TEMP" : "TMPDIR"]: tmpdir() },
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

// Create one directory directly under the app. An occupied name, including
// a symlink, must fail before we open anything in it.
// Write the adapter without loading app code, opening a database or reading a sample.
async function installFunction(spec, directory) {
  const { describeJob, moduleHint } = await import("./function-worker.mjs");
  const config = describeJob(process.cwd(), spec);
  const files = [
    ["job.json", JSON.stringify(config, null, 2) + "\n"],
    ["worker.mjs", readFileSync(new URL("./function-worker.mjs", import.meta.url))],
    ["_serve.mjs", readFileSync(new URL("./own-function/serve.mjs", import.meta.url))],
    ["client.mjs", readFileSync(new URL("./function-client.mjs", import.meta.url))],
    ["client.d.mts", readFileSync(new URL("./function-client.d.mts", import.meta.url))],
    ["check-job-input.mjs", readFileSync(new URL("./check-job-input.mjs", import.meta.url))],
    ["README.md", readFileSync(new URL("./first-job.md", import.meta.url), "utf8").replaceAll("first-job/", directory + "/")],
    ["LICENSE", readFileSync(new URL("../LICENSE", import.meta.url))],
    [".gitignore", "*.sqlite*\n*.jsonl\n.env*\nnode_modules/\n"],
  ];
  mkdirSync(directory, { mode: 0o700 });
  for (const [name, data] of files) {
    writeFileSync(directory + "/" + name, data, { flag: "wx", mode: 0o600 });
  }
  console.log(`Created ${directory}. Review job.json and your code before running work-next.${moduleHint(spec)}
Use a private directory and a small, synthetic input. From this directory, run

  node ${directory}/worker.mjs request demo-1 < sample.json
  node ${directory}/worker.mjs work-next
  node ${directory}/worker.mjs status demo-1
  node ${directory}/worker.mjs result demo-1

To queue a request and read its result from Node, see ${directory}/README.md.
To keep working on macOS or Linux, run node ${directory}/worker.mjs serve
from this directory. The default time limit is 30 seconds per call.`);
}

async function installStarter(spec, directory) {
  // npm exec can move from a subdirectory to the containing workspace root.
  // Use INIT_CWD only to detect that change, never as a destination.
  const { npm_lifecycle_event, INIT_CWD } = process.env;
  if (npm_lifecycle_event === "npx" && INIT_CWD && INIT_CWD !== process.cwd()) {
    console.error("npm changed directories. Retry from the intended directory with npm exec --workspaces=false.");
    process.exitCode = 1;
    return;
  }
  if (spec !== undefined) return installFunction(spec, directory);
  const files = [
    "worker.mjs", "worker.test.mjs", "README.md",
    "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json",
  ].map((name) =>
    [name, readFileSync(new URL("./first-export/" + name, import.meta.url))],
  );
  const starter = { private: true, type: "module", scripts: { test: "node --test worker.test.mjs" } };
  files.push(["package.json", JSON.stringify(starter, null, 2) + "\n"]);
  files.push(["LICENSE", readFileSync(new URL("../LICENSE", import.meta.url))]);
  files.push([".gitignore", "first-export.sqlite*\n*.csv\nnode_modules/\n.env*\n.primitivectl/\n"]);
  mkdirSync("first-export", { mode: 0o700 });
  mkdirSync("first-export/jobs", { mode: 0o700 });
  for (const [name, data] of files) {
    writeFileSync("first-export/" + name, data, { flag: "wx", mode: 0o600 });
  }
  console.log(`Created first-export. From this directory, run

  cd first-export
  node --test worker.test.mjs
  node worker.mjs request november 2026-11
  node worker.mjs work-next
  node worker.mjs status november`);
}

const args = process.argv.slice(2);
const named = args.length === 5 && args[3] === "--name" && /^[a-z0-9][a-z0-9-]{0,31}$/.test(args[4]);
const custom = args[0] === "--init" && args[1] === "--from" && (args.length === 3 || named);
if ((!custom && args.length > 1) || (args.length === 1 && !["--json", "--check-input", "--init", "--run-free-sample", "--help"].includes(args[0]))) {
  console.error(`Unexpected arguments.\n\n${usage}`);
  process.exitCode = 2;
} else if (args[0] === "--check-input") {
  try {
    const { checkStdinSample } = await import("./check-job-input.mjs");
    const result = await checkStdinSample();
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } catch {
    console.log(JSON.stringify({ ok: false, error: { code: "read", message: "Could not check stdin." } }));
    process.exitCode = 1;
  }
} else if (args[0] === "--init") {
  const directory = named ? `first-job-${args[4]}` : "first-job";
  try {
    await installStarter(args[2], directory);
  } catch (error) {
    if (error.code === "EEXIST") {
      console.error(custom
        ? `${directory} already exists. Choose an unused --name for a separate queue.`
        : "The destination already exists. Choose another working directory.");
    } else {
      console.error(custom
        ? `Could not create ${directory}. Check the relative path, file and export name, then inspect any partial files.`
        : "Could not create the starter. Check the package and directory for missing or partial files.");
    }
    process.exitCode = 1;
  }
} else if (args[0] === "--help") {
  console.log(usage);
} else if (args[0] === "--run-free-sample") {
  let hosted;
  try {
    // Import here so that no other path can load the network client.
    hosted = await import("./hosted-export.mjs");
    console.log(JSON.stringify(await hosted.runFreeSample(), null, 2));
  } catch (error) {
    console.error(hosted
      ? hosted.failureMessage(error, { workerCli: true })
      : "Could not load the hosted sample. No request was sent.");
    process.exitCode = 1;
  }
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
To keep a runnable SQLite worker, run this command again with --init.
See ${guide}`);
    }
  } catch (error) {
    console.error(`No finding to report. ${error.message}
This exercise needs a writable temporary directory and Node 24.20+ on the 24.x line. You are running ${process.version}.`);
    process.exitCode = 1;
  }
}
