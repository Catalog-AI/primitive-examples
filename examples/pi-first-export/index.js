import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));

export default function firstExport(pi) {
  pi.registerCommand("first-export", {
    description: "Create a local SQLite worker and replay a synthetic CSV export",
    async handler(args, ctx) {
      if (!ctx.hasUI || ctx.mode !== "tui") throw new Error("Use /first-export in the Pi terminal.");
      if (args.trim()) return ctx.ui.notify("Usage: /first-export", "warning");
      if (ctx.isProjectTrusted?.() !== true) {
        return ctx.ui.notify("Use a private project you trust in Pi.", "warning");
      }
      const [major, minor] = process.versions.node.split(".").map(Number);
      if (major !== 24 || minor < 20 || process.versions.bun || process.getBuiltinModule("node:sea").isSea()) {
        return ctx.ui.notify("Run the npm version of Pi on Node 24.20+ (24.x).", "error");
      }

      const { cwd, signal } = ctx;
      if (signal?.aborted) return;
      const dir = join(cwd, "first-export");
      const yes = await ctx.ui.confirm("Create a CSV worker?",
        `Create ${dir}, save a synthetic request, process it and retry it with Node. The CSV stays in SQLite.`,
        { signal });
      if (yes !== true || signal?.aborted) return;

      const changed = () => cwd !== ctx.cwd || ctx.isProjectTrusted() !== true;
      if (changed()) return ctx.ui.notify("Project or trust changed. Nothing created.", "warning");

      async function node(at, ...argv) {
        signal?.throwIfAborted();
        if (changed()) throw new Error("Project changed");
        return run(process.execPath, argv, { cwd: at, env: {}, signal, timeout: 30_000, maxBuffer: 65_536 });
      }
      async function worker(...argv) {
        return JSON.parse((await node(dir, "worker.mjs", ...argv)).stdout);
      }

      let created = false;
      try {
        // The CLI creates the directory exclusively. Never execute a pre-existing worker.
        await node(cwd, cli, "--init");
        created = true;
        const request = { id: "november", month: "2026-11" };
        assert.deepEqual(await worker("request", request.id, request.month), { ...request, status: "pending" });
        const result = await worker("work-next");
        assert.deepEqual(result, {
          ...request, status: "succeeded", rows: 100_000, bytes: 2_377_880,
          sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
        });
        assert.deepEqual(await worker("work", request.id), result);
        assert.deepEqual(await worker("work-next"), { status: "idle" });
        ctx.ui.notify("first-export: 100000 rows. Retry returned the same SHA-256. Queue idle.\n" +
          "Inspect with cd first-export && node worker.mjs status november", "info");
      } catch {
        if (signal?.aborted) return ctx.ui.notify("Stopped. Inspect first-export before retrying.", "warning");
        ctx.ui.notify(created
          ? "Could not verify the export. Check first-export/README.md."
          : "Could not create first-export. Use a fresh private directory.", "error");
      }
    },
  });
}
