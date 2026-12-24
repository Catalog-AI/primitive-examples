// One trusted app and one fixed, synthetic invoice. Never accept amounts or owners over HTTP.
import { execFileSync } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readJobResult, readJobStatusChecked, requestJobChecked } from "../../../invoice-worker/first-job/client.mjs";

const root = new URL("../../../invoice-worker/first-job/", import.meta.url);
const job = JSON.parse(readFileSync(new URL("job.json", root), "utf8"));
if (job.state !== "separate" || job.spec !== "./report.mts#buildReport") {
  throw new Error("Use the invoice example generated with --separate-state.");
}

const id = "render-invoice-1";
const input = Buffer.from("[50,75,125]");
const confirm = () => readJobStatusChecked(id, input);

export function invoiceServer(key) {
  if (!key || key.length < 32) throw new Error("Set the generated INVOICE_SAMPLE_KEY.");
  const expected = Buffer.from(`Bearer ${key}`);
  return createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    req.resume();
    const auth = Buffer.from(req.headers.authorization ?? "");
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      return reply(401, { error: "unauthorized" });
    }
    if (req.url !== "/sample") return reply(404, { error: "not_found" });
    if (req.method !== "POST" && req.method !== "GET") return reply(405, { error: "method" });
    if (req.headers["transfer-encoding"] || Number(req.headers["content-length"] ?? 0) !== 0) {
      return reply(400, { error: "unexpected_body" });
    }

    try {
      const saved = await (req.method === "POST" ? requestJobChecked(id, input) : confirm());
      if (!saved.ok && saved.outcome === "conflict") return reply(409, { error: "conflict" });
      if (!saved.ok) return reply(503, { error: "unknown" });
      if (saved.receipt.status === "pending") return reply(202, { status: "pending" });
      const result = await readJobResult(saved.receipt);
      if (result.ok && result.value?.count === 3 && result.value?.total === 250) {
        const { count, total } = result.value;
        return reply(200, { status: "succeeded", count, total });
      }
    } catch {
      // Never return filesystem errors or request data.
    }
    return reply(503, { error: "unknown" });
  });
}

function worker(...args) {
  execFileSync(process.execPath, [fileURLToPath(new URL("worker.mjs", root)), ...args], {
    env: {}, stdio: "inherit",
  });
}

if (import.meta.main) {
  if (process.env.RENDER_SERVICE_TYPE !== "pserv") throw new Error("Use a Render private service.");
  switch (process.argv[2]) {
    case "start":
      invoiceServer(process.env.INVOICE_SAMPLE_KEY).listen(10000, "0.0.0.0");
      break;
    case "prepare": {
      // The build directory includes .gitignore. A new mounted disk hides it.
      const files = readdirSync(new URL("state/", root));
      if (files.some(name => name !== "lost+found")) {
        throw new Error("Expected a new empty disk. Check the mount and any existing queue.");
      }
      worker("prepare-state");
      break;
    }
    case "work": {
      const saved = await confirm();
      if (!saved.ok) throw new Error("Cannot confirm this invoice. Check the original disk and request.");
      worker("work-next", "--id", saved.receipt.id);
      break;
    }
    default:
      throw new Error("Choose start, prepare or work.");
  }
}
