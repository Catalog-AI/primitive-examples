// Run from a trusted app with a completed synthetic request.
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readSample } from "./sample.mjs";
import { toStagedInput } from "../check-job-input.mjs";
import { describeJob } from "../function-worker.mjs";

// These are trial limits, not a guess at the application's business rules.
const number = { type: "number", minimum: -1_000_000_000, maximum: 1_000_000_000 };
const within = n => typeof n === "number" && n >= number.minimum && n <= number.maximum;
function scalar(value, access) {
  if (typeof value === "boolean") return [{ type: "boolean" }, `typeof ${access} === "boolean"`];
  // Match the hosted validator, which counts UTF-16 code units.
  if (typeof value === "string" && value && value.length <= 100) {
    return [{ type: "string", minLength: 1, maxLength: 100 },
      `typeof ${access} === "string" && ${access}.length > 0 && ${access}.length <= 100`];
  }
  if (within(value)) return [number, `inRange(${access})`];
  throw new Error();
}

function shape(sample, row, describe) {
  if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error();
  const keys = Object.keys(sample);
  if (!keys.length || keys.length > 16) throw new Error();
  const properties = {};
  const checks = [];
  for (const key of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) throw new Error();
    const [schema, test] = describe(sample[key], `${row}.${key}`);
    properties[key] = schema;
    checks.push(`Object.hasOwn(${row}, "${key}") && ${test}`);
  }
  return { schema: { type: "object", properties, required: keys, additionalProperties: false }, checks };
}

function field(value, access) {
  if (!Array.isArray(value)) return scalar(value, access);
  if (!value.length || value.length > 1000) throw new Error();
  let items = number;
  let predicate = "inRange";
  if (!value.every(within)) {
    // Check each record, including its scalar limits. Field order can differ.
    const first = shape(value[0], "item", scalar);
    items = first.schema;
    for (const item of value.slice(1)) {
      const { schema } = shape(item, "item", scalar);
      if (schema.required.length !== items.required.length || items.required.some(key =>
        !Object.hasOwn(schema.properties, key) || schema.properties[key].type !== items.properties[key].type)) throw new Error();
    }
    predicate = `item => item !== null && typeof item === "object" && !Array.isArray(item) &&
            Object.keys(item).length === ${items.required.length} &&
            ${first.checks.join(" &&\n            ")}`;
  }
  return [{ type: "array", items, minItems: 1, maxItems: 1000 },
    `Array.isArray(${access}) && ${access}.length > 0 && ${access}.length <= 1000 && [...${access}].every(${predicate})`];
}

function adapt(name, fn, sample, timeoutSeconds, inputEnvelope) {
  const { schema: inputSchema, checks } = shape(sample, "row", field);
  const manifest = { name, timeoutSeconds, maxAttempts: 1, inputSchema };
  const bounds = checks.some(test => test.includes("inRange"))
    ? `const inRange = (n: unknown) => typeof n === "number" && n >= ${number.minimum} && n <= ${number.maximum};\n` : "";
  const parameter = "Parameters<typeof calculate>[0]";
  const entry = `import { ${fn} as calculate } from "./calculation.ts";

type Input = ${inputEnvelope ? `{ items: ${parameter} }` : parameter};
${bounds}
export default {
  name: "${name}", timeoutSeconds: ${timeoutSeconds}, maxAttempts: 1,
  input: {
    parse(value: unknown): Input {
      const row = value as Record<string, unknown>;
      if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== ${inputSchema.required.length} ||
          !(${checks.join(") ||\n          !(")})) {
        throw new Error("Invalid calculation input");
      }
      return value as Input;
    },
  },
  async run(input: Input) { return calculate(${inputEnvelope ? "input.items" : "input"}); },
};
`;
  return { entry, manifest };
}

let step = "Use node stage.mjs COMPLETED_ID JOB_NAME NEW_DIRECTORY [--name LABEL] [--timeout-seconds N] < sample.json. N is a whole number from 30 to 3600.";
try {
  const [id, name, output, ...options] = process.argv.slice(2);
  if (!id || !name || !output) throw new Error();
  let directory = "first-job";
  if (options[0] === "--name") {
    if (options.length < 2 || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(options[1])) throw new Error();
    directory += "-" + options[1];
    options.splice(0, 2);
  }
  const [flag, seconds = "30"] = options;
  const timeoutSeconds = Number(seconds);
  if (options.length && !(options.length === 2 && flag === "--timeout-seconds")) throw new Error();
  if (!/^[1-9][0-9]{1,3}$/.test(seconds) || timeoutSeconds < 30 || timeoutSeconds > 3600) throw new Error();
  if (process.stdin.isTTY || !/^[a-z][a-z0-9-]{0,30}$/.test(name) || name === "calculation" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) || output.startsWith("-")) throw new Error();

  // Check the selected worker before running confirm, including direct stage.mjs calls.
  step = `Run --stage-job from your trusted app root with its original ${directory} directory and regular worker files.`;
  if (!lstatSync(directory).isDirectory() ||
      !["job.json", "worker.mjs", "check-job-input.mjs"].every(file => lstatSync(join(directory, file)).isFile())) {
    throw new Error();
  }

  step = "Use at most 256 KiB of synthetic JSON. Check the original bytes with --check-input.";
  const { bytes: input, value } = await readSample();
  step = "Use a JSON object or a list of numbers or flat records.";
  const inputEnvelope = Array.isArray(value) ? "items" : undefined;
  const sample = toStagedInput(value, inputEnvelope);
  // The SDK sends compact JSON, and its input wrapper counts toward the hosted limit.
  step = "The sample and its request wrapper exceed the hosted 256 KiB limit. Try a smaller sample.";
  if (Buffer.byteLength(JSON.stringify({ input: sample })) > 262144) throw new Error();

  step = `Confirm a completed request in ${directory}/ with the identical input bytes and job definition.`;
  const read = spawnSync(process.execPath, [join(directory, "worker.mjs"), "confirm", id],
    { env: {}, input, encoding: "utf8", timeout: 10_000, maxBuffer: 16384 });
  if (read.status !== 0) throw new Error();
  const receipt = JSON.parse(read.stdout);
  if (receipt.id !== id || receipt.status !== "succeeded" || !/^[0-9a-f]{64}$/.test(receipt.sha256)) throw new Error();

  step = "Missing or invalid result size. Run a fresh sample with a current worker in a separate app.";
  if (!Number.isSafeInteger(receipt.bytes) || receipt.bytes < 1) throw new Error();
  step = "The saved JSON result exceeds the hosted 64 KiB limit. Try a smaller sample.";
  if (receipt.bytes > 65536) throw new Error();

  step = "Restore the original single-file .ts or .mts calculation and its job.json.";
  const binding = JSON.parse(readFileSync(join(directory, "job.json"), "utf8"));
  const { spec, sha256 } = describeJob(process.cwd(), binding.spec);
  const [file, fn] = spec.split("#");
  const code = readFileSync(file);
  // The staged package is ESM, so .mts source keeps its meaning as calculation.ts.
  if (!/\.m?ts$/.test(file) || sha256 !== binding.sha256 || hash("sha256", code) !== sha256) throw new Error();

  step = "Use an object of numbers, short strings or booleans, or an array. Arrays need 1–1,000 numbers or flat records with matching keys and types.";
  const { entry, manifest } = adapt(name, fn, sample, timeoutSeconds, inputEnvelope);
  const settings = JSON.stringify(manifest, null, 2) + "\n";
  step = "Reduce the number or length of field names to keep the manifest within 64 KiB.";
  if (Buffer.byteLength(settings) > 65536) throw new Error();
  step = "Choose an unused output path in a private directory. Stop on a partial write.";
  mkdirSync(output, { mode: 0o700 });
  mkdirSync(join(output, "jobs"), { mode: 0o700 });
  const put = (file, data) => writeFileSync(join(output, file), data, { flag: "wx", mode: 0o600 });
  put("package.json", '{"private":true,"type":"module"}\n');
  put("jobs/calculation.ts", code);
  put("jobs/" + name + ".ts", entry);
  put("jobs/" + name + ".json", settings);
  put("comparison.json", JSON.stringify({
    name, entrySha256: hash("sha256", entry), manifestSha256: hash("sha256", settings),
    inputEnvelope, sourceSha256: sha256, inputSha256: hash("sha256", input), resultSha256: receipt.sha256,
  }) + "\n");
  console.log("Staged jobs/" + name + ".ts locally from " + directory + "/. Inspect all three job files before running them.");
  if (inputEnvelope) console.log("Keep the original array for --compare-job. The staged job accepts an object with that array in items.");
} catch {
  console.error(step);
  process.exitCode = 1;
}
