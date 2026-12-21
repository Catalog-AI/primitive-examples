// Trusted example only. Read the signed CLI's offline validate JSON on stdin.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";

const preview = JSON.parse(readFileSync(0, "utf8"));
assert.equal(preview.operation, "validate");
assert.equal(preview.status, "preview");
assert.equal(preview.mode, "offline");
assert.equal(preview.backend, "local-process");
assert.equal(preview.target.baseUrl, null);
assert.equal(preview.entry, "jobs/total.ts");
assert.equal(process.env.ESBUILD_BINARY_PATH, undefined);
const { build, version } = await import("esbuild");
assert.equal(version, "0.28.2");
const result = await build({
  entryPoints: ["jobs/total.ts"],
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  minify: true,
  write: false,
  tsconfigRaw: {},
  legalComments: "none",
  logLevel: "silent",
});
assert.equal(result.warnings.length, 0);
const bytes = Buffer.from(result.outputFiles[0].contents);
assert.equal(bytes.byteLength, preview.bytes);
const digest = hash("sha256", bytes);
assert.equal(digest, preview.digest);
const { name, inputSchema, timeoutSeconds, maxAttempts } = JSON.parse(
  readFileSync("jobs/total.json", "utf8"),
);
assert.equal(name, preview.name);
const body = {
  bundle: bytes.toString("utf8"),
  digest,
  inputSchema,
  timeoutSeconds,
  maxAttempts,
};
assert.equal(hash("sha256", JSON.stringify(body)), preview.bodyHash);
const child = spawnSync(
  process.execPath,
  [
    "--permission",
    "--no-addons",
    "--no-experimental-strip-types",
    "--disable-sigusr1",
    "--input-type=module",
    "--eval",
    `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    const { default: job } = await import("data:text/javascript;base64," + readFileSync(0, "utf8"));
    const value = await job.run(job.input.parse({ units: 4 }));
    for (const sample of [{ units: 0 }, { units: 1001 }, { units: "4" }, { units: 4, extra: 1 }]) {
      assert.throws(() => job.input.parse(sample));
    }
    const {name, timeoutSeconds, maxAttempts} = job;
    console.log(JSON.stringify({ value, name, timeoutSeconds, maxAttempts }));
  `,
  ],
  {
    env: { TZ: "UTC" },
    input: bytes.toString("base64"),
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 65536,
  },
);
assert.equal(child.status, 0, "Bundle check failed");
const { value: output, ...settings } = JSON.parse(child.stdout);
assert.deepEqual(settings, { name, timeoutSeconds, maxAttempts });
assert.deepEqual(output, { cents: 500 });
console.log(
  JSON.stringify({
    digest,
    bodyHash: preview.bodyHash,
    output,
    rejectedInputs: 4,
  }),
);
