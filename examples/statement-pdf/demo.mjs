// Simulate the checkpoint in a parent process. Each attempt runs in a fresh thread.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { snapshot } from "./fixture.mjs";

if (!isMainThread) {
  const { default: job } = await import("./jobs/statements.ts");
  const { input, stage } = workerData;
  let staged;
  const result = await job.run(job.input.parse(input), {
    signal: new AbortController().signal,
    artifacts: {
      async put(name, bytes, type) {
        assert(!staged);
        staged = { name, bytes, type };
        return { id: stage };
      },
      async commit(id) {
        assert(staged && id === stage);
        const reply = once(parentPort, "message");
        parentPort.postMessage({ event: "commit", file: staged });
        return (await reply)[0];
      },
    },
  });
  parentPort.postMessage({ event: "done", result });
} else {
  const args = process.argv.slice(2);
  assert(!args.length || (args.length === 1 && args[0] === "--save"), "Usage: node demo.mjs [--save]");
  let saved;
  let commits = 0;
  async function run(input, stage, interrupt = false) {
    const thread = new Worker(new URL(import.meta.url), { workerData: { input, stage } });
    const exited = once(thread, "exit").then(() => {
      throw Error("Worker exited without a reply");
    });
    const read = async () => (await Promise.race([once(thread, "message"), exited]))[0];
    try {
      const { event, file } = await read();
      assert.equal(event, "commit");
      assert.equal(file.name, "statements.pdf");
      assert.equal(file.type, "application/octet-stream");
      assert.equal(Buffer.from(file.bytes).subarray(0, 5).toString("ascii"), "%PDF-");
      if (saved && !Buffer.from(saved.bytes).equals(file.bytes)) return "conflict";
      const first = !saved;
      if (first) {
        saved = file;
        commits++;
      }
      // No acknowledgement reaches the first worker. The finally block stops it.
      if (interrupt) return "interrupted";
      const response = read();
      thread.postMessage({ id: "one-report", committed: first });
      const done = await response;
      assert.equal(done.event, "done");
      return done.result;
    } finally {
      await thread.terminate();
    }
  }
  assert.equal(await run(snapshot, "stage-1", true), "interrupted");
  // Cross a wall-clock second. Automatic PDF timestamps can mask a retry bug
  // when two attempts start in the same second.
  await sleep(1100);
  const result = await run(snapshot, "stage-2");
  assert.deepEqual(result, {
    artifactId: "stage-2",
    receipt: "one-report",
    pages: snapshot.sites.length,
  });
  const changed = structuredClone(snapshot);
  changed.sites[0].picked++;
  assert.equal(await run(changed, "different-input"), "conflict");
  assert.equal(commits, 1);
  if (args.length) writeFileSync("statements.pdf", saved.bytes, { flag: "wx", mode: 0o600 });
  console.log(
    JSON.stringify({
      pages: result.pages,
      commits,
      recovered: true,
      changedReport: "rejected",
      bytes: saved.bytes.length,
      sha256: hash("sha256", saved.bytes),
    }),
  );
}
