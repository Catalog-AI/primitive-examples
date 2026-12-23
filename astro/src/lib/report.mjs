import { randomUUID } from "node:crypto";
import { input, revision, suggestion } from "./notes.mjs";
import job from "../../jobs/link-review.ts";

// One immutable request per session. A missing reply can leave an accepted run.
export async function prepare(session, target) {
  let row = await session.get("review");
  const reset = target.startsWith("local/") && row?.target.startsWith("local/") && target !== row.target;
  if (!row || reset) {
    row = { key: randomUUID(), revision, target, state: "ready" };
    session.set("review", row);
  }
  return row;
}

const matches = (run, version) => run?.job === job.name &&
  run.versionId === version && typeof run.id === "string" && /^run_[a-f0-9]{32}$/.test(run.id);

export async function submit(session, { client, target, version }) {
  const row = await session.get("review");
  if (!row || row.revision !== revision || row.target !== target ||
      !["ready", "uncertain"].includes(row.state)) return;
  try {
    const receipt = await client.runs.create(job.name, { input, idempotencyKey: row.key });
    if (matches(receipt, version)) {
      session.set("review", { ...row, state: "accepted", run: receipt.id });
    } else {
      session.set("review", { ...row, state: "review" });
    }
  } catch (error) {
    const state = error.status === 429 ? "limited" : error.status > 0 && error.status < 500 ? "review" : "uncertain";
    session.set("review", { ...row, state });
  }
}

export async function read(row, { client, target, version }) {
  if (!row || row.revision !== revision || row.target !== target) return { state: "stale" };
  if (!row.run) return { state: row.state };
  try {
    const run = await client.runs.get(row.run);
    if (!matches(run, version) || run.id !== row.run) return { state: "review" };
    if (run.status === "succeeded") return { state: "done", pair: suggestion(run.output) };
    if (["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status))
      return { state: "pending" };
    return { state: "stopped" };
  } catch (error) {
    return { state: error.status === 429 ? "limited" : "review" };
  }
}
