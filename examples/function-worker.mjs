// Copied beside job.json by --init --from. Only work-next imports your code.
// Use one trusted local project and a pure function. See the generated README.
import { hash } from "node:crypto";
import { lstatSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parseJobInput } from "./check-job-input.mjs";

const digest = (data) => hash("sha256", data);
const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
class Problem extends Error {}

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

// Only work-next loads the entry. A .ts file can also be valid CommonJS.
export function moduleHint(spec) {
  if (!spec.includes(".ts#")) return "";
  return '\nIf your .ts file uses ESM exports and its nearest package.json sets "type": "commonjs",\n' +
    "use .mts and rerun --init --from with the new path and an unused --name.\n" +
    "Saved requests stay in their original queue.";
}

async function readInput() {
  if (process.stdin.isTTY) throw new Problem("Pipe one JSON input into request.");
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 262144) throw new Problem("Keep the input within 256 KiB.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  try {
    parseJobInput(bytes);
  } catch {
    throw new Problem("Check the original JSON with --check-input before retrying.");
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
    throw new Problem("The entry file changed. Restore the reviewed version to finish this request.");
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

async function calculate(config, row) {
  if (row.binding !== JSON.stringify(config)) throw new Problem("The saved job definition changed.");
  const entry = reviewedEntry(config);
  // The caller explicitly runs work-next. This is normal Node execution with
  // the caller's permissions. Never run a module you don't trust.
  let module;
  try {
    module = await import(pathToFileURL(entry.path).href);
  } catch {
    throw new Problem(
      "Node could not load the job module. Check ESM, dependencies and explicit file extensions. " +
      "Node ignores tsconfig paths and bundler aliases. Check the saved status before retrying." +
      moduleHint(config.spec),
    );
  }
  const fn = module[entry.name];
  if (typeof fn !== "function") throw new Problem("The selected export must be a function.");
  const value = await fn(parseJobInput(Buffer.from(row.input)));
  const result = JSON.stringify(value);
  if (result === undefined || Buffer.byteLength(result) > 262144 ||
      !isDeepStrictEqual(JSON.parse(result), value)) {
    throw new Problem("Return plain JSON within 256 KiB. The request is still pending.");
  }
  return result;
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
  const id = args[next || pending ? 2 : 1];
  const withoutId = args.length === 1 && (next || pending);
  const withId = next || pending ? args.length === 3 && args[1] === (next ? "--id" : "--after") :
    args.length === 2 && ["request", "status", "result"].includes(action);
  if (!withoutId && !(withId && safeId.test(id))) {
    throw new Problem("Use work-next [--id ID], pending [--after ID], request ID < sample.json, status ID, result ID or serve [--timeout-ms N].");
  }
  const config = JSON.parse(readFileSync(new URL("./job.json", import.meta.url), "utf8"));
  const binding = JSON.stringify(config);
  const input = action === "request" ? await readInput() : null;
  const readOnly = action === "status" || action === "result" || pending;
  const path = join(import.meta.dirname, "requests.sqlite");
  if (pending && !statSync(path, { throwIfNoEntry: false })) {
    if (id) throw new Problem("No saved request has this ID.");
    return { ids: [], more: false };
  }
  // Avoid creating even an empty queue when the very first request is stale.
  const newDatabase = action === "request" && !statSync(path, { throwIfNoEntry: false });
  if (newDatabase) checkNewRequest(config);
  const db = new DatabaseSync(path, { readOnly, timeout: 5000 });
  try {
    if (!readOnly) db.exec(`CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY NOT NULL, binding TEXT NOT NULL, input TEXT NOT NULL,
      result TEXT, sha256 TEXT, CHECK ((result IS NULL) = (sha256 IS NULL))
    ) STRICT`);
    if (pending) {
      // Rows are never deleted, so a completed ID still marks its place in the queue.
      const after = id ? db.prepare("SELECT rowid FROM requests WHERE id = ?").get(id) : { rowid: 0 };
      if (!after) throw new Problem("No saved request has this ID.");
      const rows = db.prepare("SELECT id FROM requests WHERE result IS NULL AND rowid > ? ORDER BY rowid LIMIT 21")
        .all(after.rowid);
      return { ids: rows.slice(0, 20).map(row => row.id), more: rows.length > 20 };
    }
    const get = db.prepare("SELECT * FROM requests WHERE id = ?");
    if (action === "request") {
      // A replay must still recover its receipt when the source has moved.
      let saved = get.get(id);
      if (!saved) {
        if (!newDatabase) checkNewRequest(config);
        db.prepare("INSERT INTO requests(id,binding,input) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING")
          .run(id, binding, input);
        saved = get.get(id);
      }
      if (saved.input !== input || saved.binding !== binding) {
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
      let result;
      try {
        result = await calculate(config, row);
      } catch (error) {
        throw explain(error, row.id);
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
    const args = process.argv.slice(2);
    if (args[0] === "serve") {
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
