import { defineHandler, HTTPError } from "nitro";
import { getRouterParam } from "nitro/h3";
import { worker } from "../../worker.ts";

// One immutable, synthetic batch per site in this private, single-user example.
const snapshots = {
  east: { region: "East", budgetMs: 200, durationsMs: [85, 200, 230] },
  west: { region: "West", budgetMs: 200, durationsMs: [90, 110, 140, 175] },
};

export default defineHandler(async event => {
  const id = getRouterParam(event, "site");
  if (id !== "east" && id !== "west") throw new HTTPError({ status: 404 });
  const save = event.req.method === "PUT";
  if (!save && event.req.method !== "GET") throw new HTTPError({ status: 405 });

  const receipt = await worker([save ? "request" : "status", id], save ? snapshots[id] : undefined);
  if (!receipt || typeof receipt !== "object" || !("id" in receipt) ||
      receipt.id !== id || !("status" in receipt)) throw new HTTPError({ status: 503 });

  const headers = { "Cache-Control": "no-store", Location: event.url.pathname };
  if (receipt.status === "pending") return Response.json(receipt, { status: 202, headers });
  if (receipt.status !== "succeeded") throw new HTTPError({ status: 503 });
  const result = await worker(["result", id]);
  return Response.json({ ...receipt, result }, { headers });
});
