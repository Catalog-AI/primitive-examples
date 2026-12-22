// Only the included deterministic calculation runs. No job source is uploaded.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { syntheticPlan } from "./sim/synthetic.mjs";
import { DEMO_OPTIONS, demoInput } from "./sim/demo-plan.mjs";
import { allocate, sha256 } from "./jobs/allocation.mjs";

const profiles = {
  quick: {
    options: { skus: 300, weeks: 8, warehouses: 8, passes: 4000 },
    seeds: [10],
  },
  standard: {
    options: { skus: 500, weeks: 12, warehouses: 8, passes: 17000 },
    seeds: [10, 20, 30],
  },
  demo: { options: DEMO_OPTIONS, seeds: [DEMO_OPTIONS.seed] },
};
// The first plan and complete inline report from demo.mjs before extraction.
const demoHashes = {
  inputHash: "a806380a8792c69007e466ee6f899b2358cf5aa358dc7ce9873548a9e2357a6b",
  sha256: "0a3a6d0cfa7e21896c84f81a58afce28b2ca497f7f7b8929d19d08ec5f5b4ab9",
};
const usage = "Usage: node compare.mjs [--demo | --standard]";
const argv = process.argv.slice(2);
if (argv.length === 1 && ["-h", "--help"].includes(argv[0])) {
  console.log(usage);
  console.log("  default     Quick plan, full rounds and early exit.");
  console.log("  --demo      First demo.mjs plan, early exit only.");
  console.log("  --standard  Three larger plans, both modes. Allow several minutes.");
  console.log("Each comparison runs fresh Node processes with JIT on and off.");
} else if (argv[0] === "--sample") {
  const [, profile, mode, s] = argv;
  if (
    argv.length !== 4 ||
    !Object.hasOwn(profiles, profile) ||
    !profiles[profile].seeds.includes(Number(s)) ||
    !(mode === "early" || (mode === "full" && profile !== "demo"))
  ) throw Error(usage);
  const input =
    profile === "demo"
      ? demoInput()
      : {
          v: 1,
          operationKey: "qb-v1-" + "f".repeat(48),
          ...syntheticPlan({ ...profiles[profile].options, seed: Number(s) }),
        };
  const encoded = JSON.stringify(input);
  const inputHash = sha256(encoded);
  const start = performance.now();
  const report = allocate(input, { stopWhenStable: mode === "early" });
  const ms = Math.round(performance.now() - start);
  const output = JSON.stringify(report);
  console.log(
    JSON.stringify({
      ms,
      inputHash,
      inputBytes: Buffer.byteLength(encoded),
      outputBytes: Buffer.byteLength(output),
      sha256: sha256(output),
    }),
  );
} else {
  if (
    argv.length > 1 ||
    (argv.length === 1 && !["--demo", "--standard"].includes(argv[0]))
  )
    throw Error(usage);
  const profile = argv.length ? argv[0].slice(2) : "quick";
  const { options, seeds } = profiles[profile];
  const demo = profile === "demo";
  console.log("Local Node only. No queue, API or container.");
  console.log(process.version, process.platform, process.arch, options);
  const rows = [];
  for (const seed of seeds) {
    let expected = demo ? demoHashes : undefined;
    const order = demo
      ? ["early"]
      : seed === 20 ? ["early", "full"] : ["full", "early"];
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
        expected ??= r;
        assert.equal(
          r.inputHash,
          expected.inputHash,
          "Different plan input for seed " + seed,
        );
        assert.equal(
          r.sha256,
          expected.sha256,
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
    if (demo) {
      console.log("Both runs matched the first demo plan and report.");
      console.log("Input SHA-256", expected.inputHash);
      console.log("Report SHA-256", expected.sha256);
    } else {
      console.log(
        "Seed " + seed + " matched across four runs. SHA-256 " + expected.sha256,
      );
    }
  }
  console.table(rows);
  console.log(
    "Each row measures one calculation in a new process. CPU, contention and I/O can differ on another host. Measure the actual end-to-end path before setting a deadline.",
  );
}
