import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { choosePolicy } from "./policy.mjs";

const cases = {
  mixed: {
    best: { trigger: 10, lot: 22, missed: 2895, orders: 16687, carry: 690075, ending: 5432, cost: 1194100 },
    simulated: 121489,
  },
  sparse: {
    best: { trigger: 0, lot: 30, missed: 160, orders: 1536, carry: 944480, ending: 5280, cost: 987680 },
    simulated: 144678,
  },
  tie: {
    best: { trigger: 0, lot: 10, missed: 0, orders: 256, carry: 975360, ending: 2560, cost: 981760 },
    simulated: 152346,
  },
};

function fixture(name) {
  let seed = 817;
  const demand = Array.from({ length: 256 * 192 }, (_, i) => {
    if (name === "tie") return i % 192 >= 190 ? 10 : 0;
    if (name === "sparse") return i < 240 * 192 ? 0 : 15;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 28;
  });
  return JSON.stringify({ demand });
}

function sample(name, mode) {
  const json = fixture(name);
  const bounded = mode === "bounded";
  const simulated = bounded ? cases[name].simulated : 24 * 32 * 256;
  const times = [];
  for (let n = 0; n < 4; n++) {
    const input = JSON.parse(json);
    const start = performance.now();
    const result = choosePolicy(input, bounded);
    times.push(Number((performance.now() - start).toFixed(1)));
    assert.deepEqual(result, { best: cases[name].best, simulated });
    assert.equal(JSON.stringify(input), json);
  }
  const [firstMs, ...repeatMs] = times;
  return { mode, simulated, firstMs, repeatMs };
}

function compare(name) {
  const rows = [];
  for (const flags of [[], ["--jitless"]]) {
    // Reverse the launch order for a second pair of fresh processes.
    for (const mode of ["full", "bounded", "bounded", "full"]) {
      const args = [...flags, fileURLToPath(import.meta.url), "--sample", name, mode];
      const output = execFileSync(process.execPath, args, {
        env: {}, encoding: "utf8", timeout: 60_000,
      });
      rows.push({ runtime: flags[0] ?? "node", ...JSON.parse(output) });
    }
  }
  console.log(JSON.stringify({ name, node: process.version, best: cases[name].best, rows }));
}

const args = process.argv.slice(2);
if (args.length === 0) {
  compare("mixed");
} else if (args.length === 1 && args[0] === "--controls") {
  compare("sparse");
  compare("tie");
} else if (args.length === 3 && args[0] === "--sample"
  && Object.hasOwn(cases, args[1]) && ["full", "bounded"].includes(args[2])) {
  console.log(JSON.stringify(sample(args[1], args[2])));
} else {
  console.error("Usage: node compare.mjs [--controls]");
  if (args.length !== 1 || args[0] !== "--help") process.exitCode = 2;
}
