// Copied beside job.json by --init --from. Only check-module, preview and work commands import your code.
// Use one trusted local project and a pure function. See the generated README.
import { hash } from "node:crypto";
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, statSync, writeFileSync, writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { checkJobInput, parseJobInput, workerRuntimeError } from "./check-job-input.mjs";

const digest = (data) => hash("sha256", data);
const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// A preview has no saved request, so some messages need their own wording there.
class Problem extends Error {
  constructor(message, previewMessage = message) {
    super(message);
    this.previewMessage = previewMessage;
  }
}

// A saved job can outlive its entry file. Check the spec independently of the source.
function parseSpec(spec) {
  const [file, name, ...extra] = spec.split("#");
  if (extra.length || !name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ||
      !file.startsWith("./") || !/\.(?:mjs|m?ts)$/.test(file) || /\.d\.m?ts$/.test(file)) {
    throw new Problem("Use ./path/to/file.ts#exportName, or the same form with .mts or .mjs.");
  }
  const parts = file.slice(2).split("/");
  for (const part of parts) {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_. -]*$/.test(part) || /[. ]$/.test(part) || part === "node_modules") {
      throw new Problem("Choose a file in this app using a relative path with simple names.");
    }
  }
  return { parts, name };
}

// Resolve a project-relative entry without importing it or following a symlink.
// This pins only the entry file. Its dependencies still belong to your app.
function locate(root, spec) {
  const { parts, name } = parseSpec(spec);
  let path = root;
  for (const part of parts) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Problem("Choose an entry without symbolic links.");
  }
  if (!lstatSync(path).isFile()) throw new Problem("Choose a regular file.");
  return { path, name, sha256: digest(readFileSync(path)) };
}

export function describeJob(root, spec) {
  return { spec, sha256: locate(root, spec).sha256 };
}

function revisionCommand(separate) {
  return "--init --from FILE#EXPORT --name LABEL" + (separate ? " --separate-state" : "");
}

// A .ts file can also be valid CommonJS.
export function moduleHint(spec, separate = false) {
  if (!spec.includes(".ts#")) return "";
  return '\nIf your .ts file uses ESM exports and its nearest package.json sets "type": "commonjs",\n' +
    `use .mts and rerun ${revisionCommand(separate)} with the new path and an unused label.\n` +
    "Saved requests stay in their original queue.";
}

function readConfig() {
  const config = JSON.parse(readFileSync(new URL("./job.json", import.meta.url), "utf8"));
  if (config?.state !== undefined && config.state !== "separate") {
    throw new Problem('Unknown state setting in job.json. Restore the generated file. Only "separate" is valid.');
  }
  if (config?.state === "separate" && config.queue !== basename(import.meta.dirname)) {
    throw new Problem("Queue name changed. Restore the generated folder and job.json.");
  }
  return config;
}

// Sidecars come first. SQLite creates the main file before any sidecar, so
// checking in this order never mistakes another worker's first save for a lost file.
const queueFiles = ["requests.sqlite-journal", "requests.sqlite-wal", "requests.sqlite-shm", "requests.sqlite"];
const inspect = (path) => lstatSync(path, { throwIfNoEntry: false });

// Choose one fixed location and never fall back to the other. This can't tell
// whether state/ is a mounted volume or an ordinary folder.
function queuePath(separate) {
  const root = import.meta.dirname;
  const state = join(root, "state");
  const folder = inspect(state);
  if (!separate) {
    if (folder) {
      throw new Problem("Found state beside worker.mjs, but job.json does not select it. No queue was opened. " +
        "Restore the job.json generated with --separate-state, or remove the unexpected mount.");
    }
    return join(root, "requests.sqlite");
  }
  // lstat reports a symbolic link as a link, even when it points to a directory.
  if (!folder?.isDirectory()) {
    throw new Problem("The state folder is missing, a symbolic link or not a directory. No queue was opened. " +
      "Restore the original folder or its mount.");
  }
  if (queueFiles.some((name) => inspect(join(root, name)))) {
    throw new Problem("Found SQLite files beside worker.mjs, but this worker uses only state/. No queue was opened. " +
      "Keep the older queue with its original worker.");
  }
  const found = queueFiles.filter((name) => {
    const file = inspect(join(state, name));
    if (file && !file.isFile()) throw new Problem("Use only regular SQLite files in state/. No queue was opened.");
    return file;
  });
  if (found.length && !found.includes("requests.sqlite")) {
    throw new Problem("state/ has a SQLite sidecar but no requests.sqlite. No queue was opened. " +
      "Restore all the files together.");
  }
  return join(state, "requests.sqlite");
}

const otherJob = "The queue in state/ is unrecognized or belongs to another job definition. " +
  "Use the worker that created it, or give this worker its own state folder.";

const inputFileActions = new Set(["preview", "request", "confirm", "work-checked", "result-checked"]);

// Read one descriptor. Use no-follow and nonblocking opens where available,
// then check the opened file before reading.
function readInputFile(path) {
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = constants;
  const bytes = Buffer.alloc(262145); // One extra byte detects an oversized file.
  let size = 0;
  try {
    if (!lstatSync(path).isFile()) throw new Error("Not a regular file");
    const fd = openSync(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) throw new Error("Not a regular file");
      while (size < bytes.length) {
        const count = readSync(fd, bytes, size, bytes.length - size, null);
        if (count === 0) break;
        size += count;
      }
    } finally {
      closeSync(fd);
    }
  } catch {
    // Raw file system errors include the path.
    throw new Problem("Could not read the input. Choose a regular file and avoid symbolic links.");
  }
  if (size === bytes.length) throw new Problem("Keep the input within 256 KiB.");
  return bytes.subarray(0, size);
}

async function readStdin(action) {
  if (process.stdin.isTTY) throw new Problem(`Pipe one JSON input into ${action}.`);
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 262144) throw new Problem("Keep the input within 256 KiB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readInput(action, inputFile) {
  const bytes = inputFile === undefined ? await readStdin(action) : readInputFile(inputFile);
  const checked = checkJobInput(bytes);
  if (!checked.ok) {
    const { message, line, column } = checked.error;
    throw new Problem(line === undefined ? message : `Line ${line}, column ${column}. ${message}`);
  }
  return bytes.toString("utf8");
}

function receipt(row) {
  if (!row) throw new Problem("No saved request has this ID.");
  const { id, result, sha256 } = row;
  if (result === null) return { id, status: "pending" };
  if (digest(result) !== sha256) throw new Problem("The saved result changed.");
  return { id, status: "succeeded", bytes: Buffer.byteLength(result), sha256 };
}

function reviewedEntry(config) {
  const entry = locate(dirname(import.meta.dirname), config.spec);
  if (entry.sha256 !== config.sha256) {
    throw new Problem(
      "The entry file changed. Restore the reviewed version to finish this request.",
      "The entry file changed. Restore the reviewed version or initialize a separate worker " +
      `with ${revisionCommand(config.state === "separate")}.`,
    );
  }
  return entry;
}

function checkNewRequest(config) {
  try {
    reviewedEntry(config);
  } catch {
    throw new Problem(
      "No new request saved. The reviewed entry changed or is unavailable. " +
      `Restore it or initialize a separate worker with ${revisionCommand(config.state === "separate")}.`,
    );
  }
}

async function loadFunction(config) {
  const entry = reviewedEntry(config);
  // Import runs top-level code with the caller's permissions, even for check-module.
  let module;
  try {
    module = await import(pathToFileURL(entry.path).href);
  } catch {
    const reason =
      "Node could not load the job module. Check ESM, dependencies and explicit file extensions. " +
      "Node ignores tsconfig paths and bundler aliases.";
    const hint = moduleHint(config.spec, config.state === "separate");
    throw new Problem(`${reason} Check the saved status before retrying.${hint}`, reason + hint);
  }
  const fn = module[entry.name];
  if (typeof fn !== "function") throw new Problem("The selected export must be a function.");
  return { fn };
}

async function calculate(config, input) {
  const { fn } = await loadFunction(config);
  const value = await fn(parseJobInput(Buffer.from(input)));
  const result = JSON.stringify(value);
  if (result === undefined || Buffer.byteLength(result) > 262144 ||
      !isDeepStrictEqual(JSON.parse(result), value)) {
    throw new Problem(
      "Return plain JSON within 256 KiB. The request is still pending.",
      "Return plain JSON within 256 KiB.",
    );
  }
  return result;
}

// Both explicit checks import the pinned module without opening the queue.
// Only preview takes input and calls the function.
async function preview(action, inputFile) {
  const check = action === "check-module";
  const input = check ? null : await readInput("preview", inputFile);
  const label = check ? "Module check" : "Preview";
  const report = (reason) => writeSync(2, `${reason}\n${label} saved no request.\n`);
  const stop = (reason) => {
    report(reason);
    process.exit(1);
  };

  // Wait for any scheduled callbacks before reporting success. Do not let
  // Node print a detached error or the source of an unsettled top-level await.
  let result;
  let printed = false;
  process.once("uncaughtException", () => stop("The job code raised an error outside the awaited call."));
  process.once("beforeExit", () => {
    if (result === undefined) stop("The module or function never finished. Check for an unsettled promise.");
    if (!process.exitCode) {
      console.log(result);
      printed = true;
    }
  });
  // An explicit process.exit(0) skips beforeExit. Require a printed result.
  process.once("exit", (code) => {
    if (code === 0 && !printed) {
      process.exitCode = 1;
      report("The job exited before printing a result.");
    }
  });
  try {
    if (check) {
      await loadFunction(readConfig());
      result = JSON.stringify({ status: "loaded" });
    } else {
      result = await calculate(readConfig(), input);
    }
  } catch (error) {
    stop(error instanceof Problem ? error.previewMessage :
      check ? "Could not check the module. Check the entry file and job.json." :
      "Could not calculate a result. Check the entry file, function and input fields.");
  }
}

// Name the affected request without repeating its input or a raw thrown error.
function explain(error, id) {
  const reason = error instanceof Problem ? error.message :
    "Could not calculate the request. Check the entry file, function and input fields.";
  return new Problem(safeId.test(id)
    ? `${reason}\nRequest ${id} did not finish. Check the saved status.\nnode ${basename(import.meta.dirname)}/worker.mjs status ${id}`
    : reason);
}

const requestsSchema = `CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY NOT NULL, binding TEXT NOT NULL, input TEXT NOT NULL,
  result TEXT, sha256 TEXT, CHECK ((result IS NULL) = (sha256 IS NULL))
) STRICT`;

// Prepare a new volume explicitly. A missing mount must never turn a normal
// request into a second, empty queue. Keep partial files for inspection.
function prepareState(config, path, binding) {
  checkNewRequest(config);
  try {
    writeFileSync(path, "", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Problem("A queue file already exists. Check its summary. Never prepare an existing queue again.");
    }
    throw error;
  }
  const db = new DatabaseSync(path, { timeout: 5000 });
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec(requestsSchema);
    db.exec("CREATE TABLE worker (slot INTEGER PRIMARY KEY CHECK(slot = 1), binding TEXT NOT NULL) STRICT");
    db.prepare("INSERT INTO worker VALUES (1, ?)").run(binding);
    db.exec("COMMIT");
    return { status: "prepared" };
  } finally {
    db.close();
  }
}

function requireBinding(db, binding) {
  // A fixed one-row header avoids scanning the queue on every read and write.
  const header = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'worker'").get();
  if (!header || db.prepare("SELECT binding FROM worker WHERE slot = 1").get()?.binding !== binding) {
    throw new Problem(otherJob);
  }
}

// Keep the receipt and the row together. Never pick up or return a different row by ID.
function checkSaved(db, id, binding, separate) {
  const rows = db.prepare("SELECT id, binding, input, result, sha256 FROM requests WHERE id = ? LIMIT 2").all(id);
  const [saved] = rows;
  if (!saved) throw new Problem("No saved request has this ID.");
  function hasDefinition(text) {
    if (typeof text !== "string") return false;
    const job = JSON.parse(text);
    if (typeof job?.spec !== "string" || typeof job.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(job.sha256)) return false;
    parseSpec(job.spec);
    return separate
      ? job.state === "separate" && job.queue === basename(import.meta.dirname)
      : job.state === undefined && job.queue === undefined;
  }
  const { result, sha256 } = saved;
  if (rows.length !== 1 || saved.id !== id || (separate && saved.binding !== binding) ||
      !hasDefinition(binding) || !hasDefinition(saved.binding) ||
      typeof saved.input !== "string" || !checkJobInput(Buffer.from(saved.input)).ok ||
      (result === null) !== (sha256 === null) ||
      (result !== null && (typeof result !== "string" || Buffer.byteLength(result) > 262144 ||
        JSON.stringify(JSON.parse(result)) !== result))) {
    throw new Problem("Inconsistent queue. Could not confirm this request.");
  }
  return { row: saved, proof: receipt(saved) };
}

async function run(args, original, inputFile) {
  const action = args[0];
  const next = action === "work-next";
  const pending = action === "pending";
  const summary = action === "summary";
  const prepare = action === "prepare-state";
  // requestJobChecked uses this action. It saves exactly like request, but reports
  // a mismatch as JSON with exit code 0 so the client never has to read stderr.
  const checked = action === "request-checked";
  const request = checked || action === "request";
  const workChecked = action === "work-checked";
  const resultChecked = action === "result-checked";
  const confirm = action === "confirm";
  const compare = confirm || workChecked || resultChecked;
  const id = args[next || pending ? 2 : 1];
  const withoutId = args.length === 1 && (next || pending || summary || prepare);
  const withId = next || pending ? args.length === 3 && args[1] === (next ? "--id" : "--after") :
    args.length === 2 && (request || compare || action === "status" || action === "result");
  if (!withoutId && !(withId && safeId.test(id))) {
    if (resultChecked || workChecked) {
      throw new Problem("Use " + action + " ID < original.json with the saved ID and the exact original input bytes.");
    }
    throw new Problem("Use check-module (imports your code), preview < sample.json (runs your code), work-next [--id ID [--timeout-ms N]], pending [--after ID], summary, request ID < sample.json, confirm ID < sample.json (read-only match check), work-checked ID [--timeout-ms N] < sample.json, result-checked ID < sample.json, status ID, result ID or serve [--timeout-ms N] [--max-jobs N] [--idle-timeout-ms MS].");
  }
  let config;
  try {
    config = readConfig();
  } catch (error) {
    // The default layout's summary doesn't need job.json. If a state folder
    // exists, queuePath still refuses to guess.
    if (!summary || error instanceof Problem) throw error;
  }
  const separate = config?.state === "separate";
  const binding = JSON.stringify(config);
  const input = original?.input ?? (request || compare ? await readInput(action, inputFile) : null);
  const readOnly = confirm || resultChecked || action === "status" || action === "result" || pending || summary;
  const path = queuePath(separate);
  if (prepare) {
    if (!separate) throw new Problem("prepare-state requires a worker generated with --separate-state.");
    return prepareState(config, path, binding);
  }
  if (separate && !inspect(path)) {
    throw new Problem("No prepared queue in state/. Restore the original volume. " +
      "Only for a new queue on a verified empty volume, run prepare-state once.");
  }
  if ((pending || summary) && !statSync(path, { throwIfNoEntry: false })) {
    if (summary) throw new Problem("No queue exists for this worker. Save a request first.");
    if (id) throw new Problem("No saved request has this ID.");
    return { ids: [], more: false };
  }
  if ((workChecked || original) && !inspect(path)?.isFile()) {
    throw new Problem("Missing queue. Return to the original worker directory and disk.");
  }
  // Avoid creating even an empty queue when the very first request is stale.
  const newDatabase = request && !statSync(path, { throwIfNoEntry: false });
  if (newDatabase) checkNewRequest(config);
  const db = new DatabaseSync(path, { readOnly, timeout: 5000 });
  try {
    if (separate) requireBinding(db, binding);
    else if (!readOnly && !workChecked) db.exec(requestsSchema);
    if (summary) {
      // Count one snapshot. Every row must have either both result fields or neither.
      const totals = db.prepare(`SELECT
        count(*) FILTER (WHERE result IS NULL AND sha256 IS NULL) AS pending,
        count(*) FILTER (WHERE result IS NOT NULL AND sha256 IS NOT NULL) AS completed
        FROM requests WHERE id IS NOT NULL AND binding IS NOT NULL AND input IS NOT NULL
        HAVING pending + completed = (SELECT count(*) FROM requests)`).get();
      if (!totals) throw new Problem("Inconsistent queue. No counts are available.");
      return totals;
    }
    if (pending) {
      // Rows are never deleted, so a completed ID still marks its place in the queue.
      const after = id ? db.prepare("SELECT rowid FROM requests WHERE id = ?").get(id) : { rowid: 0 };
      if (!after) throw new Problem("No saved request has this ID.");
      const rows = db.prepare("SELECT id FROM requests WHERE result IS NULL AND rowid > ? ORDER BY rowid LIMIT 21")
        .all(after.rowid);
      return { ids: rows.slice(0, 20).map(row => row.id), more: rows.length > 20 };
    }
    let selected;
    if (compare) {
      const { row, proof } = checkSaved(db, id, binding, separate);
      if (row.input !== input || row.binding !== binding || (original && original.binding !== binding)) {
        if (confirm && !original) return { id, status: "conflict" };
        throw new Problem("This ID was saved with different input bytes or another job definition. " +
          "Use the original input file and the worker that saved it.");
      }
      if (confirm) return proof;
      if (resultChecked) {
        if (proof.status !== "succeeded") throw new Problem("The request is still pending.");
        return JSON.parse(row.result);
      }
      if (proof.status === "succeeded") return proof;
      selected = row;
    }
    const get = db.prepare("SELECT * FROM requests WHERE id = ?");
    if (request) {
      // A replay must still recover its receipt when the source has moved.
      let saved = get.get(id);
      if (!saved) {
        if (!newDatabase) checkNewRequest(config);
        db.prepare("INSERT INTO requests(id,binding,input) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING")
          .run(id, binding, input);
        saved = get.get(id);
      }
      if (saved.input !== input || saved.binding !== binding) {
        // Say nothing about the saved input, its definition or whether it finished.
        if (checked) return { id, status: "conflict" };
        throw new Problem("This ID already belongs to another request. Check the saved result first.");
      }
      return receipt(saved);
    }
    if (next || workChecked) {
      const row = selected ?? (id ? get.get(id) :
        db.prepare("SELECT * FROM requests WHERE result IS NULL ORDER BY rowid LIMIT 1").get());
      // A chosen ID is never idle. It is missing, already completed or pending.
      if (id && (!row || row.result !== null)) return receipt(row);
      if (!row) return { status: "idle" };
      // No write lock during calculation. A crash leaves the request pending.
      // Workers can race, so use this only for repeatable calculations.
      // A CLI helper can call process.exit(0) instead of returning a value.
      const earlyExit = (code) => {
        if (code !== 0) return;
        process.exitCode = 1;
        const error = new Problem("The job exited before returning a result.");
        writeSync(2, explain(error, row.id).message + "\n");
      };
      process.once("exit", earlyExit);
      let result;
      try {
        if (row.binding !== binding) throw new Problem("The saved job definition changed.");
        result = await calculate(config, row.input);
      } catch (error) {
        throw explain(error, row.id);
      } finally {
        process.off("exit", earlyExit);
      }
      db.prepare("UPDATE requests SET result = ?, sha256 = ? WHERE id = ? AND result IS NULL AND binding = ? AND input = ?")
        .run(result, digest(result), row.id, row.binding, row.input);
      const saved = get.get(row.id);
      if (!saved || saved.input !== row.input || saved.binding !== row.binding) {
        throw new Problem("The request changed while the calculation ran. Check the original queue.");
      }
      if (saved.result !== result) throw new Problem("Workers returned different results for the same request.");
      return receipt(saved);
    }
    const saved = get.get(id);
    const status = receipt(saved);
    if (action === "status") return status;
    if (status.status !== "succeeded") throw new Problem("The request is still pending.");
    return JSON.parse(saved.result);
  } finally {
    db.close();
  }
}

// The supervisor runs only the selected job. Check the database before
// starting a child, then compare the child's reply with a fresh read.
async function runWithLimit(args, inputFile) {
  const checked = args[0] === "work-checked";
  const [id, limit, ms] = args.slice(checked ? 1 : 2);
  const valid = checked ? args.length === 4 : args.length === 5 && args[1] === "--id";
  if (!valid || !safeId.test(id) ||
      limit !== "--timeout-ms" || !/^[1-9]\d{0,6}$/.test(ms) || Number(ms) > 3_600_000 ||
      !["darwin", "linux"].includes(process.platform)) {
    throw new Problem(checked
      ? "Use work-checked ID --timeout-ms 1-3600000 < original.json on macOS or Linux."
      : "Use work-next --id ID --timeout-ms 1-3600000 on macOS or Linux.");
  }

  // Keep the validated bytes for both read-only checks. The child also checks
  // its own saved row against these bytes and its job.json before importing.
  const original = checked
    ? { binding: JSON.stringify(readConfig()), input: await readInput("work-checked", inputFile) }
    : null;
  const lookup = () => run([checked ? "confirm" : "status", id], original);
  const current = await lookup();
  if (current.status === "succeeded") return current;
  const { runSelected, runSelectedChecked } = await import("./_serve.mjs");
  const reply = checked
    ? await runSelectedChecked(id, Number(ms), original.input)
    : await runSelected(id, Number(ms));
  if (reply.outcome !== "succeeded") {
    const reason = reply.outcome === "timeout"
      ? "The selected job reached its time limit."
      : "Could not confirm the selected job.";
    const advice = checked ? "Use confirm with the same ID and original input" : "Check status for the same ID";
    throw new Problem(reason + " A result might already be saved. " + advice + " before retrying.");
  }
  const saved = await lookup();
  if (!isDeepStrictEqual(saved, reply.receipt)) {
    throw new Problem("The receipt differs from the saved status. Stop and check the original request.");
  }
  return saved;
}

if (import.meta.main) {
  try {
    const runtimeError = workerRuntimeError();
    if (runtimeError) throw new Problem(runtimeError);
    const args = process.argv.slice(2);
    // Remove only a trailing pair. The existing checks below then validate the rest before any read.
    const inputFile = inputFileActions.has(args[0]) && args.at(-2) === "--input-file"
      ? args.splice(-2)[1]
      : undefined;
    if (args[0] === "preview" || args[0] === "check-module") {
      if (args.length !== 1) throw new Problem(args[0] === "preview"
        ? "Use preview < sample.json without other arguments."
        : "Use check-module without other arguments.");
      await preview(args[0], inputFile);
    } else if ((args[0] === "work-next" || args[0] === "work-checked") && args.includes("--timeout-ms")) {
      console.log(JSON.stringify(await runWithLimit(args, inputFile)));
    } else if (args[0] === "serve") {
      // The loop starts this file again with work-next, one child at a time.
      const { serveInstalled } = await import("./_serve.mjs");
      await serveInstalled(args.slice(1));
    } else {
      console.log(JSON.stringify(await run(args, null, inputFile)));
    }
  } catch (error) {
    console.error(error instanceof Problem ? error.message :
      "Could not complete the command. Check the local files, function and saved status before retrying.");
    process.exitCode = 1;
  }
}
