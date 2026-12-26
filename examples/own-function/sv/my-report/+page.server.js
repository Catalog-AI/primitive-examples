import { dev } from "$app/env";
import { error, fail } from "@sveltejs/kit";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// One reviewed report for a single developer. No paths, IDs or input from the form.
const id = "latency-1";
const fromApp = createRequire(resolve("package.json"));

/** @typedef {Pick<import("@sveltejs/kit").RequestEvent, "url" | "request" | "getClientAddress">} LocalEvent */

/** @param {LocalEvent} event */
function localOnly(event) {
  if (!dev || event.url.hostname !== "127.0.0.1" ||
      !["127.0.0.1", "::ffff:127.0.0.1"].includes(event.getClientAddress())) {
    error(404);
  }
}

/** @param {LocalEvent} event */
export function load(event) {
  localOnly(event);
  return { id };
}

/** @param {LocalEvent} event */
async function report(event, save = false) {
  localOnly(event);
  if (event.request.headers.get("origin") !== event.url.origin) error(403);

  try {
    const client = fromApp("../my-report/first-job/client.mjs");
    const input = await readFile("../my-report/sample.json");
    const reply = save
      ? await client.requestJobChecked(id, input)
      : await client.readJobStatusChecked(id, input);
    if (!reply.ok) {
      if (reply.outcome === "conflict") {
        return fail(409, { message: "Stop. The saved input or report definition differs." });
      }
      return fail(503, { message: "Request unconfirmed. Check the original folder and input." });
    }
    if (reply.receipt.status === "pending") return { message: "Saved. Waiting for the worker." };

    const result = await client.readJobResult(reply.receipt);
    if (!result.ok) return fail(503, { message: "Could not verify the saved result." });

    // Adapt this check and summary together. Keep every other field on the server.
    const { requests, p95Ms, overBudget } = result.value ?? {};
    if (!Number.isSafeInteger(requests) || requests < 1 ||
        !Number.isFinite(p95Ms) || p95Ms < 0 ||
        !Number.isSafeInteger(overBudget) || overBudget < 0 || overBudget > requests) {
      return fail(422, { message: "Unexpected report format." });
    }
    return { message: `${requests} requests. p95 ${p95Ms} ms. ${overBudget} over budget.` };
  } catch {
    return fail(503, { message: "Check the worker and input. If you tried saving, check before retrying." });
  }
}

export const actions = {
  /** @param {LocalEvent} event */
  save: event => report(event, true),
  /** @param {LocalEvent} event */
  check: event => report(event)
};
