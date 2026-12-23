// An optional operator command. Never import this into a test runner.
import { hash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Jobs } from "@primitivesystemsdev/sdk";
import job from "./jobs/vitest-shards.ts";
import manifest from "./jobs/vitest-shards.json" with { type: "json" };
import { finish, load, save } from "./plan.mjs";

const origin = "https://primitivesystems.dev";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const digest = (request, quote) => hash("sha256", JSON.stringify({ request, quote }));
const isRun = (id) => typeof id === "string" && /^run_[a-f0-9]{32}$/.test(id);

class Stopped extends Error {}

function check(ok, message) {
  if (!ok) throw new Stopped(message);
}

async function quoteFor(client, scope) {
  const jobs = (await client.jobs.list()).items.filter((item) => item.name === job.name);
  const version = jobs[0]?.activeVersionId;
  const active = jobs[0]?.versions.find((v) => v.id === version);
  const { timeoutSeconds, maxAttempts } = job;
  check(jobs.length === 1 && /^ver_[a-f0-9]{32}$/.test(version) && active?.active === true &&
    active.name === job.name && typeof active.digest === "string" && /^[a-f0-9]{64}$/.test(active.digest) &&
    active.timeoutSeconds === timeoutSeconds && active.maxAttempts === maxAttempts &&
    isDeepStrictEqual(active.inputSchema, manifest.inputSchema),
    "Verify the active vitest-shards version and its execution settings");
  const { reservedSeconds, microUsdPerSecond, maxCreditMicroUsd } =
    await client.estimate({ timeoutSeconds, maxAttempts });
  const usage = await client.usage();
  check([reservedSeconds, microUsdPerSecond, maxCreditMicroUsd, usage.availableSeconds,
    usage.remainingProjectSeconds].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    reservedSeconds >= timeoutSeconds && usage.currency === "USD" &&
    microUsdPerSecond === usage.microUsdPerSecond && maxCreditMicroUsd === reservedSeconds * microUsdPerSecond,
    "Review the current estimate and usage");
  return {
    quote: { scope, job: job.name, version, digest: active.digest,
      timeoutSeconds, maxAttempts, reservedSeconds, maxCreditMicroUsd },
    available: Math.min(usage.availableSeconds, usage.remainingProjectSeconds) >= reservedSeconds,
  };
}

export async function step(client, action, dir, approval) {
  const request = load(dir);
  const sent = join(dir, "sent.json");
  const receipt = join(dir, "receipt.json");
  const previous = existsSync(sent) ? read(sent) : null;
  check(client.baseUrl === origin, "Unexpected API origin");
  check(["review", "submit", "recover", "read"].includes(action), "Unknown action");
  if (action === "submit") check(!previous && !existsSync(receipt), "Already attempted. Check Runs");
  if (action === "recover") check(previous && !existsSync(receipt), "Only recover a missing receipt");
  if (action === "read") check(previous && existsSync(receipt), "Missing receipt. Check Runs");

  const { workspaceId, projectId, environment, scopes } = await client.me();
  check(/^ws_[a-f0-9]{32}$/.test(workspaceId) && /^prj_[a-f0-9]{32}$/.test(projectId) &&
    environment === "development" && Array.isArray(scopes) && scopes.includes("read") &&
    scopes.every((s) => s === "read" || s === "run"), "Use a development project key with read or read and run");
  const scope = { workspaceId, projectId, environment };
  if (previous) {
    check(JSON.stringify(previous.quote.scope) === JSON.stringify(scope) &&
      previous.approval === digest(request, previous.quote), "Account or saved request changed");
  }

  if (action === "read") {
    const saved = read(receipt);
    check(saved.approval === previous.approval && isRun(saved.id), "Check the saved receipt");
    const run = await client.runs.get(saved.id);
    check(run.id === saved.id && run.job === job.name && run.versionId === previous.quote.version,
      "Receipt or job version changed");
    if (run.status === "succeeded") return finish(dir, request, run.output);
    check(["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status),
      "Run did not succeed. Check Runs");
    return { status: run.status };
  }

  check(scopes.includes("run"), "Check run permission");
  const { quote, available } = await quoteFor(client, scope);
  const token = digest(request, quote);
  if (action === "review") {
    return { ...quote, available, files: request.files.length, targetMs: request.targetMs,
      maxShards: request.input.maxShards, trials: request.input.trials, approval: token };
  }
  check(approval === token, "Review this exact request, version and estimate first");
  if (action === "submit") {
    check(available, "Insufficient time allowance");
    // Exclusive creation and flush happen before the only run POST.
    save(sent, { quote, approval, sentAt: Date.now() });
  } else {
    const age = Date.now() - previous.sentAt;
    check(previous.approval === token && Number.isSafeInteger(age) && age >= 0 && age < 3600000,
      "Reconcile the original request in Runs");
    // The original POST may already have reserved the remaining allowance.
  }

  const run = await client.runs.create(job.name, {
    input: request.input, idempotencyKey: "vitest-shards/" + request.key,
  });
  check(isRun(run.id), "No usable receipt. Check Runs");
  save(receipt, { id: run.id, approval });
  check(run.job === job.name && run.versionId === quote.version, "Version changed during submission");
  return { id: run.id };
}

if (import.meta.main) {
  const [action, dir, approval, ...extra] = process.argv.slice(2);
  try {
    check(dir && process.env.JOBS_API_KEY && !extra.length, "Check arguments and JOBS_API_KEY");
    const client = new Jobs({ baseUrl: origin, apiKey: process.env.JOBS_API_KEY, retries: 0, timeoutMs: 8000 });
    console.log(JSON.stringify(await step(client, action, dir, approval), null, 2));
  } catch (error) {
    // Do not print credentials, remote bodies or raw transport errors.
    console.error(error instanceof Stopped ? error.message : "Stopped. Check the saved request and Runs before retrying.");
    process.exitCode = 1;
  }
}
