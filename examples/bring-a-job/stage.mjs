// Run from a trusted app with first-job/ and a completed synthetic request.
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readSample } from "./sample.mjs";
import { describeJob } from "../function-worker.mjs";

// These are trial limits, not a guess at the application's business rules.
const number = { type: "number", minimum: -1_000_000_000, maximum: 1_000_000_000 };
function field(value, access) {
  if (typeof value === "boolean") return [{ type: "boolean" }, `typeof ${access} === "boolean"`];
  if (typeof value === "string" && value && [...value].length <= 100) {
    return [{ type: "string", minLength: 1, maxLength: 100 },
      `typeof ${access} === "string" && ${access}.length > 0 && [...${access}].length <= 100`];
  }
  const within = n => typeof n === "number" && n >= number.minimum && n <= number.maximum;
  if (within(value)) return [number, `inRange(${access})`];
  if (Array.isArray(value) && value.length && value.length <= 1000 && value.every(within)) {
    return [{ type: "array", items: number, minItems: 1, maxItems: 1000 },
      `Array.isArray(${access}) && ${access}.length > 0 && ${access}.length <= 1000 && [...${access}].every(inRange)`];
  }
  throw new Error();
}

function adapt(name, fn, sample) {
  if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error();
  const keys = Object.keys(sample);
  if (!keys.length || keys.length > 16) throw new Error();
  const properties = {};
  const checks = [];
  for (const key of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) throw new Error();
    const [schema, test] = field(sample[key], `row.${key}`);
    properties[key] = schema;
    checks.push(`Object.hasOwn(row, "${key}") && ${test}`);
  }
  const manifest = {
    name, timeoutSeconds: 30, maxAttempts: 1,
    inputSchema: { type: "object", properties, required: keys, additionalProperties: false },
  };
  const bounds = checks.some(test => test.includes("inRange"))
    ? `const inRange = (n: unknown) => typeof n === "number" && n >= ${number.minimum} && n <= ${number.maximum};\n` : "";
  const entry = `import { ${fn} as calculate } from "./calculation.ts";

type Input = Parameters<typeof calculate>[0];
${bounds}
export default {
  name: "${name}", timeoutSeconds: 30, maxAttempts: 1,
  input: {
    parse(value: unknown): Input {
      const row = value as Record<string, unknown>;
      if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== ${keys.length} ||
          !(${checks.join(") ||\n          !(")})) {
        throw new Error("Invalid calculation input");
      }
      return value as Input;
    },
  },
  async run(input: Input) { return calculate(input); },
};
`;
  return { entry, manifest };
}

let step = "Use node stage.mjs COMPLETED_ID JOB_NAME NEW_DIRECTORY < sample.json";
try {
  const [id, name, output] = process.argv.slice(2);
  if (process.argv.length !== 5 || process.stdin.isTTY || !/^[a-z][a-z0-9-]{0,30}$/.test(name) ||
      name === "calculation" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) throw new Error();

  step = "Use at most 256 KiB of synthetic JSON. Check the original bytes with --check-input.";
  const { bytes: input, value: sample } = await readSample();

  step = "Confirm a completed request in first-job/ with the identical input bytes and job definition.";
  const read = spawnSync(process.execPath, ["first-job/worker.mjs", "confirm", id],
    { env: {}, input, encoding: "utf8", timeout: 10_000, maxBuffer: 16384 });
  if (read.status !== 0) throw new Error();
  const receipt = JSON.parse(read.stdout);
  if (receipt.id !== id || receipt.status !== "succeeded" || !/^[0-9a-f]{64}$/.test(receipt.sha256)) throw new Error();

  step = "Restore the original single-file .ts calculation and its job.json.";
  const binding = JSON.parse(readFileSync("first-job/job.json", "utf8"));
  const { spec, sha256 } = describeJob(process.cwd(), binding.spec);
  const [file, fn] = spec.split("#");
  const code = readFileSync(file);
  if (!file.endsWith(".ts") || sha256 !== binding.sha256 || hash("sha256", code) !== sha256) throw new Error();

  step = "Use a flat object of bounded numbers, number arrays, short strings or booleans. See README.md.";
  const { entry, manifest } = adapt(name, fn, sample);
  step = "Choose an unused output path in a private directory. Stop on a partial write.";
  mkdirSync(output, { mode: 0o700 });
  mkdirSync(join(output, "jobs"), { mode: 0o700 });
  const put = (file, data) => writeFileSync(join(output, file), data, { flag: "wx", mode: 0o600 });
  put("package.json", '{"private":true,"type":"module"}\n');
  put("jobs/calculation.ts", code);
  put("jobs/" + name + ".ts", entry);
  const settings = JSON.stringify(manifest, null, 2) + "\n";
  put("jobs/" + name + ".json", settings);
  put("comparison.json", JSON.stringify({
    name, entrySha256: hash("sha256", entry), manifestSha256: hash("sha256", settings),
    sourceSha256: sha256, inputSha256: hash("sha256", input), resultSha256: receipt.sha256,
  }) + "\n");
  console.log("Staged jobs/" + name + ".ts locally. Inspect all three job files before running them.");
} catch {
  console.error(step);
  process.exitCode = 1;
}
