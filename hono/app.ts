import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Jobs, JobsError } from "@primitivesystemsdev/sdk";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import job, { input, result } from "./jobs/capacity.ts";

type Options = {
  db: DatabaseSync;
  authenticate: (request: Request) => Promise<string | null>;
  apiKey: string;
  baseUrl: string;
  target: string; // Stable project, environment and calculation revision.
};
type Intent = { perMinute: number; target: string; key: string; run: string | null };
const runId = z.string().regex(/^run_[a-f0-9]{32}$/);

const nonSuccess = new Set([
  "queued", "starting", "running", "retry_wait", "cancel_requested",
  "failed", "cancelled", "timed_out",
]);

export function capacityApi({ db, authenticate, apiKey, baseUrl, target }: Options) {
  if (!target || !baseUrl || !apiKey) throw new Error("Configure a target, origin and server key");
  const jobs = new Jobs({ apiKey, baseUrl, retries: 0, timeoutMs: 5000 });
  const scope = JSON.stringify([jobs.baseUrl, target]);
  db.exec(`CREATE TABLE IF NOT EXISTS capacity (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, perMinute INTEGER NOT NULL,
    target TEXT NOT NULL, key TEXT NOT NULL UNIQUE, run TEXT UNIQUE
  )`);
  const reserve = db.prepare(
    "INSERT INTO capacity (id, owner, perMinute, target, key) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
  );
  const find = db.prepare("SELECT * FROM capacity WHERE id = ? AND owner = ?");
  const save = db.prepare("UPDATE capacity SET run = ? WHERE id = ? AND owner = ? AND run IS NULL");
  const owned = (id: string, owner: string) => find.get(id, owner) as Intent | undefined;

  const app = new Hono<{ Variables: { owner: string } }>();
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    const user = await authenticate(c.req.raw);
    if (!user) return c.json({ error: "Sign in" }, 401);
    c.set("owner", user);
    await next();
  });

  const limit = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ error: "Input too large" }, 413),
  });
  app.post("/:id", limit, async (c) => {
    const id = c.req.param("id");
    const owner = c.get("owner");
    const parsed = input.safeParse(await c.req.json().catch(() => null));
    if (!z.uuid().safeParse(id).success || !parsed.success)
      return c.json({ error: "Expected a UUID and integer perMinute from 1 to 100" }, 400);

    // Commit intent before the first network call. Racing submissions share the saved key.
    reserve.run(id, owner, parsed.data.perMinute, scope, randomUUID());
    const row = owned(id, owner);
    if (!row) return c.json({ error: "Not found" }, 404);
    if (row.target !== scope || row.perMinute !== parsed.data.perMinute)
      return c.json({ error: "Changed input or target" }, 409);
    if (row.run) return c.json({ id, run: row.run }, 200);

    const receipt = await jobs.runs.create(job.name, {
      input: { perMinute: row.perMinute },
      idempotencyKey: row.key,
    });
    if (receipt.job !== job.name || !runId.safeParse(receipt.id).success)
      return c.json({ error: "Invalid receipt" }, 502);
    save.run(receipt.id, id, owner);
    if (owned(id, owner)?.run !== receipt.id)
      return c.json({ error: "Conflicting receipt" }, 502);
    c.header("Location", c.req.path);
    return c.json({ id, run: receipt.id }, 202);
  });

  app.get("/:id", async (c) => {
    const row = owned(c.req.param("id"), c.get("owner"));
    if (!row) return c.json({ error: "Not found" }, 404);
    if (row.target !== scope) return c.json({ error: "Changed target" }, 409);
    if (!row.run) return c.json({ status: "unconfirmed" }, 409);
    const run = await jobs.runs.get(row.run);
    if (run.id !== row.run || run.job !== job.name)
      return c.json({ error: "Wrong run" }, 502);
    if (run.status !== "succeeded") {
      if (!nonSuccess.has(run.status)) return c.json({ error: "Unknown job status" }, 502);
      return c.json({ status: run.status });
    }
    const report = result.safeParse(run.output);
    if (!report.success || report.data.perMinute !== row.perMinute)
      return c.json({ error: "Wrong result" }, 502);
    return c.json({ status: run.status, result: report.data });
  });

  app.onError((error, c) => {
    if (error instanceof JobsError && error.status === 429) {
      const wait = error.error.retryAfterSeconds;
      if (wait !== undefined && Number.isSafeInteger(wait) && wait > 0)
        c.header("Retry-After", String(wait));
      return c.json({ error: "Rate limited. Stop and keep the request ID." }, 429);
    }
    if (error instanceof JobsError && error.status === 0)
      return c.json({ error: "No reply. Keep the original request ID." }, 503);
    return c.json({ error: "Could not confirm the request" }, 502);
  });
  return app;
}
