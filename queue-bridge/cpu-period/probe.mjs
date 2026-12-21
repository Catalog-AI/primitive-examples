// Synthetic plan burst. Run inside a private cgroup v2 container, one case per process.
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as wait, setImmediate as turn } from "node:timers/promises";
import { Worker, parentPort } from "node:worker_threads";
import { strict as assert } from "node:assert";
import { allocate, sha256 } from "./jobs/allocation.mjs";
import { syntheticPlan } from "./sim/synthetic.mjs";
import { createMonitor } from "./index.mjs";

const tasks = Array.from({ length: 12 }, (_, i) => ({
  v: 1,
  operationKey: "qb-v1-" + String(i).padStart(48, "0"),
  ...syntheticPlan({
    seed: i + 20,
    skus: 500,
    weeks: 12,
    warehouses: 8,
    passes: 17000,
  }),
}));
const compute = (i) => sha256(JSON.stringify(allocate(tasks[i])));
const cg = (name) => readFileSync("/sys/fs/cgroup/" + name, "utf8").trim();
function sample() {
  const stats = Object.fromEntries(
    cg("cpu.stat")
      .split("\n")
      .map((l) => l.split(/\s+/)),
  );
  return Object.fromEntries(
    ["usage_usec", "nr_periods", "nr_throttled", "throttled_usec"].map((k) => {
      assert.match(stats[k], /^\d+$/);
      return [k, Number(stats[k])];
    }),
  );
}
async function run(mode) {
  const workers = [];
  try {
    const expected = process.argv.slice(3, 5).join(" ");
    assert.equal(cg("cpu.max"), expected);
    const count = { inline: 0, idle: 0, thread: 1, pair: 2 }[mode];
    assert(Number.isInteger(count));
    for (let i = 0; i < count; i++)
      workers.push(new Worker(new URL(import.meta.url)));
    await Promise.all(
      workers.map(async (w) => {
        const [msg] = await once(w, "message");
        assert.equal(msg, "ready");
      }),
    );
    if (mode === "inline") compute(0);
    await wait(250);
    const out = Array(tasks.length);
    let cursor = 0;
    async function handle(w) {
      while (cursor < tasks.length) {
        const i = cursor++;
        if (w) {
          const p = once(w, "message");
          w.postMessage(i);
          const [reply] = await p;
          assert.equal(reply.i, i);
          out[i] = reply.result;
        } else {
          out[i] = compute(i);
          await turn();
        }
      }
    }
    // Give every deadline its own timer so missed periods stay in the sample.
    const before = sample(),
      monitor = createMonitor({ probeIntervalMs: 10, blockThresholdMs: 20 });
    const t0 = performance.now(),
      step = 17,
      n = 120;
    const ticks = Array.from(
      { length: n },
      (_, i) =>
        new Promise((resolve) => {
          const due = (i + 1) * step;
          setTimeout(() => resolve(performance.now() - t0 - due), due);
        }),
    );
    if (mode === "idle") await wait(step * n);
    else if (count) await Promise.all(workers.map(handle));
    else await handle();
    const ms = performance.now() - t0;
    const late = await Promise.all(ticks);
    const delay = monitor.stop().delay;
    const after = sample();
    const delta = Object.fromEntries(
      Object.keys(after).map((k) => [k, after[k] - before[k]]),
    );
    const digests = mode === "idle" ? [] : out;
    assert.equal(digests.length, mode === "idle" ? 0 : tasks.length);
    for (const d of digests) assert.match(d, /^[0-9a-f]{64}$/);
    console.log(
      JSON.stringify({
        mode,
        node: process.version,
        arch: process.arch,
        cpu: expected,
        delta,
        ms,
        step,
        late,
        probeMax: delay.maxLateMs,
        probes: delay.probes,
        digests,
      }),
    );
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
}

if (parentPort) {
  parentPort.on("message", (i) =>
    parentPort.postMessage({ i, result: compute(i) }),
  );
  compute(0);
  parentPort.postMessage("ready");
} else if (process.argv[2] === "reference")
  console.log(JSON.stringify(tasks.map((_, i) => compute(i))));
else await run(process.argv[2]);
