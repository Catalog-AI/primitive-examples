// Explicit second step. Only run reviewed code with synthetic input.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { readSample } from "./sample.mjs";

if (isMainThread) {
  let step = "Use node replay.mjs STAGE < sample.json with your original synthetic input.";
  try {
    const [stage] = process.argv.slice(2);
    assert(stage && process.argv.length === 3);
    const { bytes, value } = await readSample();
    const proof = JSON.parse(readFileSync(join(stage, "comparison.json"), "utf8"));
    assert.equal(hash("sha256", bytes), proof.inputSha256);
    step = "Restore the three staged files or start a fresh comparison.";
    assert(/^[a-z][a-z0-9-]{0,30}$/.test(proof.name));
    const entry = join(stage, "jobs", proof.name + ".ts");
    for (const [file, expected] of [
      [entry, proof.entrySha256],
      [join(stage, "jobs", proof.name + ".json"), proof.manifestSha256],
      [join(stage, "jobs/calculation.ts"), proof.sourceSha256],
    ]) assert.equal(hash("sha256", readFileSync(file)), expected);

    step = "No match. Check the calculation, imports, input, result and 30-second limit.";
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { entry, value }, env: {}, execArgv: [], stdout: true, stderr: true,
    });
    const timer = setTimeout(() => worker.terminate(), 30_000);
    let digest;
    let noisy = false;
    worker.stdout.on("data", () => { noisy = true; });
    worker.stderr.on("data", () => { noisy = true; });
    worker.once("message", message => { digest = message; });
    try {
      const [exit] = await once(worker, "exit");
      assert(exit === 0 && !noisy && typeof digest === "string" && digest === proof.resultSha256);
    } finally {
      clearTimeout(timer);
    }
    console.log(JSON.stringify({ mode: "local", matchesSavedResult: true, job: proof.name }));
  } catch {
    console.error(step);
    process.exitCode = 1;
  }
} else {
  const { entry, value } = workerData;
  const { default: job } = await import(pathToFileURL(entry).href);
  const parsed = job.input.parse(structuredClone(value));
  assert.deepEqual(parsed, value);
  const result = await job.run(parsed);
  const text = JSON.stringify(result);
  assert(Buffer.byteLength(text) <= 262144);
  assert.deepEqual(JSON.parse(text), result);
  parentPort.postMessage(hash("sha256", text));
}
