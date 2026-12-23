// Copied beside job.json by --init --from. Only work-next imports your code.
// Use one trusted local project and a pure function. See the generated README.
import { hash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parseJobInput } from "./check-job-input.mjs";

const digest = (data) => hash("sha256", data);
class Problem extends Error {}

// Resolve a project-relative entry without importing it or following a symlink.
// This pins only the entry file. Its dependencies still belong to your app.
function locate(root, spec) {
  const [file, name, ...extra] = spec.split("#");
  if (extra.length || !name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ||
      !file.startsWith("./") || !/\.(?:mjs|ts)$/.test(file) || file.endsWith(".d.ts")) {
    throw new Problem("Use ./path/to/file.ts#exportName or ./path/to/file.mjs#exportName.");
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

async function calculate(config, row) {
  if (row.binding !== JSON.stringify(config)) throw new Problem("The saved job definition changed.");
  const entry = locate(dirname(import.meta.dirname), config.spec);
  if (entry.sha256 !== config.sha256) {
    throw new Problem("The entry file changed. Restore the reviewed version to finish this request.");
  }
  // The caller explicitly runs work-next. This is normal Node execution with
  // the caller's permissions. Never run a module you don't trust.
  let module;
  try {
    module = await import(pathToFileURL(entry.path).href);
  } catch {
    throw new Problem(
      "Node could not load the job module. Check ESM, dependencies and explicit file extensions. " +
      "Node ignores tsconfig paths and bundler aliases. Check the saved status before retrying.",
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

async function run(args) {
  const [action, id] = args;
  if (action === "work-next" ? args.length !== 1 :
      !["request", "status", "result"].includes(action) || args.length !== 2 ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
    throw new Problem("Use work-next, request ID < sample.json, status ID or result ID.");
  }
  const config = JSON.parse(readFileSync(new URL("./job.json", import.meta.url), "utf8"));
  const binding = JSON.stringify(config);
  const input = action === "request" ? await readInput() : null;
  const readOnly = action === "status" || action === "result";
  const path = join(import.meta.dirname, "requests.sqlite");
  const db = new DatabaseSync(path, { readOnly, timeout: 5000 });
  try {
    if (!readOnly) db.exec(`CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY NOT NULL, binding TEXT NOT NULL, input TEXT NOT NULL,
      result TEXT, sha256 TEXT, CHECK ((result IS NULL) = (sha256 IS NULL))
    ) STRICT`);
    const get = db.prepare("SELECT * FROM requests WHERE id = ?");
    if (action === "request") {
      db.prepare("INSERT INTO requests(id,binding,input) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING")
        .run(id, binding, input);
      const saved = get.get(id);
      if (saved.input !== input || saved.binding !== binding) {
        throw new Problem("This ID already belongs to another request. Check the saved result first.");
      }
      return receipt(saved);
    }
    if (action === "work-next") {
      const row = db.prepare("SELECT * FROM requests WHERE result IS NULL ORDER BY rowid LIMIT 1").get();
      if (!row) return { status: "idle" };
      // No write lock during calculation. A crash leaves the request pending.
      // Workers can race, so use this only for repeatable calculations.
      const result = await calculate(config, row);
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
    console.log(JSON.stringify(await run(process.argv.slice(2))));
  } catch (error) {
    console.error(error instanceof Problem ? error.message :
      "Could not complete the command. Check the local files, function and saved status before retrying.");
    process.exitCode = 1;
  }
}
