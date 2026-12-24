// Trusted local demo. Pipe into Node from /app/invoice-worker; see HTTP.md.
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { join, resolve } from "node:path";
import { json } from "node:stream/consumers";
import { isDeepStrictEqual } from "node:util";
import { handleInvoiceRequest } from "./route.mjs"; // Piped code resolves this from the cwd.

const owner = "compose-http-demo"; // A real app takes this from verified server-side auth.
const job = { id: "http-invoice", cents: [1250, 2599, 4999] };
const statusUrl = `/invoices/${job.id}`;
const calls = {
  post: {
    method: "POST", path: "/invoices", body: JSON.stringify(job),
    accept: [{ status: 202, location: statusUrl, body: { statusUrl } }],
  },
  get: {
    method: "GET", path: statusUrl,
    accept: [
      { status: 202, location: undefined, body: { status: "pending" } },
      { status: 200, location: undefined, body: { status: "succeeded", result: { count: 3, total: 8848 } } },
    ],
  },
};

async function bridge(req, res) {
  try {
    const reply = await handleInvoiceRequest(new Request(`http://localhost${req.url}`, {
      method: req.method,
      headers: { "content-type": req.headers["content-type"] ?? "" },
      body: req.method === "POST" ? ReadableStream.from(req) : undefined,
      duplex: "half",
    }), owner);
    const text = await reply.text();
    res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(text);
  } catch {
    res.writeHead(500, { "content-type": "application/json" }).end('{"error":"internal"}');
  }
}

const send = (socketPath, { method, path, body }, signal) => new Promise((done, fail) => {
  const headers = body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {};
  request({ socketPath, method, path, headers, agent: false, signal }, (res) => {
    json(res).then((value) => done({ status: res.statusCode, location: res.headers.location, body: value }), fail);
  }).on("error", fail).end(body);
});

async function exercise(call) {
  const stop = new AbortController();
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(name, () => stop.abort());
  const directory = mkdtempSync(resolve("first-job/state/http-")); // Random name, mode 0700.
  const server = createServer(bridge);
  try {
    const socket = join(directory, "api.sock");
    server.listen(socket);
    await once(server, "listening");
    return await send(socket, call, AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]));
  } finally {
    if (server.listening) {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
    rmSync(directory, { recursive: true, force: true });
  }
}

try {
  const [verb, ...extra] = process.argv.slice(2);
  if (extra.length || !Object.hasOwn(calls, verb)) throw new Error("use exactly one verb: post or get");
  const reply = await exercise(calls[verb]);
  // A missing or unreadable job is a 503, which never matches.
  if (!calls[verb].accept.some((expected) => isDeepStrictEqual(reply, expected))) {
    throw new Error(`unexpected reply, HTTP ${reply.status}`);
  }
  console.log(JSON.stringify(reply));
} catch (error) {
  console.error(`HTTP exercise failed: ${error.message}`);
  process.exitCode = 1;
}
