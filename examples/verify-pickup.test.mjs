// Node 24.20+. Run from any directory: node --test path/to/verify-pickup.test.mjs
// Synthetic data in new temporary directories. No packages, network or account.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildCsv } from "./first-export/worker.mjs";
import { verifyPickup } from "./verify-pickup.mjs";

const worker = fileURLToPath(new URL("./first-export/worker.mjs", import.meta.url));
const month = "2026-01";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
// The worker supplies the formula. This checks the bytes that survived the restart.
const expectedDigest = sha256(buildCsv(month));

// Edit this adapter for your worker. verify-pickup.mjs describes each function.
function workerAdapter(dir) {
  // Every call is a new process with no shell. It resolves after that process
  // exits and rejects on a nonzero exit code. The CSV is over the 1 MiB default.
  async function run(...args) {
    const options = { cwd: dir, env: {}, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 };
    const { stdout } = await promisify(execFile)(process.execPath, [worker, ...args], options);
    return stdout;
  }
  return {
    submit: async (id) => JSON.parse(await run("request", id, month)).id,
    pickUp: async () => {
      const receipt = JSON.parse(await run("work-next"));
      if (receipt.status === "idle") return null;
      assert.equal(receipt.status, "succeeded");
      return receipt.id;
    },
    read: async (id) => ({
      id: JSON.parse(await run("status", id)).id,
      digest: sha256(await run("csv", id)),
    }),
    // The CLI has no count command, so look at its file directly, read-only.
    counts: async () => {
      const file = join(dir, "first-export.sqlite");
      if (!existsSync(file)) return { pending: 0, results: 0 };
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return db.prepare(
          "SELECT count(*) - count(sha256) AS pending, count(sha256) AS results FROM exports",
        ).get();
      } finally {
        db.close();
      }
    },
  };
}

async function newFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "verify-pickup-"));
  t.after(() => rm(dir, { recursive: true, force: true })); // Only the directory made above.
  return workerAdapter(dir);
}

test("a new worker finishes the accepted request, and a repeat changes nothing", async (t) => {
  await verifyPickup(await newFixture(t), expectedDigest);
});

test("control: a lost request fails, although retrying first would hide it", async (t) => {
  const accepting = await newFixture(t);
  const working = await newFixture(t); // Never receives the accepted request.
  const submitted = [];
  const lossy = {
    ...working,
    submit: (id) => {
      submitted.push(id);
      return accepting.submit(id);
    },
  };
  await assert.rejects(verifyPickup(lossy, expectedDigest), {
    name: "AssertionError",
    message: /Expected one waiting request.*Found 0 pending, 0 finished/,
  });
  assert.equal(submitted.length, 1, "The check must fail without resending.");
  assert.equal((await accepting.counts()).pending, 1, "The request really was accepted.");

  // The misleading version: resend the lost ID, then run the worker. It all passes.
  const [id] = submitted;
  assert.equal(await working.submit(id), id);
  assert.equal(await working.pickUp(), id);
  assert.deepEqual(await working.read(id), { id, digest: expectedDigest });
});

test("control: a correct ID cannot stand in for the saved bytes", async (t) => {
  const fixture = await newFixture(t);
  const wrongFile = { ...fixture, read: async (id) => ({ id, digest: sha256("different bytes") }) };
  await assert.rejects(verifyPickup(wrongFile, expectedDigest), /After pickup: the saved output is wrong/);
});

test("control: a repeat that adds work fails", async (t) => {
  const fixture = await newFixture(t);
  let calls = 0;
  const duplicating = {
    ...fixture,
    submit: async (id) => {
      await fixture.submit(calls++ === 0 ? id : `${id}-again`);
      return id;
    },
  };
  await assert.rejects(verifyPickup(duplicating, expectedDigest), {
    name: "AssertionError",
    message: /Repeating the ID changed the saved work\. Found 1 pending, 1 finished/,
  });
});
