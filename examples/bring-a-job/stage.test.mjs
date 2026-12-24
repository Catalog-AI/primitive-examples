import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const source = readFileSync(join(here, "../own-function/src/report.ts"));
const sample = readFileSync(join(here, "../own-function/sample.json"), "utf8");

function fixture(t, { separate = false, code = source, input = sample } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "bring-job-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const call = (args, bytes, ok = true) => {
    const result = spawnSync(process.execPath, args, {
      cwd, env: {}, input: bytes ?? "", encoding: "utf8", timeout: 15000,
    });
    assert.equal(result.status, ok ? 0 : 1, result.stderr);
    return result.stdout;
  };
  const file = join(cwd, "report.ts");
  writeFileSync(file, code);
  call([join(here, "../first-worker.mjs"), "--init", "--from", "./report.ts#buildReport",
    ...(separate ? ["--separate-state"] : [])]);
  const worker = "first-job/worker.mjs";
  if (separate) call([worker, "prepare-state"]);
  call([worker, "request", "sample-1"], input);
  const stage = join(cwd, "review");
  return {
    file, stage,
    database: join(cwd, "first-job", separate ? "state" : "", "requests.sqlite"),
    finish: () => call([worker, "work-next", "--id", "sample-1"]),
    make: (ok = true, bytes = input) =>
      call([join(here, "stage.mjs"), "sample-1", "measure", stage], bytes, ok),
    replay: (ok = true, bytes = input) => call([join(here, "replay.mjs"), stage], bytes, ok),
  };
}

test("replay the saved calculation locally without changing the queue", async t => {
  const f = fixture(t);
  f.finish();
  const before = readFileSync(f.database);
  f.make();
  assert.deepEqual(readdirSync(f.stage).sort(), ["comparison.json", "jobs", "package.json"]);
  const jobs = join(f.stage, "jobs");
  assert.deepEqual(readdirSync(jobs).sort(), ["calculation.ts", "measure.json", "measure.ts"]);
  assert.deepEqual(readFileSync(join(jobs, "calculation.ts")), source);
  for (const file of ["comparison.json", "jobs/measure.json", "jobs/measure.ts"]) {
    assert(!readFileSync(join(f.stage, file), "utf8").includes("São Paulo"));
  }
  const manifest = JSON.parse(readFileSync(join(jobs, "measure.json")));
  const { default: job } = await import(pathToFileURL(join(jobs, "measure.ts")));
  for (const key of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[key], manifest[key]);
  const row = JSON.parse(sample);
  assert.throws(() => job.input.parse({}));
  for (const bad of [{ extra: true }, { region: "" }, { durationsMs: [null] },
    { budgetMs: 1e10 }, { durationsMs: Array(1001).fill(1) }]) {
    assert.throws(() => job.input.parse({ ...row, ...bad }));
  }
  assert.deepEqual(JSON.parse(f.replay()), { mode: "local", matchesSavedResult: true, job: "measure" });
  f.make(false);
  f.replay(false, sample + "\n");
  writeFileSync(join(jobs, "measure.ts"), "throw Error();");
  f.replay(false);
  assert.deepEqual(readFileSync(f.database), before);
});

test("separate state requires a finished match and the original entry", t => {
  const f = fixture(t, { separate: true });
  f.make(false);
  f.finish();
  f.make(false, sample + "\n");
  writeFileSync(f.file, source + "\n");
  f.make(false);
  assert(!existsSync(f.stage));
  writeFileSync(f.file, source);
  f.make();
  assert.equal(JSON.parse(f.replay()).matchesSavedResult, true);
});

test("reject unsupported input and a calculation that depends on its location", t => {
  const code = "export function buildReport(value: unknown) { return import.meta.filename.endsWith('report.ts'); }";
  const nested = fixture(t, { code, input: '{"user":{"id":42}}' });
  nested.finish();
  nested.make(false);
  assert(!existsSync(nested.stage));
  const moved = fixture(t, { code, input: '{"preview":true}' });
  moved.finish();
  moved.make();
  moved.replay(false);
});
