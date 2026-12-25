import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MCPClient } from "@mastra/mcp";
import { fixture } from "../fixture.ts";
import job from "../risk.ts";

test(
  "Mastra waits for a submitted report through a read-only tool",
  { timeout: 15000 },
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), "stock-mastra-"));
    const local = await fixture();
    try {
      // The app owns the only submission. Mastra only gets a tool to watch it.
      const receipt = await local.jobs.runs.create(job.name, {
        input: { stock: 320 },
        idempotencyKey: randomUUID(),
      });
      assert.equal(receipt.id, local.id);
      assert.equal(receipt.job, job.name);

      const env = {
        DEMO_OWNER: randomUUID(),
        DEMO_RUN: receipt.id,
        DEMO_ORIGIN: local.jobs.baseUrl,
        DEMO_FIXTURE_KEY: local.fixtureKey,
      };
      async function watch(releaseOnRead = false) {
        const client = new MCPClient({
          id: randomUUID(),
          servers: {
            stock: {
              command: process.execPath,
              args: [fileURLToPath(new URL("../restart/server.ts", import.meta.url))],
              cwd,
              env,
              inheritDefaultEnv: false,
              tasks: { maxWaitMs: 6000 },
            },
          },
        });
        try {
          const tools = await client.listTools();
          assert.deepEqual(Object.keys(tools), ["stock_watch_stock"]); // No submit tool.
          const tool = tools.stock_watch_stock;
          assert.ok(tool?.execute);
          const pending = tool.execute({}); // Mastra polls the task internally.
          if (releaseOnRead) {
            // The first poll must reach the provider while the job is still queued.
            const first = await Promise.race([
              local.firstRead.then(() => "poll"),
              pending.then(() => "reply"),
            ]);
            assert.equal(first, "poll");
            local.release();
          }
          return await pending;
        } finally {
          await client.disconnect();
        }
      }

      const report = await watch(true);
      assert.deepEqual(report, {
        runId: receipt.id,
        stock: 320,
        months: 100_000,
        shortages: 26_805,
      });

      // If the app loses that session, a new client recovers the same report.
      assert.deepEqual(await watch(), report);
      assert.equal(local.posts, 1);
    } finally {
      await local.close();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
