import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const source = readFileSync(join(here, "../own-function/src/report.ts"));
const sample = readFileSync(join(here, "../own-function/sample.json"), "utf8");

function fixture(t, { separate = false, code = source, input = sample, ext = "ts", pkg } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "bring-job-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const call = (args, bytes, ok = true) => {
    const result = spawnSync(process.execPath, args, {
      cwd, env: {}, input: bytes ?? "", encoding: "utf8", timeout: 15000,
    });
    assert.equal(result.status, ok ? 0 : 1, result.stderr);
    return ok ? result.stdout : result.stderr;
  };
  const file = join(cwd, "report." + ext);
  writeFileSync(file, code);
  if (pkg) writeFileSync(join(cwd, "package.json"), pkg);
  call([join(here, "../first-worker.mjs"), "--init", "--from", `./report.${ext}#buildReport`,
    ...(separate ? ["--separate-state"] : [])]);
  const worker = "first-job/worker.mjs";
  if (separate) call([worker, "prepare-state"]);
  call([worker, "request", "sample-1"], input);
  const stage = join(cwd, "review");
  return {
    call, cwd, file, stage, worker: join(cwd, worker),
    check: () => call(["--experimental-vm-modules", join(here, "check-entry.mjs")]),
    database: join(cwd, "first-job", separate ? "state" : "", "requests.sqlite"),
    finish: () => call([worker, "work-next", "--id", "sample-1"]),
    make: (ok = true, bytes = input, flags = []) =>
      call([join(here, "stage.mjs"), "sample-1", "measure", stage, ...flags], bytes, ok),
    replay: (ok = true, bytes = input, flags = []) =>
      call([join(here, "replay.mjs"), stage, ...flags], bytes, ok),
  };
}

const limit = seconds => ["--timeout-seconds", seconds];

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
  for (const bad of [{ extra: true }, { region: "" }, { region: "📦".repeat(51) }, { durationsMs: [null] },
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

test("stage a finished .mts job in a CommonJS app without running it again", t => {
  const code = "// São Paulo 📦\r\n" +
    'const log = (step: string) => process.getBuiltinModule("node:fs").appendFileSync("runs.log", step);\r\n' +
    'log("load ");\r\n' +
    'export function buildReport({ n }: { n: number }) { log("run "); return { doubled: n * 2 }; }';
  const f = fixture(t, { ext: "mts", pkg: '{"type":"commonjs"}\n', code, input: '{"n":21}' });
  f.finish();
  const originals = [f.file, f.database, join(f.cwd, "package.json"), join(f.cwd, "first-job/job.json")];
  const read = () => originals.map(file => readFileSync(file));
  const runs = () => readFileSync(join(f.cwd, "runs.log"), "utf8");
  const before = read();
  assert.equal(runs(), "load run ");

  writeFileSync(f.file, code + "\n");
  assert.match(f.make(false), /single-file \.ts or \.mts calculation/);
  assert(!existsSync(f.stage));
  writeFileSync(f.file, code);

  assert.match(f.check(), /Static ESM link passed/);
  f.make();
  assert.equal(runs(), "load run ");
  const jobs = join(f.stage, "jobs");
  assert.deepEqual(readdirSync(jobs).sort(), ["calculation.ts", "measure.json", "measure.ts"]);
  assert.deepEqual(readFileSync(join(jobs, "calculation.ts")), Buffer.from(code));
  const proof = JSON.parse(readFileSync(join(f.stage, "comparison.json")));
  assert.equal(proof.sourceSha256, hash("sha256", code));

  assert.deepEqual(JSON.parse(f.replay()), { mode: "local", matchesSavedResult: true, job: "measure" });
  assert.equal(runs(), "load run load run ");
  assert.deepEqual(read(), before);
});

test("still refuse to stage a completed .mjs entry", t => {
  const f = fixture(t, { ext: "mjs", code: "export const buildReport = () => true;" });
  f.finish();
  assert.match(f.make(false), /single-file \.ts or \.mts calculation/);
  assert(!existsSync(f.stage));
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

test("stage a list of parcels and validate every record on replay", async t => {
  const box = { label: "café", grams: 350, fragile: false };
  const input = JSON.stringify({ parcels: [box, { fragile: true, grams: 205, label: "📦".repeat(50) }] });
  const code = "export function buildReport({ parcels }: { parcels: { grams: number }[] }) { " +
    "return parcels.reduce((total, p) => total + p.grams, 0); }";
  const f = fixture(t, { input, code });
  f.finish();
  f.make();
  assert.equal(JSON.parse(f.replay()).matchesSavedResult, true);
  const jobs = join(f.stage, "jobs");
  const manifest = JSON.parse(readFileSync(join(jobs, "measure.json")));
  const { default: job } = await import(pathToFileURL(join(jobs, "measure.ts")));
  assert.deepEqual(manifest.inputSchema.properties.parcels, {
    type: "array", minItems: 1, maxItems: 1000,
    items: { type: "object", required: Object.keys(box), additionalProperties: false, properties: {
      label: { type: "string", minLength: 1, maxLength: 100 },
      grams: { type: "number", minimum: -1e9, maximum: 1e9 },
      fragile: { type: "boolean" },
    } },
  });
  for (const file of ["measure.ts", "measure.json"]) {
    assert(!readFileSync(join(jobs, file), "utf8").includes(box.label));
  }
  for (const parcels of [[box], Array(1000).fill(box), [{ ...box, label: "📦".repeat(50) }]]) {
    assert.equal(job.input.parse({ parcels }).parcels, parcels);
  }
  for (const parcels of [[], Array(1001).fill(box), Array(1), [box, null], [box, 1],
    [box, { ...box, extra: true }], [box, { grams: 1, fragile: true }], [{ ...box, grams: 1e10 }],
    [{ ...box, grams: "350" }], [{ ...box, label: "📦".repeat(51) }], [{ ...box, fragile: 0 }]]) {
    assert.throws(() => job.input.parse({ parcels }), /Invalid calculation input/);
  }
});

test("reject inconsistent samples and oversized manifests before writing", t => {
  const code = "export function buildReport() { return true; }";
  const fields = make => Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(i).padStart(40, "x"), make()]));
  for (const value of [
    { parcels: [] }, { parcels: Array(1001).fill({ grams: 1 }) },
    { parcels: [{ grams: 1 }, { grams: 1, kg: 2 }] }, { parcels: [{ grams: 1, kg: 2 }, { grams: 1 }] },
    { parcels: [{ grams: 1 }, { kg: 2 }] }, { parcels: [{ grams: 1 }, { grams: "2" }] },
    { parcels: [{ grams: 1 }, { grams: 1e10 }] }, { parcels: [{ grams: [1] }] },
    { region: "📦".repeat(51) }, { parcels: [{ label: "one" }, { label: "📦".repeat(51) }] },
    fields(() => [fields(() => 1)]),
    [], [1, "2"],
  ]) {
    const f = fixture(t, { code, input: JSON.stringify(value) });
    f.finish();
    f.make(false);
    assert(!existsSync(f.stage));
  }
});

test("check the hosted JSON result size before staging a completed local request", t => {
  for (const suffix of ["", "x"]) {
    const code = `export function buildReport() { return "é".repeat(32767) + "${suffix}"; }`;
    const f = fixture(t, { code });
    const bytes = 65536 + suffix.length; // Two UTF-8 bytes per é plus the two JSON quotes.
    assert.equal(JSON.parse(f.finish()).bytes, bytes);
    if (suffix) assert.match(f.make(false), /exceeds the hosted 64 KiB limit/);
    else f.make();
    assert.equal(existsSync(f.stage), !suffix);
  }
});

test("check the serialized hosted request size before confirming or staging", t => {
  const code = "export function buildReport({ parcels }: { parcels: unknown[] }) { return parcels.length; }";
  const size = value => Buffer.byteLength(JSON.stringify({ input: value }));
  const parcels = Array.from({ length: 1000 }, () => ({ label: "x".repeat(100), note: "x".repeat(100), code: "x" }));
  let left = 262144 - size({ parcels });
  for (const parcel of parcels) {
    const added = Math.min(left, 99);
    parcel.code += "x".repeat(added);
    left -= added;
  }
  const exact = JSON.stringify({ parcels });
  for (const [input, bytes] of [
    [exact, 262144],
    [exact + " ".repeat(6), 262144], // Fits only after the whitespace is removed.
    [exact.replace('"code":"x"', '"code":"xx"'), 262145],
    [exact.replace("x", "é"), 262145], // Same character count, one more UTF-8 byte.
  ]) {
    assert.equal(size(JSON.parse(input)), bytes);
    const f = fixture(t, { code, input });
    const reject = () => {
      const error = f.make(false);
      assert.match(error, /request wrapper exceed the hosted 256 KiB limit/);
      assert.doesNotMatch(error, /xx|é|parcels/);
      assert(!existsSync(f.stage));
    };
    if (bytes > 262144) reject(); // The size check comes before the completed request check.
    f.finish();
    if (bytes > 262144) {
      reject();
      continue;
    }
    f.make();
    const comparison = JSON.parse(readFileSync(join(f.stage, "comparison.json")));
    assert.equal(comparison.inputSha256, hash("sha256", input));
    assert.equal(JSON.parse(f.replay()).matchesSavedResult, true);
  }
});

test("require the staged timeout on replay before loading the calculation", t => {
  const input = '{"n":21}';
  const code = 'process.getBuiltinModule("node:fs").appendFileSync("runs.log", "load ");\n' +
    "export function buildReport({ n }: { n: number }) { return n * 2; }";
  const f = fixture(t, { code, input });
  f.finish();
  const runs = () => readFileSync(join(f.cwd, "runs.log"), "utf8");
  const files = () => ["comparison.json", "package.json", "jobs/calculation.ts", "jobs/measure.ts", "jobs/measure.json"]
    .map(file => readFileSync(join(f.stage, file), "utf8"));
  const staged = [];
  for (const [flags, seconds, mismatches] of [
    [[], 30, [limit("31"), limit("3600")]],
    [limit("30"), 30, [limit("31")]],
    [limit("3600"), 3600, [[], limit("30"), limit("3599")]],
  ]) {
    assert.equal(f.make(true, input, flags),
      "Staged jobs/measure.ts locally from first-job/. Inspect all three job files before running them.\n");
    const contents = files();
    staged.push(contents);
    const [comparison, , , wrapper, manifest] = contents;
    assert.deepEqual(Object.keys(JSON.parse(comparison)),
      ["name", "entrySha256", "manifestSha256", "sourceSha256", "inputSha256", "resultSha256"]);
    assert(wrapper.includes(`  name: "measure", timeoutSeconds: ${seconds}, maxAttempts: 1,\n`));
    assert(manifest.startsWith(`{\n  "name": "measure",\n  "timeoutSeconds": ${seconds},\n  "maxAttempts": 1,\n`));

    const before = runs();
    for (const wrong of mismatches) {
      assert.match(f.replay(false, input, wrong), /same --timeout-seconds value/);
    }
    assert.equal(runs(), before);
    assert.deepEqual(JSON.parse(f.replay(true, input, flags)),
      { mode: "local", matchesSavedResult: true, job: "measure" });
    assert.equal(runs(), before + "load ");
    rmSync(f.stage, { recursive: true });
  }
  assert.deepEqual(staged[1], staged[0]);

  // Matching hashes do not excuse a manifest with different settings.
  f.make(true, input, limit("60"));
  const settings = join(f.stage, "jobs/measure.json");
  const record = join(f.stage, "comparison.json");
  const manifest = JSON.parse(readFileSync(settings));
  const proof = JSON.parse(readFileSync(record));
  const before = runs();
  for (const change of [{ name: "other" }, { maxAttempts: 2 }, { timeoutSeconds: 61 }, { timeoutSeconds: "60" }]) {
    const text = JSON.stringify({ ...manifest, ...change });
    writeFileSync(settings, text);
    writeFileSync(record, JSON.stringify({ ...proof, manifestSha256: hash("sha256", text) }));
    f.replay(false, input, limit("60"));
  }
  assert.equal(runs(), before);
});

test("reject malformed timeouts before confirming, staging or replaying", t => {
  const f = fixture(t);
  f.finish();
  writeFileSync(f.worker, 'import { writeFileSync } from "node:fs"; writeFileSync("called", "");');
  const values = ["", "0", "29", "3601", "10000", "030", "+60", "-60", " 60", "60 ", "60\n", "60.0", "6e1", "60s", "0x3c", "NaN"];
  for (const flags of [
    ...values.map(limit),
    ["--timeout-seconds"], ["--timeout-seconds=60"], ["60"], ["--timeout", "60"], ["60", "--timeout-seconds"],
    [...limit("60"), "extra"], [...limit("60"), ...limit("60")],
  ]) {
    assert.match(f.make(false, sample, flags), /^Use node stage\.mjs/, JSON.stringify(flags));
    assert.match(f.replay(false, sample, flags), /^Use node replay\.mjs/, JSON.stringify(flags));
  }
  // A forgotten directory must not turn the flag into one.
  f.call([join(here, "stage.mjs"), "sample-1", "measure", "--timeout-seconds"], sample, false);
  for (const path of [f.stage, join(f.cwd, "called"), join(f.cwd, "--timeout-seconds")]) assert(!existsSync(path));
});

test("fail at the selected limit even if the calculation exits cleanly", t => {
  const input = '{"n":21}';
  const code = 'if (process.getBuiltinModule("node:fs").existsSync("hang")) for (;;);\n' +
    "export function buildReport({ n }: { n: number }) { return n * 2; }";
  const f = fixture(t, { code, input });
  f.finish();
  f.make(true, input, limit("3600"));
  f.replay(true, input, limit("3600"));
  // Patch only the parent process, so nothing waits for the real limit.
  const patched = patch => f.call(["--import", "data:text/javascript," + encodeURIComponent(patch),
    join(here, "replay.mjs"), f.stage, ...limit("3600")], input, false);

  // The matching result arrives, but the clock has reached the limit.
  assert.match(patched(`let time = 0;
    Object.defineProperty(performance, "now", { value: () => (time += 3_600_000) });`), /3600-second limit/);

  // The timer gets the selected limit and stops a calculation that never returns.
  writeFileSync(join(f.cwd, "hang"), "");
  const error = patched(`const start = setTimeout;
    globalThis.setTimeout = (stop, ms) => { console.error("timer " + ms); return start(stop, 0); };`);
  assert.match(error, /^timer 3600000$/m);
  assert.match(error, /3600-second limit/);
});

test("ask for a fresh sample if the worker cannot confirm the result size", t => {
  const f = fixture(t);
  const receipt = JSON.parse(f.finish());
  for (const bytes of [undefined, null, "64", -1, 0, 1.5]) {
    const reply = JSON.stringify({ ...receipt, bytes });
    writeFileSync(f.worker, `console.log(${JSON.stringify(reply)});`);
    assert.match(f.make(false), /current worker in a separate app/);
    assert(!existsSync(f.stage));
  }
});

test("wrap a top-level list of records for the job but keep the original sample", async t => {
  const row = { label: "café", grams: 350 };
  const rows = [row, { grams: 205, label: "📦" }];
  const input = JSON.stringify(rows, null, 2) + "\n";
  const code = "export function buildReport(rows: { grams: number }[]) { " +
    "return rows.reduce((total, row) => total + row.grams, 0); }";
  const f = fixture(t, { separate: true, code, input });
  const flags = limit("60");
  f.finish();
  f.make(true, input, flags);

  const record = join(f.stage, "comparison.json");
  const proof = JSON.parse(readFileSync(record));
  assert.equal(proof.inputEnvelope, "items");
  assert.equal(proof.inputSha256, hash("sha256", input));
  assert.equal(readFileSync(join(f.stage, "jobs/calculation.ts"), "utf8"), code);

  const manifest = JSON.parse(readFileSync(join(f.stage, "jobs/measure.json")));
  assert.equal(manifest.timeoutSeconds, 60);
  assert.deepEqual(manifest.inputSchema, {
    type: "object", required: ["items"], additionalProperties: false, properties: {
      items: { type: "array", minItems: 1, maxItems: 1000, items: {
        type: "object", required: ["label", "grams"], additionalProperties: false, properties: {
          label: { type: "string", minLength: 1, maxLength: 100 },
          grams: { type: "number", minimum: -1e9, maximum: 1e9 },
        },
      } },
    },
  });

  const { default: job } = await import(pathToFileURL(join(f.stage, "jobs/measure.ts")));
  assert.equal(job.timeoutSeconds, 60);
  assert.equal(await job.run(job.input.parse({ items: rows })), 555);
  for (const bad of [rows, {}, { items: rows, extra: true }, { items: [] }, { items: Array(1001).fill(row) },
    { items: [row, { grams: 1 }] }, { items: [{ ...row, grams: 1e10 }] }]) {
    assert.throws(() => job.input.parse(bad), /Invalid calculation input/);
  }

  assert.equal(JSON.parse(f.replay(true, input, flags)).matchesSavedResult, true);
  f.replay(false, JSON.stringify(rows), flags); // Same value, different bytes.
  for (const inputEnvelope of [undefined, "other"]) {
    writeFileSync(record, JSON.stringify({ ...proof, inputEnvelope }));
    f.replay(false, input, flags);
  }
});

test("leave an object with its own items field unwrapped", t => {
  const input = '{"items":[50,75,125]}';
  const code = "export function buildReport({ items }: { items: number[] }) { return items.length; }";
  const f = fixture(t, { code, input });
  f.finish();
  f.make();
  const record = join(f.stage, "comparison.json");
  const proof = JSON.parse(readFileSync(record));
  assert(!Object.hasOwn(proof, "inputEnvelope"));
  const { inputSchema } = JSON.parse(readFileSync(join(f.stage, "jobs/measure.json")));
  assert.equal(inputSchema.properties.items.items.type, "number");
  assert(readFileSync(join(f.stage, "jobs/measure.ts"), "utf8").includes("return calculate(input);"));
  assert.equal(JSON.parse(f.replay()).matchesSavedResult, true);

  writeFileSync(record, JSON.stringify({ ...proof, inputEnvelope: "items" }));
  f.replay(false);
});

test("count the items wrapper toward the hosted request size", t => {
  const code = "export function buildReport(rows: unknown[]) { return rows.length; }";
  const size = items => Buffer.byteLength(JSON.stringify({ input: { items } }));
  const rows = Array.from({ length: 1000 }, () => ({ label: "x".repeat(100), note: "x".repeat(100), code: "x" }));
  let left = 262144 - size(rows);
  for (const row of rows) {
    const added = Math.min(left, 99);
    row.code += "x".repeat(added);
    left -= added;
  }
  const exact = JSON.stringify(rows);
  const over = exact.replace("x", "é"); // Same character count, one more UTF-8 byte.
  assert.equal(size(JSON.parse(exact)), 262144);
  assert.equal(size(JSON.parse(over)), 262145);

  const f = fixture(t, { code, input: exact });
  f.finish();
  assert.match(f.make(false, over), /request wrapper exceed the hosted 256 KiB limit/);
  assert(!existsSync(f.stage));
  f.make();
});
