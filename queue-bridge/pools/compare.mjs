// Run one case at a time in a fresh process. No cross-mode JIT or pool sharing.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { availableParallelism } from "node:os";
import { allocate } from "./jobs/allocation.mjs";
import { requests, shapes, modes, idleTimeout } from "./fixtures.mjs";

assert(process.env.REDIS_PASSWORD, "Set REDIS_PASSWORD for the disposable fixture");
const rotation = Number(process.argv[2] ?? "0");
assert(Number.isInteger(rotation) && rotation >= 0 && rotation < modes.length,
  "Usage: node compare.mjs [0|1|2|3|4]");
const trials = [];
for (const [index, shape] of Object.keys(shapes).entries()) {
  for (let i = 0; i < modes.length; i++) {
    const mode = modes[(rotation + index + i) % modes.length];
    const json = execFileSync(process.execPath, [
      fileURLToPath(new URL("./measure.mjs", import.meta.url)), mode, shape,
    ], {
      env: { REDIS_PASSWORD: process.env.REDIS_PASSWORD },
      encoding: "utf8", timeout: 45000, killSignal: "SIGKILL",
    });
    trials.push(JSON.parse(json));
  }
}

// Recompute each request in the controller only after all measurements.
let verified = 0;
for (const shape of Object.keys(shapes)) {
  const expected = requests(shape).flatMap(({ jobs }) => jobs)
    .map(({ opts, data }) => [opts.jobId, allocate(data)]);
  for (const trial of trials.filter((t) => t.shape === shape)) {
    const rows = trial.series.flatMap((s) => s.rows);
    assert.deepEqual(rows.map((r) => r.jobId), expected.map(([id]) => id));
    const parent = trial.series[0].memory.parent.pid;
    const child = trial.mode === "child";
    for (const row of rows) {
      assert.equal(row.pid !== parent, child);
      assert(Number.isInteger(row.threadId) && (child ? row.threadId === 0 : row.threadId > 0));
      assert(row.instance);
    }
    const modules = new Set(rows.map((r) => r.instance));
    const workers = new Set(rows.map((r) => [r.pid, r.threadId].join("/")));
    trial.instances = modules.size;
    assert.equal(modules.size, workers.size);
    if (trial.mode !== "elastic") {
      assert.equal(modules.size, trial.mode === "fresh" ? rows.length : 1);
    }
    if (child) {
      for (const entry of trial.series.slice(1)) {
        assert.equal(entry.memory.child.pid, rows[0].pid);
      }
    }
    for (const [id, output] of expected) {
      assert.deepEqual(trial.outputs[id], output);
      verified++;
    }
    delete trial.outputs;
  }
}
console.log(JSON.stringify({
  node: process.version, availableParallelism: availableParallelism(),
  rotation, shapes, idleTimeout, verified, trials,
}));
