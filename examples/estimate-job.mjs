// Public documentation only. This example sends fixture values to one HTTPS
// origin. It does not load configuration, create a job, or request a payment.
import assert from "node:assert/strict";

const endpoint = "https://primitivesystems.dev/mcp";
const version = "2025-11-25";
let sequence = 0;
async function send(method, params, notification = false) {
  const message = { jsonrpc: "2.0", method, params };
  if (!notification) message.id = ++sequence;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      dnt: "1",
      "sec-gpc": "1",
      "content-type": "application/json",
      ...(method === "initialize" ? {} : { "mcp-protocol-version": version }),
    },
    body: JSON.stringify(message),
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, notification ? 202 : 200, method);
  if (notification) return;
  const reply = await response.json();
  assert.equal(reply.jsonrpc, "2.0");
  assert.equal(reply.id, message.id);
  assert(!reply.error && reply.result && !reply.result.isError, method);
  return reply.result;
}

const start = await send("initialize", {
  protocolVersion: version,
  capabilities: {},
  clientInfo: { name: "estimate-background-job", version: "1.0.0" },
});
assert.equal(start.protocolVersion, version);
await send("notifications/initialized", {}, true);
const { tools } = await send("tools/list", {});
const names = ["search", "fetch", "job_limits", "estimate_job", "get_example"];
assert.deepEqual(tools.map(({ name }) => name).sort(), [...names].sort());
for (const name of names) {
  const item = tools.find((t) => t.name === name);
  assert.equal(item?.annotations?.readOnlyHint, true, name);
  assert.equal(item.annotations.destructiveHint, false, name);
}
async function call(name, args = {}) {
  assert(names.includes(name));
  const result = await send("tools/call", { name, arguments: args });
  return result.structuredContent;
}

const { results } = await call("search", { query: "30 minute Next.js CSV export private file" });
const match = results.find(({ id }) => id === "/examples/nextjs-csv");
assert(match);
const page = await call("fetch", { id: match.id });
assert.equal(page.url, "https://primitivesystems.dev/examples/nextjs-csv");
const limits = await call("job_limits");
assert.equal(limits.internet, false);
assert.equal(limits.limits.timeoutSeconds, 3600);

// The hosted guide and the numeric tool response have differed during a rollout.
// Check the hosted schedule before using any number in a deadline calculation.
const guide = await call("fetch", { id: "/limits" });
assert.equal(guide.url, "https://primitivesystems.dev/limits");
assert.match(guide.text, /One active attempt per project and two across the service|Active attempts are limited to 1 per project and 2 across the service/i);
assert.match(guide.text, /10 unfinished runs per project, 20 per workspace and 100 across the service/);
const hosted = {
  projectConcurrency: 1, globalConcurrency: 2,
  projectBacklog: 10, workspaceBacklog: 20, backlog: 100,
};
const capacityMatches = Object.entries(hosted).every(([key, n]) => limits.limits[key] === n);

const recovery = await call("get_example", { example: "recovery" });
assert.equal(recovery.id, "/guides/idempotency");

// Exactly 300 submissions. Only 30 have a second attempt.
const policy = { timeoutSeconds: 600, maxAttempts: 2 };
const once = { ...policy, runs: 270, attemptSeconds: [600] };
const twice = { ...policy, runs: 30, attemptSeconds: [600, 20] };
const single = await call("estimate_job", once);
const retry = await call("estimate_job", twice);
const work = ({ runs, attemptSeconds }) => runs * attemptSeconds.reduce((sum, n) => sum + n, 0);
const executionSeconds = work(once) + work(twice);
const minimumElapsedSeconds = executionSeconds / hosted.projectConcurrency;
assert.equal(minimumElapsedSeconds, 180600);
assert.equal(single.billedSecondsPerRun, 600);
assert.equal(retry.billedSecondsPerRun, 660);
assert.equal(retry.holdUsdPerRun, 0.132);
assert.equal(retry.chargeUsdPerRun, 0.066);
assert.equal(single.reservedSecondsPerRun, 1320);
const totalUsd = single.totalUsdBeforeCreditsAndTax + retry.totalUsdBeforeCreditsAndTax;
assert.equal(totalUsd, 18.18);
assert.equal(single.holdUsdPerRun, 0.132);
// These separate examples use hypothetical times, independent of the 300 exports.
const simulation = await call("estimate_job", {
  timeoutSeconds: 120, maxAttempts: 2, attemptSeconds: [1],
});
assert.equal(simulation.reservedSecondsPerRun, 360);
assert.equal(simulation.holdUsdPerRun, 0.036);
assert.equal(simulation.chargeUsdPerRun, 0.006);
const longer = await call("estimate_job", {
  timeoutSeconds: 1800, maxAttempts: 2, attemptSeconds: [1500],
});
assert.equal(longer.reservedSecondsPerRun, 3720);
assert.equal(longer.holdUsdPerRun, 0.372);
assert.equal(longer.chargeUsdPerRun, 0.15);
const monthlyReports = await call("estimate_job", {
  timeoutSeconds: 1800, maxAttempts: 2, attemptSeconds: [1200], runs: 2,
});
assert.equal(monthlyReports.reservedSecondsPerRun, 3720);
assert.equal(monthlyReports.holdUsdPerRun, 0.372);
assert.equal(monthlyReports.chargeUsdPerRun, 0.12);
console.log(JSON.stringify({
  guide: page.url,
  recovery: "https://primitivesystems.dev" + recovery.id,
  internet: limits.internet,
  maximumAttemptSeconds: limits.limits.timeoutSeconds,
  oneProject: {
    source: guide.url,
    ...hosted,
    jobLimitsMatchesGuide: capacityMatches,
    minimumElapsedSeconds,
    minimumSlotsFor24Hours: Math.ceil(executionSeconds / (24 * 3600)),
  },
  totalBilledSeconds: once.runs * single.billedSecondsPerRun + twice.runs * retry.billedSecondsPerRun,
  totalUsdBeforeCreditsAndTax: totalUsd,
  holdUsdForOneSubmission: single.holdUsdPerRun,
  hypotheticalInventoryRuns: {
    fixture: { holdUsd: simulation.holdUsdPerRun, usageUsd: simulation.chargeUsdPerRun },
    longerJob: { holdUsd: longer.holdUsdPerRun, usageUsd: longer.chargeUsdPerRun },
    twoReports: { holdUsdPerRun: monthlyReports.holdUsdPerRun, usageUsd: 2 * monthlyReports.chargeUsdPerRun },
  },
}, null, 2));
