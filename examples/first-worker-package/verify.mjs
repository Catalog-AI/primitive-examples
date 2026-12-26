// Trusted checkout only. Node 24.24.0, npm 11.21.3 and macOS or Linux tar.
// node verify.mjs [--tarball /path/to/download.tgz] [--sha256 <reviewed digest>]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import pkg from "./manifest.json" with { type: "json" };

const { values } = parseArgs({ options: { tarball: { type: "string" }, sha256: { type: "string" } } });
const root = new URL("../../", import.meta.url);
const cli = "examples/first-worker.mjs";
const starter = [
  "README.md", "worker.mjs", "worker.test.mjs", "save-csv.mjs", "verify-job.mjs", "check-result.mjs",
  "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json",
];
const route = ["route.mjs", "route.d.mts", "route.test.mjs.template", "route.md"];
const bring = ["forecast.ts", "forecast-http.mjs.template", "forecast-sample.json", "sample.mjs", "stage.mjs", "replay.mjs", "check-entry.mjs", "check-preview.mjs"];
const guide = "skills/primitive-local-forecast/SKILL.md";
const plugin = "opencode/job-input/index.js";
const files = [
  plugin,
  ...["index.mjs", "server.js", "server.d.ts"].map(name => "examples/first-worker-package/nuxt/" + name),
  cli, "examples/function-worker.mjs", "examples/own-function/serve.mjs", "examples/first-job.md",
  "examples/function-client.mjs", "examples/function-client.d.mts",
  "examples/function-route.mjs.template", "examples/function-route.d.mts",
  "examples/check-job-input.mjs", "examples/worker-crash.mjs", "examples/hosted-export.mjs",
  "worker-pilot/where.mjs", "examples/worker-planner/placement.mjs",
  "worker-pilot/size.mjs", "worker-pilot/replay.mjs", "worker-pilot/scenarios.mjs",
  ...["index.mjs", "files/+page.svelte", "files/+page.server.js", "files/invoice.server.js"]
    .map(name => "examples/own-function/sv/" + name),
  ...starter.map(name => "examples/first-export/" + name),
  ...route.map(name => "examples/invoice-job/" + name),
  ...bring.map(name => "examples/bring-a-job/" + name),
];
assert.equal(process.version, "v24.24.0");
assert.equal(pkg.name, "@primitivesystemsdev/first-worker");
assert.equal(pkg.license, "MIT");
assert.notEqual(pkg.private, true);
assert.equal(pkg.engines.node, ">=24.24.0 <25 || >=26.15.1 <27");
assert.equal(pkg.publishConfig.access, "public");
assert.deepEqual(pkg.bin, { "primitive-first-worker": cli });
assert.deepEqual(pkg.files.toSorted(), [...files, guide].toSorted());
assert(pkg.keywords.includes("sv-add"));
assert(pkg.keywords.includes("opencode-plugin"));
assert.equal(JSON.parse(readFileSync(new URL("./nuxt/package.json", import.meta.url))).name, pkg.name);
assert.deepEqual(pkg.exports, {
  "./nuxt": "./examples/first-worker-package/nuxt/index.mjs", "./sv": "./examples/own-function/sv/index.mjs",
  "./server": "./" + plugin, "./*": "./*",
});
assert.deepEqual(pkg.peerDependencies, { sv: "^1.12.1", "@opencode/plugin": "^2.6.7" });
assert.deepEqual(pkg.peerDependenciesMeta, { sv: { optional: true }, "@opencode/plugin": { optional: true } });
for (const key of ["scripts", "dependencies", "devDependencies", "optionalDependencies"]) {
  assert(!(key in pkg), "Unexpected " + key);
}

const dir = mkdtempSync(join(tmpdir(), "verify-first-worker-"));
try {
  const env = {
    PATH: process.env.PATH, HOME: dir, TMPDIR: dir, LC_ALL: "C",
    npm_config_offline: "true", npm_config_ignore_scripts: "true", npm_config_update_notifier: "false",
    npm_config_userconfig: join(dir, "user.npmrc"), npm_config_globalconfig: join(dir, "global.npmrc"),
  };
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, env, timeout: 90000 });
  writeFileSync(join(dir, "package.json"), '{"name":"local-smoke","private":true}');
  assert.equal(run("npm", "--version").toString().trim(), "11.21.3");
  const archive = join(dir, `primitivesystemsdev-first-worker-${pkg.version}.tgz`);
  run(process.execPath, join(import.meta.dirname, "pack.mjs"));
  const bytes = readFileSync(archive);
  const digest = hash("sha256", bytes);
  if (values.sha256 !== undefined) assert.equal(digest, values.sha256);
  if (values.tarball !== undefined) {
    assert(bytes.equals(readFileSync(values.tarball)), "Tarball differs from the local build");
  }
  // The first field and final path are common to BSD and GNU tar for these filenames.
  const entries = run("tar", "-tvzf", archive).toString().trimEnd().split("\n");
  const expected = new Map([
    ["package.json", new URL("./manifest.json", import.meta.url)],
    ["README.md", new URL("./README.md", import.meta.url)],
    ["LICENSE", new URL("LICENSE", root)],
    [guide, new URL("./forecast-skill.md", import.meta.url)],
    ...files.map(name => [name, new URL(name, root)]),
  ]);
  for (const line of entries) {
    const path = line.split(/\s+/).at(-1);
    const name = path.slice("package/".length);
    assert(path.startsWith("package/") && expected.has(name), "Unexpected entry " + path);
    assert.equal(line.slice(0, 10), name === cli ? "-rwxr-xr-x" : "-rw-r--r--", name);
    assert(run("tar", "-xOzf", archive, path).equals(readFileSync(expected.get(name))), name);
    expected.delete(name);
  }
  assert.deepEqual([...expected.keys()], [], "Missing archive files");

  run("npm", "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-save", archive);
  // Optional integrations do not install their frameworks.
  run(process.execPath, "--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import addon from "@primitivesystemsdev/first-worker/sv";
    import { existsSync } from "node:fs";
    assert(!existsSync("node_modules/nuxt"));
    assert.equal(addon.id, "first-worker");
    assert(!existsSync("node_modules/sv"));
    for (const path of ["examples/first-worker.mjs", "worker-pilot/replay.mjs", "package.json"]) {
      assert(existsSync(new URL(import.meta.resolve("@primitivesystemsdev/first-worker/" + path))));
    }
  `);
  // Register the installed OpenCode plugin with a host that offers only tool registration.
  run(process.execPath, "--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { existsSync } from "node:fs";
    import { resolve } from "node:path";
    import { pathToFileURL } from "node:url";
    import plugin from "@primitivesystemsdev/first-worker/server";
    assert(!existsSync("node_modules/@opencode"));
    assert.equal(import.meta.resolve("@primitivesystemsdev/first-worker/server"),
      pathToFileURL(resolve("node_modules/@primitivesystemsdev/first-worker/opencode/job-input/index.js")).href);
    const tools = new Map();
    const dispose = await plugin.setup({ tool: { async transform(register) {
      register({ add: tool => tools.set(tool.name, tool) });
      return { dispose: async () => tools.clear() };
    } } });
    assert.deepEqual([...tools.keys()].sort(), ["primitive_check_job_input", "primitive_choose_worker"]);
    const facts = {
      mayRunInRequest: false, existingQueueMeetsDeadline: false, mayRunInBrowser: false,
      sharedPrivateDisk: false, calculation: "standalone_typescript", jobSize: "small", data: "unknown",
    };
    const call = {
      sessionID: "session", agent: "build", messageID: "message", id: "call",
      signal: new AbortController().signal,
    };
    for (const [changes, path] of [
      [{ sharedPrivateDisk: true }, "local_worker"],
      [{ existingQueueMeetsDeadline: true }, "existing_queue"],
      [{}, "database_queue"],
    ]) {
      const { content } = await tools.get("primitive_choose_worker").execute({ ...facts, ...changes }, call);
      assert.equal(JSON.parse(content).path, path);
    }
    await dispose();
    assert.equal(tools.size, 0);
  `);
  // From here on, any command that loads the optional plugin exits 97 and fails its check.
  writeFileSync(join(dir, "node_modules", pkg.name, plugin), "process.exit(97);\n");
  const bin = join(dir, "node_modules/.bin/primitive-first-worker");
  const result = JSON.parse(run(bin, "--json"));
  assert.equal(result.csvsEqual, true);
  assert.deepEqual(result.cases.map(c => [c.requestId, c.records, c.rows]), [
    ["same", 1, 100000], ["changed", 2, 100000],
  ]);
  const input = execFileSync(bin, ["--check-input"], {
    cwd: dir, env, timeout: 10000, input: '{"orderId":"9007199254740993"}',
  });
  assert.equal(JSON.parse(input).ok, true);
  const placementDemo = JSON.parse(run(bin, "--where", "--demo"));
  assert.equal(placementDemo.path, "local_worker");
  assert.deepEqual(Object.keys(placementDemo).sort(), ["guide", "nextCheck", "path", "reason"]);
  const placement = (data) => JSON.parse(execFileSync(bin, ["--where"], {
    cwd: dir, env, timeout: 10000, input: JSON.stringify({
      existingQueueMeetsDeadline: false, mayRunInRequest: false, mayRunInBrowser: false,
      sharedPrivateDisk: false, calculation: "standalone_typescript", jobSize: "small", data,
    }),
  }));
  assert.equal(placement("non_sensitive").path, "compare_hosted");
  assert.equal(placement("unknown").path, "database_queue");
  const sizing = JSON.parse(run(bin, "--size", "60000", "4", "--demo"));
  assert.equal(sizing.firstOnTimeSlots, 3);
  assert.deepEqual(sizing.comparisons.map(c => c.late), [5, 1, 0, 0]);
  const measured = execFileSync(bin, ["--size", "3000", "2"], {
    cwd: dir, env, timeout: 10000, input: "0,2000\n500,2000\n",
  });
  assert.equal(JSON.parse(measured).firstOnTimeSlots, 2);
  run(bin, "--init");
  for (const name of starter) {
    assert(readFileSync(join(dir, "first-export", name)).equals(
      readFileSync(new URL("examples/first-export/" + name, root))
    ), name);
  }
  run(process.execPath, "--test", "--test-concurrency=1", "first-export/worker.test.mjs");
  // The CSV worker looks for its queue in the caller's directory.
  const runIn = (cwd, ...args) => execFileSync(process.execPath, args, {
    cwd, env, timeout: 30000, stdio: "pipe",
  });
  const noCounts = (error) => error.status === 1 && error.stdout.length === 0;
  const summary = (cwd, worker) => JSON.parse(runIn(cwd, worker, "summary"));
  const csv = join(dir, "first-export");
  assert.throws(() => summary(csv, "worker.mjs"), noCounts);
  assert(!readdirSync(csv).some(name => name.startsWith("first-export.sqlite")), "Summary created a CSV queue");
  // Simulate Nitro registration. Import from the installed archive in a fresh
  // Node process on each request, sharing just the generated worker's disk.
  const nuxtReceipt = expression => JSON.parse(run(process.execPath, "--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { pathToFileURL } from "node:url";
    import firstWorker from "@primitivesystemsdev/first-worker/nuxt";
    const config = {};
    firstWorker({}, { hook(name, fn) {
      assert.equal(name, "nitro:config");
      const disabled = { imports: false };
      fn(disabled);
      assert.equal(disabled.imports, false);
      fn(config);
    } });
    const entries = config.imports.imports;
    assert.deepEqual(entries.map(i => i.name), ["requestFirstExport", "readFirstExport"]);
    assert.equal(entries[0].from, entries[1].from);
    const { requestFirstExport, readFirstExport } = await import(pathToFileURL(entries[0].from));
    console.log(JSON.stringify(await ${expression}));
  `));
  const read = 'readFirstExport("november", "2026-11")';
  const requestExport = 'requestFirstExport("november", "2026-11")';
  assert.deepEqual(nuxtReceipt(read), { status: "unknown" });
  assert.deepEqual(nuxtReceipt('requestFirstExport("../bad", "2026-11")'), { status: "invalid" });
  assert.throws(() => summary(csv, "worker.mjs"), noCounts);
  assert.deepEqual(nuxtReceipt(requestExport), { status: "pending" });
  assert.deepEqual(nuxtReceipt(requestExport), { status: "pending" });
  assert.deepEqual(nuxtReceipt('readFirstExport("november", "2026-12")'), { status: "unknown" });
  assert.deepEqual(nuxtReceipt('requestFirstExport("november", "2026-12")'), { status: "unknown" });
  assert.deepEqual(nuxtReceipt(read), { status: "pending" });
  runIn(csv, "worker.mjs", "request", "november", "2026-11");
  assert.deepEqual(summary(csv, "worker.mjs"), { pending: 1, completed: 0 });
  const save = () => runIn(csv, "save-csv.mjs", "november", "2026-11", "november.csv");
  const delivered = join(csv, "november.csv");
  assert.throws(save, noCounts);
  assert(!readdirSync(csv).includes("november.csv"));
  runIn(csv, "worker.mjs", "work", "november");
  assert.deepEqual(nuxtReceipt(read), { status: "succeeded", rows: 100000 });
  assert.deepEqual(nuxtReceipt(requestExport), { status: "succeeded", rows: 100000 });
  const download = JSON.parse(save());
  const expectedCsv = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";
  assert.deepEqual(download, {
    id: "november", month: "2026-11", status: "saved", rows: 100000,
    bytes: 2377880, sha256: expectedCsv, file: "november.csv",
  });
  assert.throws(save, noCounts);
  assert.equal(hash("sha256", readFileSync(delivered)), expectedCsv);
  assert.deepEqual(summary(csv, "worker.mjs"), { pending: 0, completed: 1 });
  writeFileSync(join(dir, "report.mjs"), "export function sum({ a, b }) { return a + b; }");
  run(bin, "--init", "--from", "./report.mjs#sum");
  const job = "first-job/worker.mjs";
  assert.deepEqual(JSON.parse(run(process.execPath, job, "check-module")), { status: "loaded" });
  assert(!readdirSync(join(dir, "first-job")).some(name => name.startsWith("requests.sqlite")),
    "Module check created a queue");
  const request = () => JSON.parse(execFileSync(process.execPath, [job, "request", "sum-1"], {
    cwd: dir, env, timeout: 10000, input: '{"a":2,"b":3}',
  }));
  assert.deepEqual(request(), { id: "sum-1", status: "pending" });
  assert.deepEqual(JSON.parse(run(process.execPath, job, "pending")), { ids: ["sum-1"], more: false });
  const done = { id: "sum-1", status: "succeeded", bytes: 1, sha256: hash("sha256", "5") };
  assert.deepEqual(JSON.parse(run(process.execPath, job, "work-next")), done);
  assert.deepEqual(JSON.parse(run(process.execPath, job, "status", "sum-1")), done);
  assert.equal(run(process.execPath, job, "result", "sum-1").toString(), "5\n");
  assert.deepEqual(request(), done);
  assert.deepEqual(JSON.parse(run(process.execPath, job, "work-next", "--id", "sum-1")), done);
  assert.deepEqual(JSON.parse(run(process.execPath, job, "pending")), { ids: [], more: false });
  assert.deepEqual(JSON.parse(run(process.execPath, job, "work-next")), { status: "idle" });
  for (const ext of ["mjs", "d.mts"]) {
    assert(readFileSync(join(dir, "first-job/client." + ext)).equals(
      readFileSync(new URL("examples/function-client." + ext, root))
    ));
  }
  for (const [name, source] of [["route.mjs", "function-route.mjs.template"], ["route.d.mts", "function-route.d.mts"]]) {
    assert(readFileSync(join(dir, "first-job", name)).equals(readFileSync(new URL("examples/" + source, root))));
  }
  const invoke = (expression) => JSON.parse(run(process.execPath, "--input-type=module", "-e",
    `import { requestJob, readJobStatus, readJobStatusChecked, readJobResult } from "./first-job/client.mjs";
     console.log(JSON.stringify(await ${expression}));`));
  const prior = { ok: true, receipt: done };
  assert.deepEqual(invoke('readJobStatus("sum-1")'), prior);
  const confirm = (id, json) => invoke(
    `readJobStatusChecked(${JSON.stringify(id)}, Buffer.from(${JSON.stringify(json)}))`,
  );
  assert.deepEqual(confirm("sum-1", '{"a":2,"b":3}'), prior);
  assert.deepEqual(confirm("sum-1", '{"a":2, "b":3}'), { ok: false, outcome: "conflict" });
  assert.deepEqual(confirm("absent", '{"a":2,"b":3}'), { ok: false, outcome: "unknown" });
  assert.deepEqual(summary(dir, job), { pending: 0, completed: 1 });
  assert.deepEqual(invoke('readJobResult((await readJobStatus("sum-1")).receipt)'), { ok: true, value: 5 });
  assert(readFileSync(join(dir, "first-job/_serve.mjs")).equals(
    readFileSync(new URL("examples/own-function/serve.mjs", root))
  ));
  assert.deepEqual(invoke(`requestJob("sum-1", Buffer.from('{"a":2,"b":3}'))`), prior);
  const pending = { id: "sum-2", status: "pending" };
  assert.deepEqual(invoke(`requestJob("sum-2", Buffer.from('{"a":1,"b":4}'))`), { ok: true, receipt: pending });
  assert.deepEqual(JSON.parse(run(process.execPath, job, "pending", "--after", "sum-1")), { ids: ["sum-2"], more: false });
  assert.deepEqual(summary(dir, job), { pending: 1, completed: 1 });
  const selected = [job, "work-next", "--id", "sum-2", "--timeout-ms", "5000"];
  assert.deepEqual(JSON.parse(run(process.execPath, ...selected)), { ...done, id: "sum-2" });
  assert.deepEqual(JSON.parse(run(process.execPath, ...selected)), { ...done, id: "sum-2" });
  // A source edit must leave old receipts readable without accepting new work.
  writeFileSync(join(dir, "report.mjs"), "export function sum({ a, b }) { return a + b + 1; }");
  assert.deepEqual(request(), done);
  const queue = (worker) => execFileSync(process.execPath, [worker, "request", "sum-3"], {
    cwd: dir, env, timeout: 10000, input: '{"a":2,"b":3}', stdio: "pipe",
  });
  assert.throws(() => queue(job), (error) =>
    error.status === 1 && error.stderr.toString().includes("No new request saved"));
  assert.deepEqual(JSON.parse(run(process.execPath, job, "pending")), { ids: [], more: false });
  run(bin, "--init", "--from", "./report.mjs#sum", "--name", "v2");
  const revised = "first-job-v2/worker.mjs";
  assert.deepEqual(JSON.parse(queue(revised)), { id: "sum-3", status: "pending" });
  assert.deepEqual(summary(dir, revised), { pending: 1, completed: 0 });
  assert.deepEqual(JSON.parse(run(process.execPath, revised, "work-next")), {
    ...done, id: "sum-3", sha256: hash("sha256", "6"),
  });
  assert.equal(run(process.execPath, revised, "result", "sum-3").toString(), "6\n");
  assert.equal(run(process.execPath, job, "result", "sum-1").toString(), "5\n");
  assert.deepEqual(summary(dir, revised), { pending: 0, completed: 1 });
  assert.deepEqual(summary(dir, job), { pending: 0, completed: 2 });
  run(bin, "--init", "--example");
  const app = join(dir, "invoice-worker");
  const assertNoQueue = (message) => assert(
    !readdirSync(app, { recursive: true }).some(name => name.includes("requests.sqlite")), message);
  for (const name of route) {
    const installed = name.replace(/\.template$/, "");
    assert(readFileSync(join(app, installed)).equals(
      readFileSync(new URL("examples/invoice-job/" + name, root))
    ), name);
  }
  // A CommonJS server must be able to load the same route as an ESM server.
  execFileSync(process.execPath, ["--input-type=commonjs", "-e", `
    const assert = require("node:assert/strict");
    assert.equal(typeof require("./route.mjs").handleInvoiceRequest, "function");
    assert.equal(typeof require("./first-job/client.mjs").requestJobChecked, "function");
  `], { cwd: app, env, timeout: 10000 });
  assertNoQueue("Loading the handler saved a request");
  // Run the installed route test once. It must leave the generated queue alone.
  execFileSync(process.execPath, ["--test", "route.test.mjs"], { cwd: app, env, timeout: 90000 });
  assertNoQueue("The route test saved to the real queue");
  // Preview the packaged example without saving a request or advancing a pending one.
  const sample = readFileSync(join(app, "sample.json"));
  const example = (args, input) => execFileSync(process.execPath, args, {
    cwd: app, env, timeout: 10000, input, stdio: "pipe",
  });
  const report = '{"count":3,"total":250}';
  const preview = () => assert.equal(example([job, "preview"], sample).toString(), report + "\n");
  preview();
  const fromFile = (...args) => example([job, ...args, "--input-file", "sample.json"]);
  assert.equal(fromFile("preview").toString(), report + "\n");
  assertNoQueue("Preview saved a queue");
  assert.throws(() => summary(app, job), noCounts);
  assertNoQueue("Summary created a queue");
  assert.deepEqual(JSON.parse(example([job, "pending"])), { ids: [], more: false });
  assert.equal(example(["--input-type=module", "-e", `import { buildReport } from "./report.mts";
    import sample from "./sample.json" with { type: "json" };
    console.log(JSON.stringify(await buildReport(sample)));`]).toString(), report + "\n");
  assert.deepEqual(JSON.parse(fromFile("request", "demo-1")), { id: "demo-1", status: "pending" });
  // After a lost reply, check the original bytes. Checking should leave one pending job.
  const confirmed = (id, input) => JSON.parse(example([job, "confirm", id], input));
  const checkedResult = (id, input) => example([job, "result-checked", id], input);
  const checkedWork = input => JSON.parse(example([job, "work-checked", "demo-1"], input));
  const changed = Buffer.concat([sample, Buffer.from("\n")]);
  assert.deepEqual(confirmed("demo-1", sample), { id: "demo-1", status: "pending" });
  assert.throws(() => checkedResult("demo-1", sample), noCounts);
  assert.throws(() => checkedWork(changed), noCounts);
  assert.deepEqual(confirmed("demo-1", changed), { id: "demo-1", status: "conflict" });
  assert.throws(() => confirmed("absent", sample),
    error => noCounts(error) && error.stderr.toString().includes("No saved request has this ID."));
  preview();
  assert.deepEqual(JSON.parse(example([job, "pending"])), { ids: ["demo-1"], more: false });
  assert.deepEqual(summary(app, job), { pending: 1, completed: 0 });
  const built = { id: "demo-1", status: "succeeded", bytes: 23, sha256: hash("sha256", report) };
  assert.deepEqual(JSON.parse(fromFile("confirm", "demo-1")), { id: "demo-1", status: "pending" });
  assert.deepEqual(JSON.parse(fromFile("work-checked", "demo-1")), built);
  assert.deepEqual(checkedWork(sample), built);
  assert.equal(fromFile("result-checked", "demo-1").toString(), report + "\n");
  assert.deepEqual(JSON.parse(example([job, "work-next"])), { status: "idle" });
  assert.deepEqual(confirmed("demo-1", sample), built);
  assert.equal(checkedResult("demo-1", sample).toString(), report + "\n");
  assert.throws(() => checkedResult("demo-1", changed), noCounts);
  assert.throws(() => checkedResult("absent", sample), noCounts);
  assert.deepEqual(summary(app, job), { pending: 0, completed: 1 });
  assert.equal(example([job, "result", "demo-1"]).toString(), report + "\n");
  assert.deepEqual(JSON.parse(example(["--input-type=module", "-e", `import { readJobStatus } from "./first-job/client.mjs";
    console.log(JSON.stringify(await readJobStatus("demo-1")));`])), { ok: true, receipt: built });
  // Same ID, revised sum (a + b + 1), independent volume. Pickup cannot create a queue.
  run(bin, "--init", "--from", "./report.mjs#sum", "--name", "volume", "--separate-state");
  const separate = "first-job-volume/worker.mjs";
  assert.throws(() => runIn(dir, separate, "work-next"), noCounts);
  assert.deepEqual(JSON.parse(runIn(dir, separate, "prepare-state")), { status: "prepared" });
  assert.throws(() => runIn(dir, separate, "prepare-state"), noCounts);
  const volume = (args, input) => JSON.parse(execFileSync(process.execPath, [separate, ...args], {
    cwd: dir, env, timeout: 10000, input, stdio: "pipe",
  }));
  const timed = input => volume(["work-checked", "sum-1", "--timeout-ms", "5000"], input);
  const volumeInput = '{"a":4,"b":5}';
  volume(["request", "earlier"], '{"a":1,"b":1}');
  volume(["request", "sum-1"], volumeInput);
  // The original worker's sum-1 bytes must not pick up this volume's sum-1.
  assert.throws(() => timed('{"a":2,"b":3}'), noCounts);
  assert.deepEqual(summary(dir, separate), { pending: 2, completed: 0 });
  const volumeReceipt = { ...done, bytes: 2, sha256: hash("sha256", "10") };
  assert.deepEqual(timed(volumeInput), volumeReceipt);
  assert.deepEqual(timed(volumeInput), volumeReceipt);
  assert.throws(() => timed('{"a":2,"b":3}'), noCounts);
  assert.deepEqual(volume(["pending"]), { ids: ["earlier"], more: false });
  runIn(dir, separate, "work-next");
  assert.equal(runIn(dir, separate, "result", "earlier").toString(), "3\n");
  assert.equal(runIn(dir, separate, "result", "sum-1").toString(), "10\n");
  assert.equal(runIn(dir, job, "result", "sum-1").toString(), "5\n");
  // Stage and compare a saved .ts job through the installed bin without touching its queue.
  const staging = join(dir, "staging");
  mkdirSync(staging, { mode: 0o700 });
  writeFileSync(join(staging, "total.ts"),
    "export function total({ a, b }: { a: number; b: number }): number { return a + b; }");
  const local = (cmd, args, input) => execFileSync(cmd, args, {
    cwd: staging, env, timeout: 30000, input, stdio: "pipe",
  });
  const refused = (args, input, message) => assert.throws(() => local(bin, args, input), (error) =>
    noCounts(error) && error.stderr.toString().includes(message));
  assert.match(local(bin, ["--check-entry", "./total.ts#total"]).toString(), /Static ESM link passed/);
  assert.deepEqual(readdirSync(staging), ["total.ts"]);
  local(bin, ["--init", "--from", "./total.ts#total"]);
  assert.match(local(bin, ["--check-entry"]).toString(), /Static ESM link passed/);
  const original = '{"a":2,"b":3}';
  assert.deepEqual(JSON.parse(local(process.execPath, [job, "request", "total-1"], original)), {
    id: "total-1", status: "pending",
  });
  assert.deepEqual(JSON.parse(local(process.execPath, [job, "work-next", "--id", "total-1"])), {
    ...done, id: "total-1",
  });
  const saved = readdirSync(staging, { recursive: true }).filter(name => name.endsWith("requests.sqlite"));
  assert.equal(saved.length, 1);
  const queued = readFileSync(join(staging, saved[0]));
  const stage = ["--stage-job", "total-1", "measure", "review"];
  refused(stage, '{"a":2, "b":3}', "identical input bytes");
  // Staging needs an unused path, so this also proves the refusal left nothing behind.
  assert.equal(local(bin, stage, original).toString(),
    "Staged jobs/measure.ts locally from first-job/. Inspect all three job files before running them.\n");
  assert.deepEqual(JSON.parse(local(bin, ["--compare-job", "review"], original)), {
    mode: "local", matchesSavedResult: true, job: "measure",
  });
  // Only dispatch is checked here. Real CLI previews need a separate build.
  refused(["--check-preview", "review", "validate.json", "preview.json"], undefined,
    "VALIDATE_JSON is missing or unreadable.");
  const longer = ["--timeout-seconds", "120"];
  local(bin, ["--stage-job", "total-1", "measure", "slow", ...longer], original);
  refused(["--compare-job", "slow"], original, "same --timeout-seconds");
  assert.equal(JSON.parse(local(bin, ["--compare-job", "slow", ...longer], original)).matchesSavedResult, true);
  refused(["--check-preview", "slow", "validate.json", "preview.json", ...longer, "--max-credit-micro-usd", "18000"],
    undefined, "VALIDATE_JSON is missing or unreadable.");
  assert(readFileSync(join(staging, saved[0])).equals(queued), "Staging changed the queue");
  assert.deepEqual(summary(staging, job), { pending: 0, completed: 1 });
  // Pick up the same ID in a named queue without staging the earlier calculation.
  const otherCode = "export const multiply = ({ a, b }: {a: number, b: number}) => a * b;";
  writeFileSync(join(staging, "multiply.ts"), otherCode);
  local(bin, ["--init", "--from", "./multiply.ts#multiply", "--name", "v2"]);
  const otherWorker = "first-job-v2/worker.mjs";
  local(process.execPath, [otherWorker, "request", "total-1"], original);
  local(process.execPath, [otherWorker, "work-checked", "total-1"], original);
  const namedStage = ["--stage-job", "total-1", "measure", "v2-review", "--name"];
  refused([...namedStage, "missing"], original, "first-job-missing");
  assert.match(local(bin, [...namedStage, "v2"], original).toString(), /locally from first-job-v2\//);
  assert.equal(readFileSync(join(staging, "v2-review/jobs/calculation.ts"), "utf8"), otherCode);
  assert.equal(JSON.parse(local(bin, ["--compare-job", "v2-review"], original)).matchesSavedResult, true);
  assert(readFileSync(join(staging, saved[0])).equals(queued), "Named staging changed the original queue");
  // CommonJS apps can stage an ESM TypeScript file without renaming it or changing package type.
  const common = join(dir, "common");
  mkdirSync(common, { mode: 0o700 });
  const metadata = '{"private":true,"type":"commonjs"}';
  writeFileSync(join(common, "package.json"), metadata);
  const source = readFileSync(join(staging, "total.ts"));
  writeFileSync(join(common, "total.mts"), source);
  const inCommon = (args, input) => execFileSync(bin, args, {
    cwd: common, env, timeout: 30000, input, stdio: "pipe",
  });
  inCommon(["--init", "--from", "./total.mts#total"]);
  assert.match(inCommon(["--check-entry"]).toString(), /Static ESM link passed/);
  execFileSync(process.execPath, [job, "request", "total-1"], { cwd: common, env, input: original, timeout: 10000 });
  runIn(common, job, "work-next", "--id", "total-1");
  inCommon(stage, original);
  assert.deepEqual(readFileSync(join(common, "review/jobs/calculation.ts")), source);
  assert.equal(JSON.parse(inCommon(["--compare-job", "review"], original)).matchesSavedResult, true);
  assert.equal(readFileSync(join(common, "package.json"), "utf8"), metadata);
  assert.deepEqual(summary(common, job), { pending: 0, completed: 1 });
  // The completed invoice stages from its raw top-level array. Only the hosted input is wrapped.
  assert.deepEqual(JSON.parse(sample), [50, 75, 125]);
  const invoiceCode = readFileSync(join(app, "report.mts"));
  const invoiceQueuePath = join(app, "first-job", "requests.sqlite");
  const invoiceQueue = readFileSync(invoiceQueuePath);
  example([bin, "--stage-job", "demo-1", "measure", "review"], sample);
  const compareInvoice = input => example([bin, "--compare-job", "review"], input);
  assert.deepEqual(JSON.parse(compareInvoice(sample)), {
    mode: "local", matchesSavedResult: true, job: "measure",
  });
  // The same array with one extra newline is not the saved input.
  assert.throws(() => compareInvoice(changed), noCounts);
  const { inputEnvelope, inputSha256, sourceSha256, resultSha256 } =
    JSON.parse(readFileSync(join(app, "review/comparison.json")));
  assert.deepEqual({ inputEnvelope, inputSha256, sourceSha256, resultSha256 }, {
    inputEnvelope: "items", inputSha256: hash("sha256", sample),
    sourceSha256: hash("sha256", invoiceCode), resultSha256: built.sha256,
  });
  assert.deepEqual(JSON.parse(readFileSync(join(app, "review/jobs/measure.json"))), {
    name: "measure", timeoutSeconds: 30, maxAttempts: 1,
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array", items: { type: "number", minimum: -1_000_000_000, maximum: 1_000_000_000 },
          minItems: 1, maxItems: 1000,
        },
      },
      required: ["items"], additionalProperties: false,
    },
  });
  // The generated handler takes the wrapped input, refuses the raw array and returns the same report.
  assert.equal(example(["--input-type=module", "-e", `import assert from "node:assert/strict";
    import job from "./review/jobs/measure.ts";
    import items from "./sample.json" with { type: "json" };
    assert.throws(() => job.input.parse(items));
    console.log(JSON.stringify(await job.run(job.input.parse({ items }))));`]).toString(), report + "\n");
  assert(readFileSync(join(app, "review/jobs/calculation.ts")).equals(invoiceCode), "Staging changed the calculation");
  assert(readFileSync(join(app, "report.mts")).equals(invoiceCode), "Staging changed the original code");
  assert(readFileSync(join(app, "sample.json")).equals(sample), "Staging changed the sample");
  assert(readFileSync(invoiceQueuePath).equals(invoiceQueue), "Staging changed the invoice queue");
  assert.deepEqual(confirmed("demo-1", sample), built);
  assert.equal(checkedResult("demo-1", sample).toString(), report + "\n");
  assert.deepEqual(summary(app, job), { pending: 0, completed: 1 });
  // A new npm user can compare the installed sample without a checkout or account.
  run(bin, "--init", "--forecast");
  const project = join(dir, "forecast-worker");
  const forecastInput = readFileSync(join(project, "sample.json"));
  const forecastRun = (cmd, ...args) => execFileSync(cmd, args, {
    cwd: project, env, input: forecastInput, timeout: 30000, stdio: "pipe",
  });
  assert.deepEqual(JSON.parse(forecastRun(process.execPath, job, "request", "demo-1")), {
    id: "demo-1", status: "pending",
  });
  forecastRun(process.execPath, job, "work-next", "--id", "demo-1");
  assert.deepEqual(JSON.parse(forecastRun(process.execPath, job, "result", "demo-1")), {
    trials: 10000, stockouts: 623, totalShortfall: 9774,
  });
  forecastRun(bin, "--stage-job", "demo-1", "measure", "review");
  assert.deepEqual(JSON.parse(forecastRun(bin, "--compare-job", "review")), {
    mode: "local", matchesSavedResult: true, job: "measure",
  });
  assert.deepEqual(summary(project, job), { pending: 0, completed: 1 });
  const demo = mode => forecastRun(process.execPath, "route-demo.mjs", mode).toString().trim();
  assert.equal(demo("save"), '202 {"status":"pending"}');
  assert.equal(demo("read"), '202 {"status":"pending"}');
  forecastRun(process.execPath, job, "work-checked", "route-demo-1");
  assert.equal(demo("read"),
    '200 {"status":"succeeded","result":{"trials":10000,"stockouts":623,"totalShortfall":9774}}');
  assert.deepEqual(summary(project, job), { pending: 0, completed: 2 });
  console.log(pkg.name, pkg.version, digest, "offline checks passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
