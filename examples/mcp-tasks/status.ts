import { isUtf8 } from "node:buffer";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { readJobStatusChecked } from "./first-job/client.mjs";

// The launch directory must not affect which files or queue are used.
process.chdir(import.meta.dirname);

const status = z.enum(["pending", "succeeded", "conflict", "unknown"]);

async function readApproved(name: string, limit: number) {
  // Reject symlinks, and do not hang on a FIFO.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const path = new URL(name, import.meta.url);
  if (!(await lstat(path)).isFile()) throw new Error("Not a regular file");
  const file = await open(path, flags);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) throw new Error("Not an acceptable file");
    // The spare byte catches a file that grew after stat.
    const buffer = Buffer.alloc(info.size + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== info.size) throw new Error("File changed while reading");
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

async function load() {
  try {
    const key = await readApproved("approved-id.txt", 66);
    const input = await readApproved("approved-input.json", 262_144);
    const id = key.toString().replace(/\r?\n$/, "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) || !isUtf8(input)) return undefined;
    JSON.parse(input.toString());
    return { key, id, input };
  } catch {
    return undefined;
  }
}

let approved = await load();

// If a check detects a change, stop returning status until the server restarts.
async function stillApproved() {
  const now = await load();
  if (!approved || !now || !now.key.equals(approved.key) || !now.input.equals(approved.input)) {
    approved = undefined;
  }
  return approved;
}

async function check(): Promise<z.infer<typeof status>> {
  try {
    const request = await stillApproved();
    if (!request) return "unknown";
    const saved = await readJobStatusChecked(request.id, request.input);
    if (!(await stillApproved())) return "unknown";
    if (saved.ok) return saved.receipt.status;
    return saved.outcome === "conflict" ? "conflict" : "unknown";
  } catch {
    // Error messages can contain paths or job details.
    return "unknown";
  }
}

serveStdio(() => {
  const server = new McpServer({ name: "job-status", version: "1.0.0" });
  server.registerTool(
    "check_job",
    {
      description:
        "Check whether the operator's approved job finished. Cannot submit or run jobs. Unknown does not mean the job was never saved. On conflict or unknown, stop and ask the operator.",
      inputSchema: z.strictObject({}),
      outputSchema: z.strictObject({ status }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async () => {
      const value = { status: await check() };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(value) }],
        structuredContent: value,
      };
    },
  );
  return server;
});
