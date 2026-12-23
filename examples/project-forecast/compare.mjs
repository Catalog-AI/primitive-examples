import { hash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { applyInProgress, decodeFile } from "./jobs/engine/projectData.ts";
import { forecast, parse } from "./jobs/forecast.ts";

export function prepare(text, alternatives) {
  const data = decodeFile(text);
  if (!data || !Array.isArray(data.risks)) throw Error("Expected a current .fcast.json export");
  if (data.startDate && data.currentDate && data.remainingTasks === 0) throw Error("No remaining work");
  const p = applyInProgress(data);
  // Project names, dates and free-text risk descriptions stay on the caller's side.
  return parse({
    seed: 42,
    caps: [p.maxContributors, ...alternatives],
    numberOfSimulations: p.numberOfSimulations,
    numberOfTasks: p.numberOfTasks,
    tpSamples: p.tpSamples,
    ltSamples: p.ltSamples,
    splitRateSamples: p.splitRateSamples,
    risks: p.risks.map(({ likelihood, lowImpact, highImpact }) => ({ likelihood, lowImpact, highImpact })),
    totalContributors: p.totalContributors,
    minContributors: p.minContributors,
    sCurveSize: p.sCurveSize,
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const preview = args[0] === "--input";
  if (preview) args.shift();
  const [path, ...caps] = args;
  if (!path) throw Error("Use node compare.mjs [--input] PROJECT.fcast.json [ADDITIONAL_CAP ...]");
  if (statSync(path).size > 262144) throw Error("Choose a project file of at most 256 KiB");
  const input = prepare(readFileSync(path, "utf8"), caps.map(Number));
  if (preview) {
    console.log(JSON.stringify(input));
  } else {
    process.umask(0o077);
    const db = new DatabaseSync("project-forecast.sqlite", { timeout: 5000 });
    try {
      db.exec("CREATE TABLE IF NOT EXISTS forecasts (key TEXT PRIMARY KEY, result TEXT NOT NULL)");
      const get = db.prepare("SELECT result FROM forecasts WHERE key = ?");
      const save = db.prepare("INSERT OR IGNORE INTO forecasts (key, result) VALUES (?, ?)");
      const version = ["jobs/forecast.ts", "jobs/engine/monteCarlo.ts"].map(path =>
        hash("sha256", readFileSync(new URL(path, import.meta.url))));
      for (const cap of input.caps) {
        const start = performance.now();
        const key = hash("sha256", JSON.stringify([version, { ...input, caps: [cap] }]));
        const saved = get.get(key);
        const row = saved ? JSON.parse(saved.result) : forecast(input, cap);
        if (!saved) save.run(key, JSON.stringify(row));
        console.log(JSON.stringify({ ...row, reused: Boolean(saved), ms: Math.round(performance.now() - start) }));
      }
    } finally {
      db.close();
    }
  }
}
