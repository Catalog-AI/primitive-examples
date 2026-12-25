// Offline: real Genkit, a scripted local model and a disposable copy of the worker.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import type { MessageData } from "genkit/beta";
import { forecastOutput, type ForecastGrant } from "./forecast.mts";

const key = "route-demo-1";
const sample = '{ "seed": 2026, "stock": 350, "trials": 10000 }\n';
const succeeded = { status: "succeeded", result: { stockoutPercent: 6.23 } };

// Copy only the generated modules and their input files. Never copy a queue.
function copyExample(t: TestContext) {
  const here = import.meta.dirname;
  const dir = mkdtempSync(join(here, ".forecast-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = "forecast-worker";
  const job = join(worker, "first-job");
  for (const folder of [worker, job]) {
    assert.ok(lstatSync(join(here, folder)).isDirectory());
    mkdirSync(join(dir, folder));
  }
  const files = [
    "forecast.mts",
    ...["forecast.ts", "package.json", "sample.json"].map(name => join(worker, name)),
    ...["worker.mjs", "client.mjs", "route.mjs", "_serve.mjs", "check-job-input.mjs", "job.json"]
      .map(name => join(job, name)),
  ];
  for (const file of files) {
    const original = join(here, file);
    assert.ok(lstatSync(original).isFile());
    copyFileSync(original, join(dir, file));
  }
  return dir;
}

function toolReply(messages: MessageData[]) {
  const replies = messages.flatMap(({ content }) =>
    content.flatMap((part) => (part.toolResponse ? [part.toolResponse.output] : [])));
  assert.equal(replies.length, 1);
  return forecastOutput.parse(replies[0]);
}

async function setup(t: TestContext) {
  const dir = copyExample(t);
  const example: typeof import("./forecast.mts") = await import(pathToFileURL(join(dir, "forecast.mts")).href);

  // Synthetic app state. Tests change it between steps.
  const grant: ForecastGrant = { owner: "test-owner", key, input: Buffer.from(sample), saveApproved: false };
  const access = { lookupsLeft: Infinity };
  const actions: string[] = [];
  const { ai, save, check } = example.createForecast({
    owner: "test-owner",
    async resolve(action) {
      actions.push(action);
      return access.lookupsLeft-- > 0 ? { ...grant } : null;
    },
  });

  // Calls the one tool it is offered, then stops.
  const model = ai.defineModel(
    { name: "local/scripted", supports: { multiturn: true, tools: true } },
    async ({ messages, tools }) => {
      if (messages.at(-1)?.role === "tool") {
        return { finishReason: "stop", message: { role: "model", content: [{ text: "Done." }] } };
      }
      const tool = tools?.[0];
      assert.ok(tool);
      const toolRequest = { name: tool.name, ref: "call-1", input: {} };
      return { finishReason: "stop", message: { role: "model", content: [{ toolRequest }] } };
    },
  );

  const requestSave = () => ai.generate({ model, tools: [save], prompt: "Save the forecast." });

  async function resumeSave(paused: Awaited<ReturnType<typeof requestSave>>) {
    const interrupt = paused.interrupts[0];
    assert.ok(interrupt);
    const restart = [save.restart(interrupt, interrupt.metadata?.interrupt)];
    const messages = structuredClone(paused.messages); // Each attempt starts from the same history.
    const resumed = await ai.generate({ model, tools: [save], messages, resume: { restart } });
    return toolReply(resumed.messages);
  }

  async function checkSaved() {
    const checked = await ai.generate({ model, tools: [check], prompt: "Check the forecast." });
    return toolReply(checked.messages);
  }

  function runWorker() {
    const cwd = join(dir, "forecast-worker", "first-job");
    const args = ["worker.mjs", "work-checked", key, "--timeout-ms", "60000"];
    execFileSync(process.execPath, args, { cwd, env: {}, input: sample, stdio: "pipe", timeout: 70_000 });
  }

  const databaseExists = () => existsSync(join(dir, "forecast-worker", "first-job", "requests.sqlite"));
  return { grant, access, actions, requestSave, resumeSave, checkSaved, runWorker, databaseExists };
}

// With access allowed, a check replies "unknown" when nothing was saved.
const nothingSaved = { status: "unknown" };

test("the first call pauses for approval and saves nothing", async (t) => {
  const app = await setup(t);
  const paused = await app.requestSave();

  assert.equal(paused.interrupts.length, 1);
  assert.equal(paused.interrupts[0].toolRequest.name, "save_forecast");
  assert.deepEqual(Object.keys(paused.interrupts[0].metadata?.interrupt ?? {}), ["approvalId"]);
  assert.ok(!JSON.stringify(paused.messages).includes(key));
  assert.deepEqual(app.actions, ["read"]);
  assert.deepEqual(await app.checkSaved(), nothingSaved);
  assert.equal(app.databaseExists(), false);
});

test("resuming without the app's permission uses up the attempt", async (t) => {
  const app = await setup(t);
  const paused = await app.requestSave();
  assert.deepEqual(await app.resumeSave(paused), { status: "not_found" });

  app.grant.saveApproved = true;
  assert.deepEqual(await app.resumeSave(paused), { status: "unknown" });
  assert.deepEqual(await app.checkSaved(), nothingSaved);
  assert.equal(app.databaseExists(), false);
});

const changes = {
  owner: { owner: "other-owner" },
  key: { key: "route-demo-2" },
  bytes: { input: Buffer.from(sample.trim()) }, // Same JSON, different bytes.
};
for (const [name, change] of Object.entries(changes)) {
  test(`changed ${name} after the pause cannot be saved`, async (t) => {
    const app = await setup(t);
    const original = { ...app.grant };
    const paused = await app.requestSave();

    Object.assign(app.grant, change, { saveApproved: true });
    assert.deepEqual(await app.resumeSave(paused), { status: "not_found" });
    assert.equal(app.databaseExists(), false);
    Object.assign(app.grant, original);
    assert.deepEqual(await app.checkSaved(), nothingSaved);
    assert.equal(app.databaseExists(), false);
  });
}

test("resuming one approval twice only attempts one save", async (t) => {
  const app = await setup(t);
  const paused = await app.requestSave();
  app.grant.saveApproved = true;

  const replies = await Promise.all([app.resumeSave(paused), app.resumeSave(paused)]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), ["pending", "unknown"]);
  assert.equal(app.actions.filter((action) => action === "save").length, 1);
  assert.deepEqual(await app.checkSaved(), { status: "pending" });
});

test("access revoked before the final read hides the saved result", async (t) => {
  const app = await setup(t);
  const paused = await app.requestSave();
  app.grant.saveApproved = true;
  assert.deepEqual(await app.resumeSave(paused), { status: "pending" });
  app.runWorker();

  app.actions.length = 0;
  app.access.lookupsLeft = 1; // Allow the first lookup, then deny the final one.
  assert.deepEqual(await app.checkSaved(), { status: "not_found" });
  assert.deepEqual(app.actions, ["read", "read"]);

  app.access.lookupsLeft = Infinity;
  assert.deepEqual(await app.checkSaved(), succeeded);
});
