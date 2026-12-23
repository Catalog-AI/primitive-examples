import { runMonteCarloSimulation, type SimulationInput } from "./engine/monteCarlo.ts";

export type Comparison = Omit<SimulationInput, "maxContributors"> & {
  caps: number[];
  seed: number;
};

function fields(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(k => Object.hasOwn(value, k))) {
    throw Error("Unexpected or missing fields");
  }
}

function range(n: number, low: number, high: number, integer = false) {
  if (!Number.isFinite(n) || n < low || n > high || (integer && !Number.isInteger(n))) {
    throw Error(`Expected ${integer ? "an integer" : "a number"} from ${low} to ${high}`);
  }
}

export function parse(value: unknown): Comparison {
  fields(value, ["seed", "caps", "numberOfSimulations", "tpSamples", "ltSamples", "splitRateSamples",
    "risks", "numberOfTasks", "totalContributors", "minContributors", "sCurveSize"]);
  const p = value as Comparison;
  range(p.seed, 1, 2147483646, true);
  range(p.numberOfSimulations, 2, 100_000, true);
  range(p.numberOfTasks, 1, 10_000, true);
  range(p.totalContributors, 1, 100);
  range(p.minContributors, 1, 100);
  range(p.sCurveSize, 0, 50, true);
  for (const a of [p.caps, p.tpSamples, p.ltSamples, p.splitRateSamples, p.risks]) {
    if (!Array.isArray(a)) throw Error("Expected arrays for caps, samples and risks");
  }
  range(p.caps.length, 1, 8);
  if (new Set(p.caps).size !== p.caps.length) throw Error("Duplicate staffing cap");
  for (const n of p.caps) {
    range(n, p.minContributors, 100);
    if (p.sCurveSize && n > p.minContributors && n < p.minContributors + 0.1) {
      throw Error("Use fixed staffing or leave at least one 0.1-person step for the ramp");
    }
  }
  range(p.tpSamples.length, 1, 520);
  for (const n of p.tpSamples) range(n, 1, 10_000);
  range(p.ltSamples.length, 0, 256);
  for (const n of p.ltSamples) range(n, 0, 3650);
  range(p.splitRateSamples.length, 0, 32);
  for (const n of p.splitRateSamples) range(n, 0.2, 10);
  range(p.risks.length, 0, 16);
  let tasks = p.numberOfTasks;
  for (const risk of p.risks) {
    fields(risk, ["likelihood", "lowImpact", "highImpact"]);
    range(risk.likelihood, 0, 100, true);
    range(risk.lowImpact, 0, 1000, true);
    range(risk.highImpact, risk.lowImpact, 1000, true);
    tasks += risk.highImpact;
  }
  // Every simulated week must make progress, even at minimum staffing.
  const slowest = Math.min(...p.tpSamples) * (p.minContributors / p.totalContributors);
  if (Math.ceil(tasks * Math.max(1, ...p.splitRateSamples)) > 1000 * slowest) {
    throw Error("Scenario exceeds the example's 1000-week work budget");
  }
  return p;
}

export function forecast(input: Comparison, maxContributors: number) {
  const { seed, caps, ...project } = input;
  // Reset the Park-Miller generator per cap so replay order cannot change a forecast.
  let state = seed;
  function random() {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  }
  // A single staffing level has no ramp. Interpolating its singleton range yields NaN.
  if (maxContributors === project.minContributors) project.sCurveSize = 0;
  const { resultsTable } = runMonteCarloSimulation({ ...project, maxContributors }, random);
  function weeks(percentile: number) {
    const n = resultsTable.find(r => r.Likelihood === percentile)?.Duration;
    if (n == null || !Number.isSafeInteger(n)) throw Error("Invalid duration");
    return n;
  }
  return { maxContributors, p50Weeks: weeks(50), p85Weeks: weeks(85) };
}
