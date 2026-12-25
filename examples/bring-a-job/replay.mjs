// Explicit second step. Only run reviewed code with synthetic input.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { readSample } from "./sample.mjs";
import { toStagedInput } from "../check-job-input.mjs";

if (isMainThread) {
  let step = "Use node replay.mjs STAGE [--timeout-seconds N] < sample.json with your original synthetic input. N is a whole number from 30 to 3600.";
  try {
    const args = process.argv.slice(2);
    const [stage, flag, seconds = "30"] = args;
    const timeoutSeconds = Number(seconds);
    assert(stage && (args.length === 1 || (args.length === 3 && flag === "--timeout-seconds")));
    assert(/^[1-9][0-9]{1,3}$/.test(seconds) && timeoutSeconds >= 30 && timeoutSeconds <= 3600);
    const { bytes, value: original } = await readSample();
    const proof = JSON.parse(readFileSync(join(stage, "comparison.json"), "utf8"));
    assert.equal(hash("sha256", bytes), proof.inputSha256);
    step = "Restore the three staged files and comparison.json or start a fresh comparison.";
    const value = toStagedInput(original, proof.inputEnvelope);
    assert(/^[a-z][a-z0-9-]{0,30}$/.test(proof.name));
    const entry = join(stage, "jobs", proof.name + ".ts");
    const verified = (file, expected) => {
      const data = readFileSync(file);
      assert.equal(hash("sha256", data), expected);
      return data;
    };
    verified(entry, proof.entrySha256);
    verified(join(stage, "jobs/calculation.ts"), proof.sourceSha256);
    const manifest = JSON.parse(verified(join(stage, "jobs", proof.name + ".json"), proof.manifestSha256));
    assert.equal(manifest.name, proof.name);
    assert.equal(manifest.maxAttempts, 1);
    step = "Use the same --timeout-seconds value as when staging. Omit it only for the 30-second default.";
    assert.equal(manifest.timeoutSeconds, timeoutSeconds);

    step = `No match. Check the calculation, imports, input, result and ${timeoutSeconds}-second limit.`;
    const limitMs = timeoutSeconds * 1000;
    const started = performance.now();
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { entry, value }, env: {}, execArgv: [], stdout: true, stderr: true,
    });
    const timer = setTimeout(() => worker.terminate(), limitMs);
    let digest;
    let noisy = false;
    worker.stdout.on("data", () => { noisy = true; });
    worker.stderr.on("data", () => { noisy = true; });
    worker.once("message", message => { digest = message; });
    try {
      const [exit] = await once(worker, "exit");
      // A clean exit can still arrive late, before the timer callback runs.
      assert(performance.now() - started < limitMs);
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
