// Copied beside job.json by --init --from. Only preview and work-next import your code.
// Use one trusted local project and a pure function. See the generated README.
import { hash } from "node:crypto";
import { lstatSync, readFileSync, statSync, writeSync } from "node:fs";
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

// Resolve a project-relative entry without importing it or following a symlink.
// This pins only the entry file. Its dependencies still belong to your app.
function locate(root, spec) {
  const [file, name, ...extra] = spec.split("#");
  if (extra.length || !name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ||
      !file.startsWith("./") || !/\.(?:mjs|m?ts)$/.test(file) || /\.d\.m?ts$/.test(file)) {
    throw new Problem("Use ./path/to/file.ts#exportName, or the same form with .mts or .mjs.");
  }
  let path = root;
  for (const part of file.slice(2).split("/")) {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_. -]*$/.test(part) || /[. ]$/.test(part) || part === "node_modules") {
      throw new Problem("Choose a file in this app using a relative path with simple names.");
    }
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Problem("Choose an entry without symbolic links.");
  }
  if (!lstatSync(path).isFile()) throw new Problem("Choose a regular file.");
  return { path, name, sha256: digest(readFileSync(path)) };
}

export function describeJob(root, spec) {
  return { spec, sha256: locate(root, spec).sha256 };
}

// Only preview and work-next load the entry. A .ts file can also be valid CommonJS.
export function moduleHint(spec) {
  if (!spec.includes(".ts#")) return "";
  return '\nIf your .ts file uses ESM exports and its nearest package.json sets "type": "commonjs",\n' +
    "use .mts and rerun --init --from with the new path and an unused --name.\n" +
    "Saved requests stay in their original queue.";
}

function readConfig() {
  return JSON.parse(readFileSync(new URL("./job.json", import.meta.url), "utf8"));
}

async function readInput(action) {
  if (process.stdin.isTTY) throw new Problem(`Pipe one JSON input into ${action}.`);
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 262144) throw new Problem("Keep the input within 256 KiB.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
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
      "with --init --from FILE#EXPORT --name LABEL.",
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
      "Restore it or initialize a separate worker with --init --from FILE#EXPORT --name LABEL.",
    );
  }
}

async function calculate(config, input) {
  const entry = reviewedEntry(config);
  // The caller explicitly runs preview or work-next. This is normal Node execution
  // with the caller's permissions. Never run a module you don't trust.
  let module;
  try {
    module = await import(pathToFileURL(entry.path).href);
  } catch {
    const reason =
      "Node could not load the job module. Check ESM, dependencies and explicit file extensions. " +
      "Node ignores tsconfig paths and bundler aliases.";
    const hint = moduleHint(config.spec);
    throw new Problem(`${reason} Check the saved status before retrying.${hint}`, reason + hint);
  }
  const fn = module[entry.name];
  if (typeof fn !== "function") throw new Problem("The selected export must be a function.");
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

// Only the explicit preview command uses these process handlers. A valid
// sample and an unchanged entry are required before importing app code.
async function preview() {
  const input = await readInput("preview");
  const report = (reason) => writeSync(2, `${reason}\nPreview saved no request.\n`);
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
    result = await calculate(readConfig(), input);
  } catch (error) {
    stop(error instanceof Problem ? error.previewMessage :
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

async function run(args) {
  const action = args[0];
  const next = action === "work-next";
  const pending = action === "pending";
  const summary = action === "summary";
  // requestJobChecked uses this action. It saves exactly like request, but reports
  // a mismatch as JSON with exit code 0 so the client never has to read stderr.
  const checked = action === "request-checked";
  const request = checked || action === "request";
  const id = args[next || pending ? 2 : 1];
  const withoutId = args.length === 1 && (next || pending || summary);
  const withId = next || pending ? args.length === 3 && args[1] === (next ? "--id" : "--after") :
    args.length === 2 && (request || action === "status" || action === "result");
  if (!withoutId && !(withId && safeId.test(id))) {
    throw new Problem("Use preview < sample.json (runs your code), work-next [--id ID], pending [--after ID], summary, request ID < sample.json, status ID, result ID or serve [--timeout-ms N].");
  }
  const config = summary ? null : readConfig();
  const binding = JSON.stringify(config);
  const input = request ? await readInput(action) : null;
  const readOnly = action === "status" || action === "result" || pending || summary;
  const path = join(import.meta.dirname, "requests.sqlite");
  if ((pending || summary) && !statSync(path, { throwIfNoEntry: false })) {
    if (summary) throw new Problem("No queue exists for this worker. Save a request first.");
    if (id) throw new Problem("No saved request has this ID.");
    return { ids: [], more: false };
  }
  // Avoid creating even an empty queue when the very first request is stale.
  const newDatabase = request && !statSync(path, { throwIfNoEntry: false });
  if (newDatabase) checkNewRequest(config);
  const db = new DatabaseSync(path, { readOnly, timeout: 5000 });
  try {
    if (!readOnly) db.exec(`CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY NOT NULL, binding TEXT NOT NULL, input TEXT NOT NULL,
      result TEXT, sha256 TEXT, CHECK ((result IS NULL) = (sha256 IS NULL))
    ) STRICT`);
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
    if (next) {
      const row = id ? get.get(id) :
        db.prepare("SELECT * FROM requests WHERE result IS NULL ORDER BY rowid LIMIT 1").get();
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
      db.prepare("UPDATE requests SET result = ?, sha256 = ? WHERE id = ? AND result IS NULL")
        .run(result, digest(result), row.id);
      const saved = get.get(row.id);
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

if (import.meta.main) {
  try {
    const runtimeError = workerRuntimeError();
    if (runtimeError) throw new Problem(runtimeError);
    const args = process.argv.slice(2);
    if (args[0] === "preview") {
      if (args.length !== 1) throw new Problem("Use preview < sample.json without other arguments.");
      await preview();
    } else if (args[0] === "serve") {
      // The loop starts this file again with work-next, one child at a time.
      const { serveInstalled } = await import("./_serve.mjs");
      await serveInstalled(args.slice(1));
    } else {
      console.log(JSON.stringify(await run(args)));
    }
  } catch (error) {
    console.error(error instanceof Problem ? error.message :
      "Could not complete the command. Check the local files, function and saved status before retrying.");
    process.exitCode = 1;
  }
}
