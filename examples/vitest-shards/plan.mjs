import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import job, { assign } from "./jobs/vitest-shards.ts";

export function save(path, value) {
  writeFileSync(path, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600, flush: true });
}

function timings(report) {
  if (report.success !== true || !Array.isArray(report.testResults)) throw Error("Use a passing Vitest JSON report");
  const map = new Map();
  for (const file of report.testResults) {
    const name = relative(process.cwd(), file.name).split(sep).join("/");
    const ms = file.endTime - file.startTime;
    if (!isAbsolute(file.name) || !name || name === ".." || name.startsWith("../") || isAbsolute(name) ||
        file.status !== "passed" || !file.assertionResults?.length ||
        file.assertionResults.some((test) => test.status !== "passed") ||
        !Number.isFinite(file.startTime) || !Number.isFinite(file.endTime) || ms < 0 ||
        map.has(name)) {
      throw Error("Need unique passing files under this root, with timings and no skipped tests");
    }
    map.set(name, Math.max(1, Math.ceil(ms)));
  }
  return map;
}

function check({ key, files, input, targetMs }) {
  input = job.input.parse(input);
  if (typeof key !== "string" || !/^[0-9a-f-]{36}$/.test(key) ||
      !Number.isSafeInteger(targetMs) || targetMs < 1 || !Array.isArray(files) ||
      files.length !== input.samples.length || new Set(files).size !== files.length ||
      !files.every((name) => typeof name === "string" && name.length)) {
    throw Error("Check the request and target in milliseconds");
  }
  return { key, files, input, targetMs };
}

export function prepare(dir, targetMs, maxShards, trials, reports) {
  if (reports.length < 2 || reports.length > 12) throw Error("Supply 2–12 complete reports");
  const runs = reports.map((path) => timings(JSON.parse(readFileSync(path, "utf8"))));
  const files = [...runs[0].keys()].sort();
  if (runs.some((run) => run.size !== files.length || files.some((file) => !run.has(file)))) {
    throw Error("File sets changed. Collect fresh complete reports");
  }
  const samples = files.map((file) => runs.map((run) => run.get(file)));
  const request = check({ key: randomUUID(), files, targetMs, input: { samples, maxShards, trials } });
  mkdirSync(dir, { mode: 0o700 });
  save(join(dir, "request.json"), request);
  return { files: files.length, reports: reports.length, targetMs, maxShards, trials };
}

export function load(dir) {
  return check(JSON.parse(readFileSync(join(dir, "request.json"), "utf8")));
}

// A worker returns aggregate numbers only. Derive the actual file assignments locally.
export function summarize({ input, targetMs }, output) {
  const { samples, maxShards, trials } = input;
  if (output?.files !== samples.length || output.trials !== trials ||
      !Array.isArray(output.candidates) || output.candidates.length !== maxShards) {
    throw Error("Missing shard results");
  }
  const candidates = output.candidates.map(({ shards, p50Ms, p95Ms }, i) => {
    // Replay whole report columns too. Files that slowed down together stay together.
    const replays = Array.from({ length: i + 1 }, () => Array(samples[0].length).fill(0));
    const low = Array(i + 1).fill(0);
    const high = Array(i + 1).fill(0);
    assign(samples, i + 1).forEach((id, file) => {
      samples[file].forEach((ms, run) => replays[id][run] += ms);
      low[id] += Math.min(...samples[file]);
      high[id] += Math.max(...samples[file]);
    });
    if (shards !== i + 1 || !Number.isSafeInteger(p50Ms) || !Number.isSafeInteger(p95Ms) ||
        p50Ms < Math.max(...low) || p95Ms < p50Ms || p95Ms > Math.max(...high)) {
      throw Error("Invalid shard results");
    }
    return { shards, p50Ms, p95Ms, slowestReplayMs: Math.max(...replays.flat()) };
  });
  const selected = candidates.find((p) => p.p95Ms <= targetMs && p.slowestReplayMs <= targetMs)?.shards ?? null;
  return { files: samples.length, trials, targetMs, candidates, selected };
}

export function finish(dir, request, output) {
  const result = summarize(request, output);
  const path = join(dir, "plan.json");
  if (result.selected === null && existsSync(path)) throw Error("Review the existing plan");
  if (result.selected !== null) {
    const shards = Array.from({ length: result.selected }, () => []);
    assign(request.input.samples, shards.length).forEach((id, i) => shards[id].push(request.files[i]));
    const plan = { version: 1, shards };
    if (!existsSync(path)) save(path, plan);
    else if (JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) !== JSON.stringify(plan)) {
      throw Error("Existing plan differs. Review the request");
    }
  }
  return result;
}

async function local(input) {
  return job.run(input, { signal: new AbortController().signal });
}

export async function demo() {
  let state = 13;
  const uniform = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  const samples = Array.from({ length: 200 }, () => {
    const typical = 150 * Math.exp(normal());
    return Array.from({ length: 8 }, () => Math.max(1, Math.round(typical * Math.exp(0.3 * normal()))));
  });
  const input = job.input.parse({ samples, maxShards: 16, trials: 1000 });
  return summarize({ input, targetMs: 7000 }, await local(input));
}

if (import.meta.main) {
  const [command, dir, ...args] = process.argv.slice(2);
  if (command === "demo" && !dir) console.log(JSON.stringify(await demo(), null, 2));
  else if (command === "prepare" && dir) {
    const [budget, max, trials, ...paths] = args;
    console.log(prepare(dir, Number(budget), Number(max), Number(trials), paths));
  } else if (command === "input" && dir && !args.length) {
    console.log(JSON.stringify(load(dir).input));
  } else if (command === "local" && dir && !args.length) {
    const request = load(dir);
    console.log(JSON.stringify(finish(dir, request, await local(request.input)), null, 2));
  } else throw Error("Use demo, prepare DIR TARGET_MS MAX_SHARDS TRIALS REPORT..., input DIR or local DIR");
}
