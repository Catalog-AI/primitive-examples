// See a real NGINX 504 after the job was saved, then check without resubmitting.
// Run from the examples checkout on macOS or Linux:
//   node examples/invoice-http/nginx.mjs /absolute/path/to/nginx
// Uses private UNIX sockets and files in a fresh temporary directory, removed at the end.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { buffer, text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const [nginx, ...extra] = process.argv.slice(2);
if (!nginx || !isAbsolute(nginx) || extra.length || !["darwin", "linux"].includes(process.platform)) {
  console.error("Usage (macOS or Linux): node examples/invoice-http/nginx.mjs /absolute/path/to/nginx");
  process.exit(2);
}

const confirmPath = "/invoices/requests/confirm";
const statusUrl = "/invoices/november";
const invoice = Buffer.from('{"id":"november","cents":[50,75,125]}');
const changed = Buffer.from('{"id":"november","cents":[7]}');

// Keep the generated config literal and within the OS limit for UNIX sockets.
const parent = tmpdir();
assert.ok(/^\/[a-zA-Z0-9_.\/-]+$/.test(parent) && parent.length <= 75,
  "Use a short absolute TMPDIR without spaces, for example /tmp.");
assert.ok(process.getuid() !== 0, "Run as an ordinary user.");

// A signal or the overall limit ends the current wait. Cleanup still runs.
const stop = new AbortController();
const { signal } = stop;
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(name, () => stop.abort(new Error(`Stopped by ${name}.`)));
}
const dir = mkdtempSync(join(parent, "job-"));
const limit = setTimeout(() => stop.abort(new Error("Stopped after 90 seconds.")), 90_000);
const file = (name) => join(dir, name);
const options = { env: {}, timeout: 30_000, encoding: "utf8" };
const worker = (action) => JSON.parse(execFileSync(process.execPath,
  ["first-job/worker.mjs", action], { ...options, cwd: file("invoice-worker") }));

let handleInvoiceRequest;
let hide202 = true;
let savedBefore504 = false;
const received = [];

// The app behind NGINX. While hide202 is on, it saves the job but never replies.
const app = createServer(async (req, res) => {
  try {
    const body = await buffer(req);
    if (req.method === "POST") received.push([req.url, body]);
    const reply = await handleInvoiceRequest(new Request(new URL(req.url, "http://localhost"), {
      method: req.method,
      headers: { "content-type": req.headers["content-type"] ?? "" },
      body: req.method === "POST" ? body : undefined,
    }), "demo-owner"); // A real app takes the owner from server-side auth.
    const json = await reply.text();
    if (hide202 && reply.status === 202) {
      savedBefore504 = !res.destroyed; // NGINX is still waiting on this connection.
      return; // NGINX closes the connection when proxy_read_timeout expires.
    }
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(json);
  } catch (error) {
    console.error(error);
    res.destroy();
  }
});

// Every client request goes through NGINX.
async function send(method, path, body) {
  const req = request({
    socketPath: file("nginx.sock"), agent: false, signal, method, path,
    headers: body ? { "content-type": "application/json", "content-length": body.length } : {},
  });
  req.on("error", () => {}); // The awaits below report failures, including a late abort.
  const incoming = once(req, "response");
  req.end(body);
  const [res] = await incoming;
  return { status: res.statusCode, headers: res.headers, body: await text(res) };
}

async function expectResult() {
  const reply = await send("GET", statusUrl);
  assert.equal(reply.status, 200);
  assert.deepEqual(JSON.parse(reply.body), { status: "succeeded", result: { count: 3, total: 250 } });
}

// Packaged builds can default to system temp paths, so override each one compiled in.
function config(build) {
  const temp = ["fastcgi", "uwsgi", "scgi"]
    .filter((name) => !build.includes(`--without-http_${name}_module`))
    .map((name) => `${name}_temp_path ${name}_temp;`).join(" ");
  return `
daemon off;
master_process off;
pid nginx.pid;
lock_file nginx.lock;
error_log stderr error;
events {}
http {
  access_log off;
  keepalive_timeout 0;
  client_body_temp_path client_temp;
  proxy_temp_path proxy_temp;
  ${temp}
  server {
    listen unix:${file("nginx.sock")};
    location / {
      proxy_pass http://unix:${file("app.sock")};
      proxy_set_header Connection close;
      proxy_redirect off;
      proxy_next_upstream off;
      proxy_read_timeout 10s; # Ample time for the local save.
    }
  }
}
`;
}

let child;
let exited;
const isRunning = () => child?.exitCode === null && !child.signalCode;
process.once("exit", () => {
  if (isRunning()) child.kill("SIGKILL");
});

try {
  const about = spawnSync(nginx, ["-V"], { ...options, cwd: dir });
  if (about.error) throw about.error;
  const version = /nginx version: (\S+)/.exec(about.stderr)?.[1];
  assert.ok(about.status === 0 && version, "That executable did not identify itself as NGINX.");

  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  execFileSync(process.execPath, [cli, "--init", "--example"], { ...options, cwd: dir });
  ({ handleInvoiceRequest } = await import(pathToFileURL(file("invoice-worker/route.mjs"))));
  app.listen(file("app.sock"));
  await once(app, "listening");

  writeFileSync(file("nginx.conf"), config(about.stderr));
  const log = openSync(file("nginx.log"), "w");
  child = spawn(nginx, ["-p", dir, "-c", file("nginx.conf"), "-e", "stderr"],
    { cwd: dir, env: {}, stdio: ["ignore", "ignore", log] });
  closeSync(log);
  let running = true;
  exited = new Promise((resolve) => {
    for (const event of ["exit", "error"]) child.once(event, () => { running = false; resolve(); });
  });
  // NGINX writes its pid file after it opens the listening socket.
  for (let tries = 0; !existsSync(file("nginx.pid")); tries++) {
    assert.ok(running, "NGINX exited during startup.");
    assert.ok(tries < 200, "NGINX did not start in time.");
    await sleep(50, undefined, { signal });
  }

  console.log(`${version} is running. The app will save the job and withhold its 202.`);
  console.log("Waiting for the 10-second proxy read timeout...");
  const timedOut = await send("POST", "/invoices", invoice);
  assert.equal(timedOut.status, 504);
  assert.ok(savedBefore504, "The app did not confirm the save before the 504.");
  assert.ok(timedOut.headers.server?.startsWith(version), "The 504 did not come from NGINX.");
  const reason = /upstream timed out .*? while reading response header from upstream/
    .exec(readFileSync(file("nginx.log"), "utf8"))?.[0];
  assert.ok(reason, "NGINX did not log the upstream timeout.");
  assert.deepEqual(received, [["/invoices", invoice]]);
  const saved = worker("pending");
  assert.equal(saved.ids.length, 1);
  assert.equal(saved.more, false);
  console.log(`1. POST returned 504 from NGINX. One job was already saved.\n   ${reason}`);

  hide202 = false; // The app replies normally from here on.
  const check = await send("POST", confirmPath, invoice);
  assert.equal(check.status, 200);
  assert.equal(check.headers.location, statusUrl);
  assert.deepEqual(JSON.parse(check.body), { statusUrl, status: "pending" });
  assert.deepEqual(worker("pending"), saved);
  console.log("2. Confirmation returned 200. The original job is pending.");

  assert.equal(worker("work-next").status, "succeeded");
  await expectResult();
  console.log("3. A separate worker ran the job. GET returned 200 with a total of 250 cents.");

  const conflict = await send("POST", confirmPath, changed);
  assert.equal(conflict.status, 409);
  assert.deepEqual(received, [
    ["/invoices", invoice], [confirmPath, invoice], [confirmPath, changed],
  ]);
  assert.deepEqual(JSON.parse(conflict.body), { error: "id_conflict" });
  console.log("4. Changed amounts returned 409. Stopped without reading the result.");

  assert.equal(worker("work-next").status, "idle");
  console.log("5. The worker is idle. One job, one result.");
} catch (error) {
  process.exitCode = 1;
  console.error(signal.aborted ? signal.reason.message : error);
  if (child) console.error(`NGINX log:\n${readFileSync(file("nginx.log"), "utf8") || "(empty)"}`);
} finally {
  clearTimeout(limit);
  if (isRunning()) {
    child.kill("SIGTERM");
    const force = setTimeout(() => { if (isRunning()) child.kill("SIGKILL"); }, 5_000);
    await exited;
    clearTimeout(force);
  }
  const closed = new Promise((resolve) => app.close(resolve));
  app.closeAllConnections();
  await closed;
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
