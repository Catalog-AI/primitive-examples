// Trusted local demo. Pipe into Node from /app/invoice-worker; see HTTP.md.
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import { isDeepStrictEqual } from "node:util";
import { handleInvoiceRequest } from "./route.mjs"; // Piped code resolves this from the cwd.

const owner = "compose-http-demo"; // A real app takes this from verified server-side auth.
const job = { id: "http-invoice", cents: [1250, 2599, 4999] };
const statusUrl = `/invoices/${job.id}`;
const body = JSON.stringify(job);
const calls = {
  post: {
    method: "POST", path: "/invoices", body,
    accept: [{ status: 202, location: statusUrl, body: { statusUrl } }],
  },
  confirm: {
    method: "POST", path: "/invoices/requests/confirm", body,
    accept: ["pending", "succeeded"].map((status) => ({
      status: 200, location: statusUrl, body: { statusUrl, status },
    })),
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

class ExerciseError extends Error {}

async function exercise(verb) {
  const stop = new AbortController();
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(name, () => stop.abort());
  const directory = mkdtempSync("first-job/state/http-"); // Random name, mode 0700.
  const server = createServer(bridge);
  try {
    const socket = join(directory, "api.sock");
    server.listen(socket);
    await once(server, "listening");
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]);
    async function checked(name) {
      const call = calls[name];
      const reply = await send(socket, call, signal);
      if (!call.accept.some((expected) => isDeepStrictEqual(reply, expected))) {
        throw new ExerciseError(`unexpected ${name} reply, HTTP ${reply.status}`);
      }
      return reply;
    }
    // Each caller starts fresh. Never trust an ID or a previous caller's receipt alone.
    if (verb === "get") await checked("confirm");
    return await checked(verb);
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
  if (extra.length || !Object.hasOwn(calls, verb)) throw new ExerciseError("use one verb: post, confirm or get");
  console.log(JSON.stringify(await exercise(verb)));
} catch (error) {
  // A malformed response can include invoice data in a parser error.
  console.error("HTTP exercise failed:", error instanceof ExerciseError ? error.message : "request failed");
  process.exitCode = 1;
}
