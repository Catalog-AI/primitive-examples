// An independent check of jobs/inventory-report.ts, using synthetic data only.
import { hash } from "node:crypto";
import { appendFileSync } from "node:fs";

const job = "inventory-report";
const runId = /^run_[a-f0-9]{32}$/;
const resourceId = /^[a-z]+_[a-f0-9]{32}$/;
const pending = ["queued", "starting", "running", "retry_wait", "cancel_requested"];
const terminal = ["succeeded", "failed", "timed_out", "cancelled"];

class Stop extends Error {}
function check(ok, message) {
  if (!ok) throw new Stop(message);
}

function simulate({ seed, stock, trials }) {
  let state = seed, stockouts = 0, shortfall = 0;
  for (let month = 0; month < trials; month++) {
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      state = (state * 48271) % 2147483647;
      demand += Math.floor((state * 21) / 2147483647);
    }
    if (demand > stock) {
      stockouts++;
      shortfall += demand - stock;
    }
  }
  return Buffer.from("stock,trials,stockouts,total_shortfall\n" +
    [stock, trials, stockouts, shortfall].join(",") + "\n");
}

export async function report(env, request = fetch) {
  const mode = env.REPORT_MODE ?? "preview";
  const count = env.REPORT_STOCK ?? "300";
  check(["preview", "submit", "read"].includes(mode), "Choose preview, submit or read.");
  check(/^(0|[1-9]\d{0,3}|10000)$/.test(count), "Use 0 to 10000 units.");
  const input = { seed: 41, stock: Number(count), trials: 100000 };
  const expected = simulate(input);
  const sha256 = hash("sha256", expected);
  const result = (status, id = "", verified = false) => ({
    "run-id": id, status, verified: String(verified), sha256,
  });
  if (mode === "preview") return result("preview");

  const { REPORT_KEY: key, REPORT_VERSION: version, REPORT_TARGET: target, REPORT_RUN: run } = env;
  check(key && resourceId.test(version) &&
    /^([a-z]+_[a-f0-9]{32}\/){2}(development|production)$/.test(target),
    "Provide the approved target, version and scoped key.");
  if (mode === "submit") {
    check(env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.REPORT_APPROVE === "true" &&
      /^\d+$/.test(env.GITHUB_REPOSITORY_ID) && /^\d+$/.test(env.GITHUB_RUN_ID) && !run,
      "Submission requires an approved manual workflow without an existing run ID.");
  } else {
    check(runId.test(run) && env.REPORT_APPROVE !== "true", "Read needs a saved run ID only.");
  }

  // Never follow a provider URL or put request/response contents in Actions logs.
  async function api(path, { submit = false, binary = false } = {}) {
    const headers = { Authorization: "Bearer " + key };
    if (submit) {
      headers["Content-Type"] = "application/json";
      // Re-running the same workflow keeps its ID. A fresh dispatch has a new one.
      headers["Idempotency-Key"] = `gha:${env.GITHUB_REPOSITORY_ID}:${env.GITHUB_RUN_ID}:inventory-report`;
    }
    const res = await request("https://primitivesystems.dev/v1" + path, {
      method: submit ? "POST" : "GET", headers, redirect: "error",
      body: submit ? JSON.stringify({ input }) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (res.status !== (submit ? 202 : 200)) {
      await res.body?.cancel().catch(() => {});
      throw new Stop("Read failed. Check access and retry later.");
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of res.body) {
      bytes += chunk.byteLength;
      check(bytes <= (binary ? expected.length : 1024 * 1024), "Response exceeded the size limit.");
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    return binary ? data : JSON.parse(data.toString("utf8"));
  }

  const me = await api("/me");
  check([me.workspaceId, me.projectId, me.environment].join("/") === target &&
    Array.isArray(me.scopes) && me.scopes.includes("read") &&
    me.scopes.includes("run") === (mode === "submit") &&
    me.scopes.every(s => s === "read" || s === "run"), "Check the target and project key scopes.");

  if (mode === "submit") {
    const { items } = await api("/jobs");
    const active = items.find(j => j.name === job && j.activeVersionId === version);
    const v = active?.versions.find(v => v.active && v.id === version);
    check(v?.name === job && v.timeoutSeconds === 1800 && v.maxAttempts === 2,
      "Check the approved version and attempt limits. Nothing submitted.");
    let receipt;
    try {
      receipt = await api("/jobs/inventory-report/runs", { submit: true });
    } catch {
      throw new Stop("Submission unconfirmed. Reconcile before retrying.");
    }
    check(typeof receipt?.id === "string" && runId.test(receipt.id),
      "Missing run ID. Reconcile before retrying.");
    if (receipt.job !== job || receipt.versionId !== version ||
        ![...pending, ...terminal].includes(receipt.status))
      return result("unexpected-receipt", receipt.id);
    return result(receipt.status, receipt.id);
  }

  const state = await api("/runs/" + run);
  check(state.id === run && state.job === job && state.versionId === version, "Unexpected report run.");
  if (pending.includes(state.status)) return result(state.status, run);
  check(state.status === "succeeded" && Number.isFinite(Date.parse(state.finishedAt)),
    "Report did not finish successfully.");
  const [file, extra] = state.artifacts.filter(f => f.id === state.output?.artifactId);
  check(file && !extra && typeof file.id === "string" && resourceId.test(file.id) && file.name === "inventory.csv" &&
    file.contentType === "text/csv" && file.size === expected.length &&
    file.digest === sha256 && Date.parse(file.expiresAt) > Date.now(), "Unexpected or expired report.");
  const bytes = await api("/artifacts/" + file.id + "/download", { binary: true });
  check(bytes.equals(expected) && Date.parse(file.expiresAt) > Date.now(), "Report changed or expired.");
  return result(state.status, run, true);
}

if (import.meta.main === undefined) throw new Error("Use Node 24.20+ on the 24.x line.");
if (import.meta.main) {
  try {
    const output = await report(process.env);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(output).map(([k,v]) => k + "=" + v + "\n").join(""));
    }
    console.log(`Inventory report ${output.status} verified=${output.verified} expected-sha256=${output.sha256}`);
    if (["unexpected-receipt", "failed", "timed_out", "cancelled"].includes(output.status)) {
      console.error("Check the saved run ID before another submission.");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Stop ? error.message : "Report check failed. Review the original request.");
    process.exitCode = 1;
  }
}
