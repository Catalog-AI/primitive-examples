import { defineJob, type JobContext } from "@primitivesystemsdev/sdk";

type Input = { samples: number[][]; maxShards: number; trials: number };

function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
}

function parse(value: unknown): Input {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join() !== "maxShards,samples,trials") {
    throw new Error("Expected samples, maxShards and trials");
  }
  const { samples, maxShards, trials } = value as Partial<Input>;
  if (!Array.isArray(samples) || !integer(samples.length, 2, 2048) ||
      !integer(maxShards, 1, Math.min(samples.length, 16)) || !integer(trials, 100, 100000)) {
    throw new Error("Use 2–2048 files, 1–16 shards (at most one per file) and 100–100000 trials");
  }
  for (const row of samples) {
    if (!Array.isArray(row) || !integer(row.length, 2, 12) || row.length !== samples[0].length) {
      throw new Error("Use the same 2–12 timings per file");
    }
    for (const ms of row) if (!integer(ms, 1, 3600000)) throw new Error("Invalid duration");
  }
  return { samples, maxShards, trials };
}

// Longest processing time first. Each file stays intact on one serial runner.
// Every file has the same number of observations, so sorting by sum sorts by mean.
export function assign(samples: number[][], count: number): number[] {
  const loads = Array<number>(count).fill(0);
  const shards = Array<number>(samples.length);
  const files = samples.map((row, index) => ({ index, sum: row.reduce((a, b) => a + b) }));
  for (const file of files.sort((a, b) => b.sum - a.sum || a.index - b.index)) {
    const shard = loads.indexOf(Math.min(...loads));
    shards[file.index] = shard;
    loads[shard] += file.sum;
  }
  return shards;
}

async function run({ samples, maxShards, trials }: Input, ctx: JobContext) {
  const plans = Array.from({ length: maxShards }, (_, i) => ({
    map: assign(samples, i + 1),
    loads: new Float64Array(i + 1),
    finish: new Float64Array(trials),
  }));
  const durations = new Float64Array(samples.length);
  let seed = 41;
  for (let t = 0; t < trials; t++) {
    if (t % 256 === 0) {
      if (t) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      ctx.signal.throwIfAborted();
    }
    // Independently resample each file. All plans see the same draw for that file.
    for (let i = 0; i < samples.length; i++) {
      seed = (seed * 48271) % 2147483647;
      const row = samples[i];
      durations[i] = row[Math.floor((seed / 2147483647) * row.length)];
    }
    for (const { map, loads, finish } of plans) {
      loads.fill(0);
      for (let i = 0; i < durations.length; i++) loads[map[i]] += durations[i];
      finish[t] = Math.max(...loads);
    }
  }
  const candidates = plans.map(({ finish }, i) => {
    finish.sort();
    return {
      shards: i + 1,
      p50Ms: finish[Math.ceil(trials / 2) - 1],
      p95Ms: finish[Math.ceil(trials * 95 / 100) - 1],
    };
  });
  return { files: samples.length, trials, candidates };
}

export default defineJob({
  name: "vitest-shards",
  timeoutSeconds: 120,
  maxAttempts: 1,
  input: { parse },
  run,
});
