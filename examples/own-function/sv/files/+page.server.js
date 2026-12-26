import { dev } from "$app/env";
import { error, fail } from "@sveltejs/kit";
import { invoice, workerState } from "./invoice.server.js";

function localOnly() {
  if (!dev) error(404);
}

export function load() {
  localOnly();
  return { worker: workerState() };
}

async function respond(save = false) {
  localOnly();
  const result = await invoice(save);
  return result.ok ? result : fail(503, result);
}

export const actions = {
  save: () => respond(true),
  check: () => respond()
};
