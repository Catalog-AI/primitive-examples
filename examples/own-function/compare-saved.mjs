// In the trusted app that owns the queue, after reviewing src/latency.ts and its imports:
//   node compare-saved.mjs sample-1 latency < sample.json
// Only for pure, return-only jobs. The job runs with your filesystem permissions.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { once } from "node:events";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const cap = 262144;

/** @param {string} path */
function file(path) {
  const full = resolve(path);
  assert.equal(realpathSync(full), full);
  assert(statSync(full).isFile());
  return full;
}

// Read just the selected receipt, including the input bytes the worker used.
// Never invoke work-next. A different, older request could be waiting.
/** @param {string} queue @param {string} id */
function saved(queue, id) {
  const binding = JSON.parse(readFileSync(file(join(queue, "job.json")), "utf8"));
  const definition = JSON.stringify(binding);
  const state = join(queue, "state");
  const separate = binding.state === "separate";
  const folder = lstatSync(state, { throwIfNoEntry: false });
  if (separate) {
    assert.equal(binding.queue, queue);
    assert(folder?.isDirectory());
    // Match the worker's fixed layout. Never fall back to a database beside the mount.
    for (const suffix of ["-journal", "-wal", "-shm", ""]) {
      const name = "requests.sqlite" + suffix;
      assert(!lstatSync(join(queue, name), { throwIfNoEntry: false }));
      const item = lstatSync(join(state, name), { throwIfNoEntry: false });
      if (item) assert(item.isFile());
    }
  } else {
    assert(binding.state === undefined && binding.queue === undefined && !folder);
  }

  const path = file(join(separate ? state : queue, "requests.sqlite"));
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (separate) {
      const header = db.prepare("SELECT binding FROM worker WHERE slot = 1").get();
      assert.equal(header?.binding, definition);
    }
    const row = db.prepare("SELECT binding, input, result, sha256 FROM requests WHERE id = ?").get(id);
    assert(row && row.binding === definition);
    return { binding, row };
  } finally {
    db.close();
  }
}

// This example supports closed records of bounded scalars and arrays.
// Refuse other schema features. Still use the CLI to validate the bundle.
/** @param {Record<string, any>} schema @returns {(value: unknown) => boolean} */
function fieldCheck(schema) {
  const { type, ...limits } = schema;
  if (type === "number" || type === "integer") {
    const { minimum, maximum } = limits;
    assert.deepEqual(limits, { minimum, maximum });
    assert(Number.isFinite(minimum) && Number.isFinite(maximum) && minimum <= maximum);
    return value => typeof value === "number" && Number.isFinite(value) && minimum <= value && value <= maximum &&
      (type === "number" || Number.isSafeInteger(value));
  }
  if (type === "boolean") {
    assert.deepEqual(limits, {});
    return value => typeof value === "boolean";
  }
  const array = type === "array";
  assert(array || type === "string");
  const { minItems, maxItems, items, minLength, maxLength } = limits;
  assert.deepEqual(limits, array ? { minItems, maxItems, items } : { minLength, maxLength });
  const [min, max] = array ? [minItems, maxItems] : [minLength, maxLength];
  assert(Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 0 && min <= max);
  /** @param {number} size */
  const within = size => min <= size && size <= max;
  if (!array) return value => typeof value === "string" && within([...value].length);
  const itemCheck = fieldCheck(items);
  return value => Array.isArray(value) && within(value.length) && value.every(itemCheck);
}

/** @param {Record<string, any>} manifest @param {string} name @param {Record<string, unknown>} input */
function checkManifest(manifest, name, input) {
  const { timeoutSeconds, maxAttempts, inputSchema } = manifest;
  assert.deepEqual(manifest, { name, timeoutSeconds, maxAttempts, inputSchema });
  assert(Number.isInteger(timeoutSeconds) && timeoutSeconds >= 1 && timeoutSeconds <= 3600);
  assert(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 3);
  const { properties, required } = inputSchema;
  assert.deepEqual(inputSchema, { type: "object", properties, required, additionalProperties: false });
  assert(input && typeof input === "object" && !Array.isArray(input));
  assert(properties && typeof properties === "object" && !Array.isArray(properties));
  assert.deepEqual(required.toSorted(), Object.keys(properties).sort());
  assert.deepEqual(required.toSorted(), Object.keys(input).sort());
  for (const key of required) assert(fieldCheck(properties[key])(input[key]));
  return { name, timeoutSeconds, maxAttempts };
}

/** @param {string} entry @param {ReturnType<typeof checkManifest>} limits @param {unknown} input */
async function runOnce(entry, limits, input) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { entry, limits, input }, env: {}, execArgv: [], stdout: true, stderr: true,
  });
  let result;
  let noisy = false;
  worker.stdout.on("data", () => { noisy = true; });
  worker.stderr.on("data", () => { noisy = true; });
  worker.once("message", value => { result = value; });
  const timer = setTimeout(() => worker.terminate(), Math.min(30, limits.timeoutSeconds) * 1000);
  try {
    const [code] = await once(worker, "exit");
    assert(code === 0 && !noisy && typeof result === "string");
    return result;
  } finally {
    clearTimeout(timer);
  }
}

async function compare() {
  let message = "Usage: node compare-saved.mjs REQUEST_ID JOB_NAME [--name LABEL] < sample.json";
  try {
    const [id, name, ...options] = process.argv.slice(2);
    assert(id && name && !process.stdin.isTTY);
    assert(!options.length || (options.length === 2 && options[0] === "--name" &&
      /^[a-z0-9][a-z0-9-]{0,31}$/.test(options[1])));
    const queue = options.length ? `first-job-${options[1]}` : "first-job";
    assert(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) && /^[a-z][a-z0-9_-]{0,62}$/.test(name));

    message = `Check that this request succeeded in ${queue}/ with its original job.json and storage.`;
    const { binding, row } = saved(queue, id);
    assert(typeof row.result === "string" && hash("sha256", row.result) === row.sha256);

    message = "Provide the exact saved input, including whitespace.";
    assert(typeof row.input === "string");
    const original = Buffer.from(row.input);
    assert(original.length <= cap);
    let offset = 0;
    for await (const chunk of process.stdin) {
      assert(original.subarray(offset, offset + chunk.length).equals(chunk));
      offset += chunk.length;
    }
    assert.equal(offset, original.length);
    const input = JSON.parse(row.input);

    message = "Check the original job.json and restore the reviewed TypeScript function.";
    assert(/^\.\/(?:[A-Za-z0-9_-][\w. -]*\/)*[A-Za-z0-9_-][\w. -]*\.ts#[\w$]+$/.test(binding.spec));
    assert(!binding.spec.split("/").includes("node_modules") && !binding.spec.includes(".d.ts#"));
    const source = file(binding.spec.split("#")[0]);
    assert.equal(hash("sha256", readFileSync(source)), binding.sha256);

    message = "Check the sibling SDK entry, manifest and the sample against its required fields and bounds.";
    const base = join(dirname(source), name);
    const entry = file(base + ".ts");
    assert.notEqual(entry, source);
    const manifest = JSON.parse(readFileSync(file(base + ".json"), "utf8"));
    const limits = checkManifest(manifest, name, input);

    message = "Check the SDK import, limits, input parser and pure return value. Avoid logging and side effects.";
    const result = await runOnce(entry, limits, input);
    message = `The SDK result differs from the saved JSON in ${queue}/. Check the function imported by the SDK job.`;
    assert.equal(result, row.result);
    console.log(JSON.stringify({
      mode: "local", queue, matchesSavedResult: true, bytes: Buffer.byteLength(result), sha256: row.sha256,
    }));
  } catch {
    console.error(message);
    process.exitCode = 1;
  }
}

if (import.meta.main && isMainThread) {
  await compare();
} else if (import.meta.main) {
  const { entry, limits, input } = workerData;
  const { default: job } = await import(pathToFileURL(entry).href);
  const { name, timeoutSeconds, maxAttempts } = job;
  assert.deepEqual({ name, timeoutSeconds, maxAttempts }, limits);
  const original = structuredClone(input);
  const parsed = job.input.parse(input);
  assert.deepEqual(parsed, original);
  let attemptedEffect = false;
  const unexpected = () => {
    attemptedEffect = true;
    assert.fail("Expected a return value only.");
  };
  const value = await job.run(parsed, {
    runId: "run_local", attemptId: "attempt_local", attempt: 1, signal: new AbortController().signal,
    log: unexpected, progress: unexpected, artifacts: { put: unexpected, commit: unexpected },
  });
  assert(!attemptedEffect);
  const json = JSON.stringify(value);
  assert(Buffer.byteLength(json) <= cap);
  assert.deepEqual(JSON.parse(json), value);
  assert(parentPort);
  parentPort.postMessage(json);
}
