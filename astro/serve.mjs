import { createServer } from "node:http";
import { once } from "node:events";
import { handler } from "./dist/server/entry.mjs";
import { fixture } from "./fixture.mjs";

// Loopback only. The caller supplies the server-side service, never a form.
export async function serve(jobs, port = 0) {
  const server = createServer((req, res) => {
    const host = "127.0.0.1:" + server.address().port;
    if (req.headers.host !== host || (req.method !== "GET" &&
        (req.method !== "POST" || req.headers.origin !== "http://" + host))) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    handler(req, res, () => res.writeHead(404).end(), { jobs });
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}

if (import.meta.main) {
  const local = await fixture();
  const app = await serve(local.jobs);
  console.log("Open http://127.0.0.1:" + app.address().port + "/ for a local link review.");
}
