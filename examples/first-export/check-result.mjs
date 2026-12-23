// Node 24.20+. Reads one saved run of jobs/csv-export.ts and checks its file
// against the same CSV built locally. It never starts, changes or cancels a run.
import { createHash } from "node:crypto";
import { buildExport } from "./worker.mjs";

const baseUrl = "https://primitivesystems.dev";
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
// Check a pending run again later with the same ID.
const pendingStatuses = ["queued", "starting", "running", "retry_wait", "cancel_requested"];

const usage = `Usage:
  node check-result.mjs --read-saved-run YYYY-MM  Check the file from one saved run
  node check-result.mjs --help                    Print this help

First run the csv-export job yourself for the same month and save its run ID.
Install @primitivesystemsdev/sdk 0.2.0 and configure the following variables.
  JOBS_API_KEY           Key for the development project with only the read scope
  EXPECTED_WORKSPACE_ID  ws_...
  EXPECTED_PROJECT_ID    prj_...
  EXPECTED_VERSION_ID    ver_... of the version you reviewed
  SAVED_RUN_ID           run_... returned when you started the job

Only --read-saved-run uses the network. It reads from ${baseUrl}
and prints the row count, byte count and SHA-256 as JSON, never the CSV.

Exit codes: 0 success, 1 failed, 2 bad arguments, 3 run not finished
`;

export function validArgs(args) {
  return args.length === 2 && args[0] === "--read-saved-run" && monthPattern.test(args[1]);
}

export function readConfig(env) {
  const patterns = {
    JOBS_API_KEY: /^\S+$/,
    EXPECTED_WORKSPACE_ID: /^ws_[a-f0-9]{32}$/,
    EXPECTED_PROJECT_ID: /^prj_[a-f0-9]{32}$/,
    EXPECTED_VERSION_ID: /^ver_[a-f0-9]{32}$/,
    SAVED_RUN_ID: /^run_[a-f0-9]{32}$/,
  };
  for (const [name, pattern] of Object.entries(patterns)) {
    // Name the variable, never its value.
    if (!pattern.test(env[name] ?? "")) throw Error(`${name} is missing or has the wrong format.`);
  }
  return {
    apiKey: env.JOBS_API_KEY,
    workspaceId: env.EXPECTED_WORKSPACE_ID,
    projectId: env.EXPECTED_PROJECT_ID,
    versionId: env.EXPECTED_VERSION_ID,
    runId: env.SAVED_RUN_ID,
  };
}

// Upstream errors can contain response bodies, so each one is replaced by a
// fixed message instead of being passed on.
function failWith(message) {
  return () => {
    throw Error(message);
  };
}

// Each invocation reads the project, the run and at most one selected file.
export async function checkResult(jobs, expected, month) {
  const me = await jobs.me().catch(failWith("Could not read the key's project."));
  if (
    me?.workspaceId !== expected.workspaceId ||
    me.projectId !== expected.projectId ||
    me.environment !== "development"
  ) {
    throw Error("The key is not for the expected development project.");
  }
  if (!Array.isArray(me.scopes) || me.scopes.length !== 1 || me.scopes[0] !== "read") {
    throw Error("Use a key with only the read scope.");
  }

  const run = await jobs.runs.get(expected.runId).catch(failWith("Could not read the saved run."));
  if (run?.id !== expected.runId || run.versionId !== expected.versionId || run.job !== "csv-export") {
    throw Error("The saved run is not from the reviewed csv-export version.");
  }
  if (pendingStatuses.includes(run.status)) return { status: run.status };
  if (run.status !== "succeeded" || !run.finishedAt) throw Error("The saved run did not succeed.");

  // Each attempt can leave a file. Only the one named in the output counts.
  const artifactId = run.output?.artifactId;
  if (typeof artifactId !== "string" || !artifactId || !Array.isArray(run.artifacts)) {
    throw Error("The saved run did not select a file.");
  }
  const selected = run.artifacts.filter((artifact) => artifact?.id === artifactId);
  if (selected.length !== 1) throw Error("The saved run did not select exactly one file.");

  const [file] = selected;
  const { csv: text, rows } = buildExport(month);
  const csv = Buffer.from(text);
  const sha256 = createHash("sha256").update(csv).digest("hex");
  if (
    file.name !== "export.csv" ||
    file.contentType !== "text/csv" ||
    file.digest !== sha256 ||
    file.size !== csv.length
  ) {
    throw Error("The selected file does not match the local export for this month.");
  }

  const bytes = await jobs.artifacts
    .downloadVerified(file)
    .catch(failWith("Could not download and verify the selected file."));
  if (!(bytes instanceof Uint8Array) || !csv.equals(bytes)) {
    throw Error("The downloaded bytes differ from the local export.");
  }
  return { status: "succeeded", rows, bytes: csv.length, sha256 };
}

async function connect(apiKey) {
  try {
    // Loaded here so help and the tests work without the package.
    const { Jobs } = await import("@primitivesystemsdev/sdk");
    return new Jobs({ apiKey, baseUrl, retries: 0, timeoutMs: 10_000 });
  } catch {
    throw Error("Could not load the client. Install @primitivesystemsdev/sdk 0.2.0.");
  }
}

// Importing this file, as the test does, runs nothing.
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && args[0] === "--help")) {
    process.stdout.write(usage);
  } else if (!validArgs(args)) {
    console.error(`Unexpected arguments.\n\n${usage}`);
    process.exitCode = 2;
  } else {
    try {
      const { apiKey, ...expected } = readConfig(process.env);
      const result = await checkResult(await connect(apiKey), expected, args[1]);
      if (result.status === "succeeded") {
        console.log(JSON.stringify(result));
      } else {
        console.error(`The saved run is ${result.status}. Run this command again after it finishes.`);
        process.exitCode = 3;
      }
    } catch (error) {
      console.error(`Failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
