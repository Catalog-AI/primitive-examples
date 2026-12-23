// Exercise the actual SDK entry point locally, without a client or a project.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepare } from "./compare.mjs";
import job, { projectForecasterLicense } from "./jobs/project-forecast.ts";
import manifest from "./jobs/project-forecast.json" with { type: "json" };

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
assert.equal(projectForecasterLicense, read("./jobs/engine/LICENSE"));
for (const key of ["name", "maxAttempts", "timeoutSeconds"]) assert.equal(job[key], manifest[key]);
const input = job.input.parse(prepare(read("./demo.fcast.json"), [5]));
assert.throws(() => job.input.parse({ ...input, projectName: "unexpected text" }));
await assert.rejects(job.run(input, { signal: AbortSignal.abort() }), { name: "AbortError" });

const result = await job.run(input, { signal: new AbortController().signal });
assert.deepEqual(result, {
  seed: 42, trialsPerCap: 100000,
  rows: [
    { maxContributors: 4, p50Weeks: 89, p85Weeks: 94 },
    { maxContributors: 5, p50Weeks: 74, p85Weeks: 78 },
  ],
});
console.log(JSON.stringify(result));
