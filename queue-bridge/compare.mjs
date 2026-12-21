// Only the included deterministic calculation runs. No job source is uploaded.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { syntheticPlan } from "./sim/synthetic.mjs";
import { allocate } from "./jobs/allocation.mjs";

const quick = { skus: 300, weeks: 8, warehouses: 8, passes: 4000 };
const standard = { skus: 500, weeks: 12, warehouses: 8, passes: 17000 };
const argv = process.argv.slice(2);
if (argv[0] === "--sample") {
  const [, profile, mode, s] = argv;
  const options = profile === "standard" ? standard : quick;
  const input = {
    v: 1,
    operationKey: "qb-v1-" + "f".repeat(48),
    ...syntheticPlan({ ...options, seed: Number(s) }),
  };
  const start = performance.now();
  const report = allocate(input, { stopWhenStable: mode === "early" });
  const ms = Math.round(performance.now() - start);
  console.log(
    JSON.stringify({
      ms,
      inputBytes: Buffer.byteLength(JSON.stringify(input)),
      outputBytes: Buffer.byteLength(JSON.stringify(report)),
      sha256: createHash("sha256").update(JSON.stringify(report)).digest("hex"),
    }),
  );
} else {
  if (argv.length > 1 || (argv.length === 1 && argv[0] !== "--standard")) {
    throw Error("Usage: node compare.mjs [--standard]");
  }
  const standardRun = argv.length === 1;
  const options = standardRun ? standard : quick;
  const profile = standardRun ? "standard" : "quick";
  console.log("Local Node only. No queue, API or container.");
  console.log(process.version, process.platform, process.arch, options);
  const rows = [];
  for (const seed of standardRun ? [10, 20, 30] : [10]) {
    let expected;
    const order = seed === 20 ? ["early", "full"] : ["full", "early"];
    for (const flags of [[], ["--jitless"]]) {
      for (const mode of order) {
        const r = JSON.parse(
          execFileSync(
            process.execPath,
            [
              ...flags,
              fileURLToPath(import.meta.url),
              "--sample",
              profile,
              mode,
              String(seed),
            ],
            { env: {}, timeout: 600000, encoding: "utf8" },
          ),
        );
        expected ??= r.sha256;
        assert.equal(
          r.sha256,
          expected,
          "Different plan output for seed " + seed,
        );
        rows.push({
          seed,
          compiler: flags.length ? "JIT off" : "default",
          stop: mode,
          ms: r.ms,
          input: r.inputBytes,
          output: r.outputBytes,
        });
      }
    }
    console.log(
      "Seed " + seed + " matched across four runs. SHA-256 " + expected,
    );
  }
  console.table(rows);
  console.log(
    "Each row measures one calculation in a new process. CPU, contention and I/O can differ on another host. Measure the actual end-to-end path before setting a deadline.",
  );
}
