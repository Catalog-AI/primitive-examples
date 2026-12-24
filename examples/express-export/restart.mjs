// Stop Express after it saves an export, finish the work, then restart it.
// Run `node restart.mjs` after `npm ci --ignore-scripts`. Everything is local.
import assert from "node:assert/strict";
import { resumeExport } from "./poll.mjs";
import { spawn } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

const month = "2026-11";
const expected = {
  status: "succeeded", month, rows: 100_000, bytes: 2_377_880,
  sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
};
const children = [];
const stop = new AbortController();
function killAll() {
  for (const { child } of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}
stop.signal.addEventListener("abort", killAll);
setTimeout(() => stop.abort(Error("Timed out after 30 seconds")), 30_000).unref();
const interrupt = (name) => stop.abort(Error(`Interrupted by ${name}`));
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(name, interrupt);

// Each call is a separate Node process with an empty environment and no shell.
function start(cwd, ...args) {
  stop.signal.throwIfAborted();
  const child = spawn(process.execPath, args, { cwd, env: {}, stdio: ["ignore", "pipe", "inherit"] });
  children.push({ child, exited: once(child, "close") });
  return children.at(-1);
}

async function run(cwd, ...args) {
  const { child, exited } = start(cwd, ...args);
  const [output, [code, signal]] = await Promise.all([text(child.stdout), exited]);
  assert.equal(code, 0, `${args.join(" ")} ended with ${signal ?? `exit code ${code}`}`);
  return { pid: child.pid, output };
}

async function startServer(cwd) {
  const { child, exited } = start(cwd, fileURLToPath(new URL("server.mjs", import.meta.url)));
  const [line] = await Promise.race([
    once(createInterface({ input: child.stdout }), "line"),
    exited.then(() => { throw Error("The server exited before printing its URL"); }),
  ]);
  const url = /^export URL=(http:\/\/127\.0\.0\.1:\d{1,5}\/exports\/november)$/.exec(line)?.[1];
  assert(url, `Unexpected server output: ${line}`);
  return { child, exited, url };
}

async function stopServer({ child, exited }) {
  child.kill("SIGTERM");
  const [code, signal] = await exited;
  assert.equal(signal, "SIGTERM", `The server ended with ${signal ?? `exit code ${code}`}, not SIGTERM`);
}

async function request(url, status, options = {}) {
  const response = await fetch(url, { ...options, redirect: "error", signal: stop.signal });
  assert.equal(response.status, status, `Expected HTTP ${status}, got ${response.status} from ${url}`);
  return response;
}

// The browser resolves paths against the page origin. In Node use this listener.
function resume(server) {
  return resumeExport({
    key: "november", month, maxPolls: 1, signal: stop.signal,
    fetch(path, options) {
      assert.equal(options.method, "GET");
      const url = new URL(path, server.url);
      assert.equal(url.href, server.url);
      return fetch(url, options);
    },
  });
}

const root = mkdtempSync(join(tmpdir(), "express-restart-"));
try {
  const cli = import.meta.resolve("@primitivesystemsdev/first-worker/examples/first-worker.mjs");
  await run(root, fileURLToPath(cli), "--init");
  const dir = join(root, "first-export");
  const databaseHash = () => hash("sha256", readFileSync(join(dir, "first-export.sqlite")));
  console.log("Created    a fresh starter in a new temporary directory");
  const first = await startServer(root);
  const page = await request(new URL("/", first.url), 200);
  assert.match(await page.text(), /<form aria-label="Monthly CSV">/);
  for (const file of ["export-button.mjs", "poll.mjs"]) {
    const script = await request(new URL(`/${file}`, first.url), 200);
    assert.match(script.headers.get("content-type"), /javascript/);
    assert.equal(await script.text(), readFileSync(new URL(file, import.meta.url), "utf8"));
  }
  // Simply loading the page leaves the request unsaved.
  await (await request(first.url, 404)).body.cancel();
  const saved = await request(first.url, 202, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }),
  });
  assert.equal(saved.headers.get("location"), "/exports/november");
  assert.deepEqual(await saved.json(), { status: "pending", month });
  console.log(`Saved      server pid ${first.child.pid} returned HTTP 202, pending`);
  assert.deepEqual(await resume(first), { status: "pending", reason: "budget-elapsed" });
  await stopServer(first);
  console.log(`Stopped    server pid ${first.child.pid} exited on SIGTERM`);

  const summary = async () => JSON.parse((await run(dir, "worker.mjs", "summary")).output);
  const pending = databaseHash();
  assert.deepEqual(await summary(), { pending: 1, completed: 0 });
  assert.equal(databaseHash(), pending, "Checking queue counts changed the pending export");
  const worker = await run(root, fileURLToPath(new URL("finish-november.mjs", import.meta.url)));
  assert.partialDeepStrictEqual(JSON.parse(worker.output), expected);
  const finished = databaseHash();
  assert.deepEqual(await summary(), { pending: 0, completed: 1 });
  console.log(`Finished   worker pid ${worker.pid} saved ${expected.rows} rows with the server stopped`);

  const second = await startServer(root);
  const recovered = await resume(second);
  assert.deepEqual(recovered, { ...expected, status: "ready", href: "/exports/november/file" });
  console.log(`Recovered  server pid ${second.child.pid} found the same key with GET, no second PUT`);
  const csv = await (await request(new URL(recovered.href, second.url), 200)).bytes();
  const download = { bytes: csv.length, sha256: hash("sha256", csv) };
  assert.partialDeepStrictEqual(expected, download, `Download mismatch: ${JSON.stringify(download)}`);
  console.log(`Verified   ${download.bytes} downloaded bytes, SHA-256 ${download.sha256}`);
  await stopServer(second);
  assert.deepEqual(JSON.parse((await run(dir, "worker.mjs", "work-next")).output), { status: "idle" });
  assert.equal(databaseHash(), finished, "The database changed after the worker finished");
  console.log("Idle       nothing left to pick up, database file unchanged since the worker finished");
} catch (error) {
  const reason = stop.signal.aborted ? stop.signal.reason : error;
  console.error(`Failed: ${reason.message}${reason.cause ? ` (${reason.cause.message})` : ""}`);
  if (reason.code === "ERR_MODULE_NOT_FOUND") console.error("Run npm ci --ignore-scripts first.");
  process.exitCode = 1;
} finally {
  killAll();
  await Promise.allSettled(children.map(({ exited }) => exited));
  rmSync(root, { recursive: true, force: true });
}
