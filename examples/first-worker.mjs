#!/usr/bin/env node
// Default: run the two local cases in worker-crash.mjs. --init, --stage-job and --save-csv
// write files. --compare-job runs reviewed code. Only --run-free-sample
// loads the hosted client.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  accessSync, closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkStdinSample, workerRuntimeError } from "./check-job-input.mjs";

const hostedGuide = "https://github.com/primitivesystemsdev/examples/blob/main/docs/hosted-export.md#try-the-export-without-cloning-the-repo";
const usage = `Usage: primitive-first-worker [--json | --check-input | --where [--demo] | --size DEADLINE_MS MAX_SLOTS [--demo] | --init [(--example | --forecast | --from ./file.ts#exportName [--name LABEL]) [--separate-state]] | --check-entry [./path/to/file.mts#exportName] | --stage-job ... | --compare-job ... | --check-preview ... | --run-free-sample [--save-csv NEW_FILE] | --help]

A local queue needs one private disk that survives restarts, shared by the app
and worker. A serverless app's disk is disposable and can lose the queue.

Stops a local worker after it saves a CSV, retries it with the same request ID,
then repeats the exercise with a changed ID.
Local commands need Node 24.24+ on 24.x or 26.15.1+ on 26.x.

  --json  Print one JSON observation for CI
  --where [--demo]
          Check where a job can run. Print a suggestion and next test as JSON.
          Try --demo for a report that must finish after the request exits.
          Or pipe the seven answers from https://primitivesystemsdev.github.io/examples/where/
          as one UTF-8 JSON object (4 KiB max). No code or customer data.
  --size DEADLINE_MS MAX_SLOTS [--demo]
          Replay a queue offline. Compare 1 through MAX_SLOTS (1-64) in JSON.
          Pipe arrivalMs,runMs pairs, one per line, ordered by arrival, no header.
          DEADLINE_MS (1-86400000) includes queue wait. Use --demo for six reports.
  --check-input
          Read one synthetic JSON value from stdin offline (262144 bytes max).
          Print only byte counts or a diagnostic. Never save or submit the sample.
  --init  Create a new first-export directory with the SQLite worker and tests
  --init --example
          Create invoice-worker with a TypeScript function, sample input and worker.
          Includes route.mjs, a POST and GET handler to call from your own server.
          See route.md there. For an optional test, run node --test route.test.mjs.
          Finish the invoice locally before staging it with --stage-job.
  --init --forecast
          Create forecast-worker with a .ts calculation, sample input and worker.
          Setup never runs the forecast. Finish one request locally, then pass
          its ID to --stage-job. For HTTP, see forecast-worker/route-demo.mjs.
  --init --from ./src/report.ts#buildReport
          Create first-job for your trusted .ts, .mts or .mjs function.
          Review your code first. check-module imports it without calling
          the function. preview, work-checked and work-next run your code.
          Request a job from Node with first-job/client.mjs. For a Fetch
          handler, see first-job/route.mjs and the generated README.
          After a lost reply, use the original worker, disk and input bytes.
          confirm ID < sample.json checks the input and job definition
          without running the job or making another request.
          Stop on error or conflict, even with exit code 0.
          A pending job may be running. With no other worker active, use
          work-checked ID < sample.json for one approved pickup.
          For a 15-minute job on macOS or Linux, allow 20 minutes including startup.
          node first-job/worker.mjs work-checked ID --timeout-ms 1200000 < sample.json
          After a timeout, confirm again. A result may already be saved.
          For "succeeded", result-checked ID < sample.json reads the saved answer.
          Both checked commands fail on a mismatch.
          For continuous pickup on macOS or Linux, review your code first,
          then run node first-job/worker.mjs serve in the foreground.
          The default limit is 30 seconds per call, including startup.
          Ctrl-C stops new pickups. An active call keeps its limit.
          After the first save, node first-job/worker.mjs summary prints counts only.
          Use pending for IDs or status ID for one request.
          Append --name v2 to create a separate first-job-v2 directory.
          Use 1-32 lowercase letters, digits or hyphens. Start with a letter or digit.
          For preview, request, confirm, work-checked and result-checked in
          a generated worker, replace < sample.json with --input-file sample.json
          to read the original bytes directly. Put the file option last.
  --separate-state
          Add this last, after --init --example, --init --forecast or --init --from,
          to keep the queue in state/ inside the generated worker directory. Mount that folder,
          then run prepare-state once for a new queue. Never prepare on restart.
  --check-entry [./path/to/file.mts#exportName]
          Optional check before staging. Link a .ts or .mts export as ESM without
          running it, loading its imports, writing files or uploading anything.
          Omit the argument to check the entry in first-job/job.json.
          Uses Node’s experimental VM modules. Check that the export is callable.
  --stage-job COMPLETED_ID JOB_NAME NEW_DIRECTORY [--name LABEL] [--timeout-seconds N] < sample.json
          From your trusted app root, confirm the original synthetic bytes.
          Use --name v2 for first-job-v2. Omitting --name selects first-job.
          Stage one self-contained .ts or .mts calculation and a trial schema
          in a new private directory. In a CommonJS app, use .mts.
          Use a plain JSON object or a list of numbers or matching records.
          Pass the original bytes to both local commands. A staged list
          travels in the items field.
          The saved answer must fit in 64 KiB of UTF-8 JSON.
          Allow 30 seconds by default or specify 30 to 3600 whole seconds.
          Use the same timeout for staging, comparison and both preview checks.
  --compare-job DIRECTORY [--timeout-seconds N] < sample.json
          Review all staged files first. This executes your calculation locally
          with your permissions. Use only trusted offline code with no side effects.
          Compare the result with the saved answer for the same input bytes.
  --check-preview DIRECTORY VALIDATE_JSON PREVIEW_JSON [--timeout-seconds N] [--max-credit-micro-usd LIMIT]
          Check saved offline validate and deploy --dry-run output against
          the staged files. Never runs the staged code or deploys anything.
          A run can reserve credit even if deploying costs nothing. Set a limit in
          whole micro-USD to check the saved estimates for one attempt.
          Above 30 seconds, supply both flags in the order shown.
          This stays offline. It never checks an account or approves a run.
  --help Print this help without running anything

  --run-free-sample [--save-csv NEW_FILE]
          Optional way to evaluate managed execution without a persistent host.
          Start a real job on primitivesystems.dev with 200 synthetic rows.
          This fixed export does not upload, run or test your code.
          It needs network access. Get explicit approval before using the
          shared, limited capacity. Read this first.
          ${hostedGuide}
          Progress goes to an interactive terminal on stderr. The result is JSON on stdout.
          The client requests cleanup when it has a trial token.
          With permission, add --save-csv report.csv to keep the verified
          download after deletion is requested and revocation confirmed.
          Use a new .csv filename in this private directory on macOS or Linux
          with local hard links. Start with a letter or digit. Use only ASCII
          letters, digits, dots, underscores and hyphens, up to 128 characters.
          The JSON receipt confirms hosted verification only. Wait for exit
          code 0 and the save confirmation before using the CSV.
          Keep the JSON receipt even if saving fails. Do not run the trial again.
          Other commands need no hosted access. Review your own code before running it.

Exit codes: 0 success, 1 command failed, 2 bad arguments`;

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

function namedOptions(label, separate) {
  return `--name ${label}${separate ? " --separate-state" : ""}`;
}

function functionGuide(directory, separate) {
  const next = directory === "first-job-v2" ? "v3" : "v2";
  return readFileSync(new URL("./first-job.md", import.meta.url), "utf8")
    .replace("--name v2", namedOptions(next, separate))
    .replaceAll("first-job-v2", "first-job-" + next)
    .replaceAll("first-job/", directory + "/");
}

// Create one directory directly under the app. An occupied name, including
// a symlink, must fail before we open anything in it.
// Write the adapter without loading app code, opening a database or reading a sample.
async function writeFunction(root, spec, directory, readme, separate) {
  const { describeJob, moduleHint } = await import("./function-worker.mjs");
  const config = describeJob(root, spec);
  // The worker accepts only this fixed marker, never a path.
  if (separate) {
    config.state = "separate";
    config.queue = directory;
    readme = readme.replace("## Check the module", stateSetup(directory) + "\n## Check the module");
  }
  const files = [
    ["job.json", JSON.stringify(config, null, 2) + "\n"],
    ["worker.mjs", readFileSync(new URL("./function-worker.mjs", import.meta.url))],
    ["_serve.mjs", readFileSync(new URL("./own-function/serve.mjs", import.meta.url))],
    ["client.mjs", readFileSync(new URL("./function-client.mjs", import.meta.url))],
    ["client.d.mts", readFileSync(new URL("./function-client.d.mts", import.meta.url))],
    ["route.mjs", readFileSync(new URL("./function-route.mjs.template", import.meta.url))],
    ["route.d.mts", readFileSync(new URL("./function-route.d.mts", import.meta.url))],
    ["check-job-input.mjs", readFileSync(new URL("./check-job-input.mjs", import.meta.url))],
    ["README.md", readme],
    ["LICENSE", readFileSync(new URL("../LICENSE", import.meta.url))],
    [".gitignore", "*.sqlite*\n*.jsonl\n.env*\nnode_modules/\n"],
  ];
  const target = join(root, directory);
  mkdirSync(target, { mode: 0o700 });
  if (separate) {
    mkdirSync(join(target, "state"), { mode: 0o700 });
    // Git keeps the folder but ignores everything saved in it.
    files.push(["state/.gitignore", "*\n!.gitignore\n"]);
  }
  for (const [name, data] of files) {
    writeFileSync(join(target, name), data, { flag: "wx", mode: 0o600 });
  }
  return moduleHint(spec, separate);
}

// Printed instructions pass the new app folder, so every block works from its parent.
// Generated guides omit it because their commands run inside the app.
function stateSetup(directory, app) {
  const run = (command) => app ? `(cd ./${app} && ${command})` : command;
  return `This worker uses \`${app ? app + "/" : ""}${directory}/state/\` for its queue. Mount the same private local
volume there in both processes on one host. Leave the executable files
outside the volume. Exclude \`**/*.sqlite*\` when building images.

For a NEW queue only, confirm the correct empty volume is mounted and
writable by the worker. Run this once from ${app ? `the directory that holds \`${app}/\`` : "the app directory"}.

    ${run(`node ${directory}/worker.mjs prepare-state`)}

For a restart, skip preparation. Run \`${run(`node ${directory}/worker.mjs summary`)}\`
and check the expected counts and a known ID before taking requests. If it fails,
stop and restore the original mount. Never initialize a replacement to recover
a job. A different volume for the same function and name can look identical.
Keep a separate volume per job and environment.
`;
}

function blockNote(app) {
  return `Run each block from this directory in sh, Bash or Zsh. Each one enters
${app} in a subshell, so it works in a fresh shell and leaves you here.`;
}

// Keep confirmation separate. A conflict is a successful read with exit code 0.
function checkedSteps(directory, app) {
  const step = (action) => {
    const command = `node ${directory}/worker.mjs ${action} demo-1 < sample.json`;
    return app ? `(cd ./${app} && ${command})` : command;
  };
  return `Missed the receipt? Don't save again. From this same directory, now or
in a new terminal, check the original save without running the job.
Keep the original worker, disk and exact sample.json bytes, including
line endings. Another copy can match the same ID and input.
For an editor task, use --input-file sample.json instead of < sample.json
on the generated worker. See ${app ? app + "/" : ""}${directory}/README.md.

  ${step("confirm")}

Stop on error or "conflict", even with exit code 0. A failed check doesn't
prove the save was lost. For "succeeded", skip to result-checked.
A "pending" job may be running. Start it only if no worker is processing
it and you approve running the code with your permissions.${app ? "" : `
For a 15-minute job on macOS or Linux, allow 20 minutes including startup.
Replace "work-checked demo-1" with "work-checked demo-1 --timeout-ms 1200000".`}

  ${step("work-checked")}

After a timeout or lost reply, confirm again. A result may already be saved.
Read the answer only after "succeeded".

  ${step("result-checked")}`;
}

async function installFunction(spec, directory, separate) {
  const hint = await writeFunction(process.cwd(), spec, directory, functionGuide(directory, separate), separate);
  console.log(`Created ${directory}. Review ${directory}/job.json, your code and its imports first.${hint}
Keep the app and ${directory} on one private disk that survives restarts.
A serverless app's disk is disposable and can lose the queue.

Check the module in the worker environment. This runs top-level code with
your permissions without calling the function or opening the queue.

  node ${directory}/worker.mjs check-module

Stop unless you see {"status":"loaded"} and the command succeeds.${separate ? "\n" + stateSetup(directory) : ""}

Use a small synthetic sample.json that your function accepts.
Save once from this directory. Use a new ID only for new work.

  node ${directory}/worker.mjs request demo-1 < sample.json

${checkedSteps(directory)}

For an optional preview that runs your function without saving, see ${directory}/README.md.
It also shows how to connect ${directory}/route.mjs to your web app.
POST saves an approved job. GET checks it without submitting it again.
To keep working on macOS or Linux, run node ${directory}/worker.mjs serve
from this directory. The default time limit is 30 seconds per call.
For a 15-minute calculation, add --timeout-ms 1200000 for a 20-minute limit.
Ctrl-C stops new pickups. An active call can finish within its limit.

After saving, use node ${directory}/worker.mjs summary to count pending and
completed jobs. See ${directory}/README.md for recovery steps.

No persistent host? One optional sample shows managed execution. It needs
network access and permission, and runs only a fixed synthetic export.
${hostedGuide}`);
}

// Use a .mts entry even inside a CommonJS project. Keep the example independent
// of any existing app, package manager or first-job directory.
async function installExample(separate) {
  const root = "invoice-worker";
  const readme = functionGuide("first-job", separate)
    .replaceAll("./src/report.ts", "./report.mts")
    .replace("Run from the app package that owns the entry.",
      "Run every command inside `invoice-worker/`, the app root for this guide. " +
      "Keep `report.mts`, `sample.json` and `first-job/` together. " +
      "From an HTTP handler one level above, import `./invoice-worker/first-job/client.mjs`. " +
      "Map each user’s local request ID to a unique queue ID and reuse it on retries.")
    .replace("From the parent directory,", "From `invoice-worker/`,");
  // Read these before creating anything, so a missing file leaves no directory behind.
  const route = ["route.mjs", "route.d.mts", "route.test.mjs.template", "route.md"].map((name) =>
    [name.replace(/\.template$/, ""), readFileSync(new URL("./invoice-job/" + name, import.meta.url))],
  );
  mkdirSync(root, { mode: 0o700 });
  const create = { flag: "wx", mode: 0o600 };
  writeFileSync(join(root, "report.mts"), `// Synthetic invoice amounts in cents. Keep a sum this small inline in a real app.
export function buildReport(cents: number[]) {
  if (!Array.isArray(cents) || !cents.length ||
      !cents.every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("Use whole, nonnegative amounts in cents.");
  }
  const total = cents.reduce((sum, n) => sum + n, 0);
  if (!Number.isSafeInteger(total)) throw new Error("Total exceeds the safe integer range.");
  return { count: cents.length, total };
}
`, create);
  writeFileSync(join(root, "sample.json"), "[50, 75, 125]\n", create);
  for (const [name, data] of route) writeFileSync(join(root, name), data, create);
  await writeFunction(root, "./report.mts#buildReport", "first-job", readme, separate);
  console.log(`Created invoice-worker without running the report or saving any requests.
Keep it on one private disk that survives restarts. A serverless app's disk
is disposable and can lose the queue.

Stop and review invoice-worker/report.mts and invoice-worker/first-job/job.json
before running anything below.
${blockNote(root)}
${separate ? "\n" + stateSetup("first-job", root) : ""}
Preview runs the function with your normal permissions. Expect
{"count":3,"total":250} in cents. Then the same input is saved as demo-1.

  (cd ./invoice-worker &&
    node first-job/worker.mjs preview < sample.json &&
    node first-job/worker.mjs request demo-1 < sample.json)

${checkedSteps("first-job", root)}

To accept invoices over HTTP, call invoice-worker/route.mjs from your own server
and keep the worker running separately. After a lost reply, POST the same invoice
to /invoices/requests/confirm to check without resubmitting. See
invoice-worker/route.md for authentication, response codes and rate limits.
This test uses a private copy. Run it before editing the report.

  (cd ./invoice-worker && node --test route.test.mjs)

After saving, run node ./invoice-worker/first-job/worker.mjs summary to
count pending and completed jobs. To compare a completed invoice locally,
use --stage-job inside invoice-worker with the same ID and sample.json.
See invoice-worker/first-job/README.md for time limits and how to stop the worker.
Commands in that guide run inside invoice-worker.
To edit report.mts, finish pending work first. After editing, rerun this installer
inside invoice-worker with --init --from ./report.mts#buildReport ${namedOptions("v2", separate)}.
See invoice-worker/first-job-v2/README.md for setup. The example route still
points to first-job. Keep earlier IDs on their original queue.`);
}

// The setup message starts in the parent. The generated guide starts in the
// project. Keep the same review directory across both commands and fresh shells.
function forecastStaging(separate, parent = false) {
  const at = parent ? "forecast-worker/" : "";
  const run = command => parent ? `(cd ./forecast-worker &&\n    ${command})` : command;
  const stage = "primitive-first-worker --stage-job demo-1 measure review < sample.json &&\n    cat review/jobs/*";
  const compare = "primitive-first-worker --compare-job review < sample.json";
  return `Stage only after demo-1 succeeds. Keep \`${at}forecast.ts\`, \`${at}sample.json\` and \`${at}first-job/\`
unchanged until then.${separate ? ` Keep the original \`${at}first-job/state/\` mounted.` : ""}
Run both blocks in Bash or Zsh ${parent ? "from the directory containing" : "inside"} \`forecast-worker/\`.
Replace \`primitive-first-worker\` with the command you typed before
\`--init --forecast\`. Make any relative path to the CLI absolute.

Staging copies your code to \`${at}review/\`. It never runs the forecast or
uploads it. If the folder exists, pick an unused name in both blocks.
Keep this directory private and out of Git.

    ${run(stage)}

Stop if staging failed. Otherwise review all three files before comparing.
The next command runs that code with your permissions. Continue only if you trust it.

    ${run(compare)}

Expect \`{"mode":"local","matchesSavedResult":true,"job":"measure"}\`.
This is a local check. It deploys nothing.
`;
}

// A single .ts entry with a flat sample, so the finished request can be staged.
async function installForecast(separate) {
  const root = "forecast-worker";
  const readme = functionGuide("first-job", separate)
    .replaceAll("./src/report.ts", "./forecast.ts")
    .replaceAll("buildReport", "forecast")
    .replace("Run from the app package that owns the entry.",
      "Run every command inside `forecast-worker/`, the app root for this guide. " +
      "Keep `forecast.ts`, `sample.json` and `first-job/` together.")
    .replace("From the parent directory,", "From `forecast-worker/`,")
    .replace("## Queue work from Node", (heading) =>
      `## Stage the finished forecast\n\n${forecastStaging(separate)}\n${heading}`);
  // Read the sample and demo before creating the project.
  const files = [
    ["forecast.ts", "forecast.ts"],
    ["sample.json", "forecast-sample.json"],
    ["route-demo.mjs", "forecast-http.mjs.template"],
  ].map(([name, asset]) =>
    [name, readFileSync(new URL("./bring-a-job/" + asset, import.meta.url))],
  );
  files.push(["package.json", JSON.stringify({ private: true, type: "module" }, null, 2) + "\n"]);
  mkdirSync(root, { mode: 0o700 });
  for (const [name, data] of files) writeFileSync(join(root, name), data, { flag: "wx", mode: 0o600 });
  await writeFunction(root, "./forecast.ts#forecast", "first-job", readme, separate);
  console.log(`Created forecast-worker without running the forecast or saving any requests.
Keep it on one private disk that survives restarts. A serverless app's disk
is disposable and can lose the queue.

Stop and review forecast-worker/forecast.ts, forecast-worker/sample.json and
forecast-worker/first-job/job.json before running anything below.
${blockNote(root)}
${separate ? "\n" + stateSetup("first-job", root) : ""}
Save the sample once as demo-1.

  (cd ./forecast-worker && node first-job/worker.mjs request demo-1 < sample.json)

${checkedSteps("first-job", root)}

${forecastStaging(separate, true)}
See forecast-worker/first-job/README.md for previews, lost receipts, time limits
and edits. Commands in that guide run inside forecast-worker.
To try POST and GET with a separate request, review forecast-worker/route-demo.mjs.`);
}

async function installStarter(spec, directory, example, separate) {
  if (example) return installExample(separate);
  if (spec !== undefined) return installFunction(spec, directory, separate);
  const files = [
    "worker.mjs", "worker.test.mjs", "save-csv.mjs", "README.md",
    "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json",
  ].map((name) =>
    [name, readFileSync(new URL("./first-export/" + name, import.meta.url))],
  );
  const starter = { private: true, type: "module", scripts: { test: "node --test worker.test.mjs" } };
  files.push(["package.json", JSON.stringify(starter, null, 2) + "\n"]);
  files.push(["LICENSE", readFileSync(new URL("../LICENSE", import.meta.url))]);
  files.push([".gitignore", "first-export.sqlite*\n*.csv\n.save-csv-*.tmp\nnode_modules/\n.env*\n.primitivectl/\n"]);
  mkdirSync("first-export", { mode: 0o700 });
  mkdirSync("first-export/jobs", { mode: 0o700 });
  for (const [name, data] of files) {
    writeFileSync("first-export/" + name, data, { flag: "wx", mode: 0o600 });
  }
  console.log(`Created first-export. From this directory, run

  cd first-export &&
  node --test worker.test.mjs &&
  node worker.mjs request november 2026-11 &&
  node worker.mjs work november &&
  node worker.mjs status november

After it succeeds, save a verified copy under a new filename on macOS or Linux.

  node save-csv.mjs november 2026-11 november.csv`);
}

// npm exec can move from a subdirectory to the containing workspace root.
// Use INIT_CWD only to detect that change, never as a destination.
function npmChangedDirectory() {
  const { npm_lifecycle_event, INIT_CWD } = process.env;
  return npm_lifecycle_event === "npx" && INIT_CWD && INIT_CWD !== process.cwd();
}

// Refuse occupied names (including dangling links) before opening a trial.
// The final hard link also protects a file created while the sample runs.
function csvDestinationError(file) {
  if (process.platform !== "darwin" && process.platform !== "linux") {
    return "Saving a CSV requires macOS or Linux.";
  }
  try {
    if (lstatSync(file, { throwIfNoEntry: false })) return "The CSV name is already in use.";
    accessSync(".", constants.W_OK | constants.X_OK);
  } catch {
    return "Cannot check the CSV name or write to this directory.";
  }
}

function saveDownload(file, csv) {
  const temp = `.save-csv-${randomUUID()}.tmp`;
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, csv);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    linkSync(temp, file);
  } finally {
    try {
      unlinkSync(temp);
    } catch {
      console.error("A private .save-csv-*.tmp file may remain in this directory.");
    }
  }
}

async function hostedSample(output) {
  const problem = output && csvDestinationError(output);
  if (problem) {
    console.error(problem + " No request was sent.");
    process.exitCode = 1;
    return;
  }
  let hosted, result;
  try {
    // Import only after checking all arguments and the destination.
    hosted = await import("./hosted-export.mjs");
    const options = { progress: hosted.terminalProgress };
    result = output
      ? await hosted.runFreeSampleWithCsv(options)
      : { receipt: await hosted.runFreeSample(options) };
  } catch (error) {
    console.error(hosted
      ? hosted.failureMessage(error, { workerCli: true })
      : "Could not load the hosted sample. No request was sent.");
    process.exitCode = 1;
    return;
  }

  // Finish writing the hosted receipt before a local save can be interrupted.
  // A closed output pipe must not prevent an approved CSV save.
  try {
    await new Promise((resolve, reject) => {
      process.stdout.once("error", reject);
      process.stdout.write(JSON.stringify(result.receipt, null, 2) + "\n", (error) =>
        error ? reject(error) : resolve());
    });
  } catch {
    console.error("Hosted verification succeeded but the JSON receipt could not be written. Do not rerun.");
    process.exitCode = 1;
  }
  if (output) {
    try {
      saveDownload(output, result.csv);
      console.error("Saved the verified CSV in the current directory.");
    } catch {
      console.error("Hosted verification succeeded but the CSV could not be saved. " +
        "Do not rerun the command. It would open another trial.");
      process.exitCode = 1;
    }
  }
}

const trials = new Map([
  ["--check-entry", { file: "check-entry.mjs", count: 1, flags: ["--experimental-vm-modules"] }],
  ["--stage-job", { file: "stage.mjs", count: 3 }],
  ["--compare-job", { file: "replay.mjs", count: 1 }],
  ["--check-preview", { file: "check-preview.mjs", count: 3 }],
]);
const args = process.argv.slice(2);
// Accept this flag only at the end. Anywhere else, it fails the checks below.
const separate = args.at(-1) === "--separate-state";
if (separate) args.pop();
const runtimeError = workerRuntimeError();
const example = args.length === 2 && args[0] === "--init" && args[1] === "--example";
const forecast = args.length === 2 && args[0] === "--init" && args[1] === "--forecast";
const label = /^[a-z0-9][a-z0-9-]{0,31}$/;
const named = args.length === 5 && args[3] === "--name" && label.test(args[4]);
const custom = args[0] === "--init" && args[1] === "--from" &&
  (args.length === 3 || named) && !args[2].startsWith("-");
const placing = args[0] === "--where";
const sizing = args[0] === "--size";
const trial = trials.get(args[0]);
const saveCsv = args.length === 3 && args[0] === "--run-free-sample" && args[1] === "--save-csv" &&
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.csv$/.test(args[2]);
const simple = saveCsv || !args.length || (args.length === 1 &&
  ["--json", "--check-input", "--init", "--run-free-sample", "--help"].includes(args[0]));
// Dispatch only complete flag pairs, in order. Each command checks its own limits.
function trialArguments({ count }) {
  const [command, ...values] = args;
  if (command === "--check-entry" && !values.length) return true;
  if (values.length < count || values.slice(0, count).some(value => !value || value.startsWith("-"))) return false;
  const extra = values.slice(count);
  if (command === "--stage-job" && extra[0] === "--name" && extra.length >= 2 && label.test(extra[1])) {
    extra.splice(0, 2);
  }
  if (command !== "--check-entry" && extra[0] === "--timeout-seconds" && extra.length >= 2) extra.splice(0, 2);
  return !extra.length || (command === "--check-preview" && extra.length === 2 && extra[0] === "--max-credit-micro-usd");
}
const validTrial = trial && trialArguments(trial);
if (!custom && !example && !forecast && (separate || (!simple && !validTrial && !sizing && !placing))) {
  console.error(`Unexpected arguments. Run primitive-first-worker --help for examples.\n\n${usage.split("\n", 1)[0]}`);
  process.exitCode = 2;
} else if (runtimeError && args[0] !== "--help") {
  console.error(runtimeError);
  process.exitCode = 1;
} else if ((saveCsv || trial || args[0] === "--init") && npmChangedDirectory()) {
  console.error("npm changed directories. Retry from the intended directory with npm exec --workspaces=false.");
  process.exitCode = 1;
} else if (trial) {
  const file = fileURLToPath(new URL("./bring-a-job/" + trial.file, import.meta.url));
  const child = spawnSync(process.execPath, [...(trial.flags ?? []), file, ...args.slice(1)], { stdio: "inherit", env: {} });
  if (child.status === null) console.error("Could not complete the local job command.");
  process.exitCode = child.status ?? 1;
} else if (placing || sizing) {
  const plan = placing
    ? (await import("../worker-pilot/where.mjs")).runPlacement
    : (await import("../worker-pilot/size.mjs")).runSizing;
  try {
    console.log(JSON.stringify(await plan(args.slice(1))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
} else if (args[0] === "--check-input") {
  try {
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
    if (forecast) await installForecast(separate);
    else await installStarter(args[2], directory, example, separate);
  } catch (error) {
    if (error.code === "EEXIST" && (example || forecast)) {
      console.error(`${example ? "invoice" : "forecast"}-worker already exists. A new directory starts a separate queue. ` +
        "For a lost reply, use confirm on your original trusted worker with the same ID and input bytes.");
    } else if (error.code === "EEXIST") {
      console.error(custom
        ? `${directory} already exists. To recover a request, keep its original queue, ID and input bytes. ` +
          `Only for a new queue, choose an unused label with ${namedOptions("LABEL", separate)}.`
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
  await hostedSample(saveCsv ? args[2] : undefined);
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

A local queue needs one private disk that survives restarts, shared by the app
and worker. A serverless app's disk is disposable and can lose the queue.
Keep a workload local if a worker you already run meets its deadline.
To keep a runnable SQLite worker, run this command again with --init.

No persistent host? The optional --run-free-sample runs a fixed 200-row
export on Primitive. It needs network access and explicit approval.
Read --help before using shared capacity.

See ${guide}`);
    }
  } catch (error) {
    console.error(`No finding to report. ${error.message}
This exercise needs a writable temporary directory and Node 24.24+ on 24.x or 26.15.1+ on 26.x. You are running ${process.version}.`);
    process.exitCode = 1;
  }
}
