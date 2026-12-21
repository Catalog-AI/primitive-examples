import assert from "node:assert/strict";
import { createInterface } from "node:readline";

const runs = [], faults = [], lines = [];
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  if (Object.hasOwn(row, "rotation")) runs.push(row);
  else faults.push(row);
}
assert([1, 5].includes(runs.length) && faults.length === 6, "Use the complete output of one ./run.sh invocation");
const modes = ["fresh", "sandbox", "child", "piscina", "elastic"];
for (const [index, run] of runs.entries()) {
  assert.equal(run.rotation, index);
  assert.equal(run.verified, 80);
  assert.equal(run.idleTimeout, 600);
  assert.equal(run.trials.length, 10);
  assert.equal(run.availableParallelism, 1);
}
const middle = (values) => {
  if (!values.every(Number.isFinite)) return "n/a";
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(1);
};
function pss({ parent, child }) {
  const bytes = child ? [parent.pssBytes, child.pssBytes] : [parent.pssBytes];
  return bytes.every(Number.isFinite) ? bytes.reduce((a, b) => a + b) / 2 ** 20 : null;
}

// Display results only after both timing and shutdown records pass.
lines.push("Producer verified " + runs.length * 80 + " job outputs. Medians across " + runs.length + " rotation(s).");
lines.push("Times in ms. Idle PSS in MiB. Reuse counts compare the threads or child processes before and after the long pause.");
lines.push("| Work | Mode | First | Warm | Brief | Idle | Idle dispatch | Idle compute | Thread CPU | Idle PSS | Reuse | Four jobs |");
lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const shape of ["light", "regular"]) {
  for (const mode of modes) {
    const samples = runs.map(({ trials }) => {
      const match = trials.filter((t) => t.shape === shape && t.mode === mode);
      assert.equal(match.length, 1);
      const series = match[0].series;
      assert.deepEqual(series.map((s) => s.phase), ["first", "warm", "brief", "idle", "burst"]);
      assert.deepEqual(series.map((s) => s.rows.length), [1, 1, 1, 1, 4]);
      const rows = series.flatMap((s) => s.rows);
      assert.deepEqual(rows.map((r) => r.jobId), Array.from({ length: 8 }, (_, i) => "plan-" + (i + 1)));
      for (const row of rows) {
        assert.equal(typeof row.instance, "string");
        assert(row.instance.length > 0);
        assert([row.dispatchMs, row.computeMs, row.threadCpuMs].every(Number.isFinite));
      }
      assert(series.every((s) => Number.isFinite(s.spanMs) && s.spanMs >= 0));
      return series;
    });
    const value = (fn) => middle(samples.map(fn));
    const spans = [0, 1, 2, 3, 4].map((n) => value((series) => series[n].spanMs));
    const dispatch = value((s) => s[3].rows[0].dispatchMs);
    const compute = value((s) => s[3].rows[0].computeMs);
    const cpu = value((s) => s[3].rows[0].threadCpuMs);
    const memory = value((s) => pss(s[3].memory));
    const reuse = samples.filter((s) => s[2].rows[0].instance === s[3].rows[0].instance).length;
    const line = [shape, mode, ...spans.slice(0, 4), dispatch, compute, cpu, memory, reuse + "/" + samples.length, spans[4]];
    lines.push("| " + line.join(" | ") + " |");
  }
}
lines.push("\n| Worker | Stop | Handler starts | Calculations | Regions | Saved result reused | Matching reports |");
lines.push("| --- | --- | ---: | ---: | ---: | --- | ---: |");
for (const mode of ["sandbox", "piscina"]) {
  for (const scenario of ["drain", "kill-mid", "kill-published"]) {
    const cases = faults.filter((x) => x.mode === mode && x.scenario === scenario);
    assert.equal(cases.length, 1);
    const row = cases[0];
    assert.equal(row.outputMatches, true);
    const drain = scenario === "drain", published = scenario === "kill-published";
    const both = ["first", "replacement"];
    assert.deepEqual(row.handlers, drain ? ["first"] : both);
    assert.deepEqual(row.computes, drain || published ? ["first"] : both);
    assert.equal(row.attemptsStarted, row.handlers.length);
    assert.equal(row.attemptsMade, 1);
    assert.equal(row.stalledCounter, drain ? 0 : 1);
    assert.equal(row.regionCalls, row.computes.length + 1);
    assert.equal(row.reused, published);
    assert.equal(row.reports, 1);
    lines.push("| " + [mode, scenario, row.handlers.length, row.computes.length, row.regionCalls, row.reused, row.reports].join(" | ") + " |");
  }
}
console.log(lines.join("\n"));
