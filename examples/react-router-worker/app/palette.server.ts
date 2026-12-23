import { execFile } from "node:child_process";
import { hash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createCookie, data, redirect } from "react-router";
import type { Receipt } from "../first-job/client.mjs";
import type { checkPalette } from "../jobs/palette";
import type { Route } from "./+types/palette";

// Load the generated client directly. Its worker lives next to it on disk,
// not next to the React Router server bundle.
function client(): Promise<typeof import("../first-job/client.mjs")> {
  const url = pathToFileURL(resolve("first-job/client.mjs")).href;
  return import(/* @vite-ignore */ url);
}

// A local browser namespace only. Use the authenticated account in a shared app.
const browser = createCookie("palette-browser", { httpOnly: true, sameSite: "lax", maxAge: 604800 });
async function workspace(request: Request) {
  const id = await browser.parse(request.headers.get("Cookie"));
  return typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

const jobId = (owner: string, ticket: string) => hash("sha256", owner + "/" + ticket);

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function action({ request }: Route.ActionArgs) {
  const owner = await workspace(request);
  if (!owner) return data({ error: "Enable cookies and reload this page." }, { status: 400 });
  const field = (await request.formData()).get("colors");
  const colors = typeof field === "string" && field.length <= 256
    ? field.trim().toLowerCase().split(/\s+/) : [];
  if (colors.length < 2 || colors.length > 24 || new Set(colors).size !== colors.length ||
      !colors.every(c => /^#[0-9a-f]{6}$/.test(c))) {
    return data({ error: "Enter 2 to 24 distinct six-digit hex colors, each starting with #." }, { status: 400 });
  }

  const bytes = Buffer.from(JSON.stringify(colors));
  const ticket = hash("sha256", bytes);
  const retry = (error: string) =>
    data({ error, input: colors.join(" ") }, { status: 503, headers: headers() });
  const worker = await client().catch(() => null);
  if (!worker) return retry("Check first-job/client.mjs. For a new project, run npm run setup:worker once.");
  const reply = await worker.requestJob(jobId(owner, ticket), bytes);
  if (!reply.ok) return retry("No receipt confirmed. Retry the same colors in the same order.");
  return redirect("/?report=" + ticket, { status: 303, headers: headers() });
}

async function result(receipt: Extract<Receipt, { status: "succeeded" }>) {
  const { stdout } = await promisify(execFile)(process.execPath,
    ["first-job/worker.mjs", "result", receipt.id],
    { encoding: "buffer", timeout: 10000, maxBuffer: 262145, env: {} });
  const json = stdout.subarray(0, -1);
  if (stdout.at(-1) !== 10 || json.length !== receipt.bytes || hash("sha256", json) !== receipt.sha256) {
    throw new Error("Result differs from the saved receipt");
  }
  return JSON.parse(json.toString("utf8")) as ReturnType<typeof checkPalette>;
}

export async function loader({ request }: Route.LoaderArgs) {
  const owner = await workspace(request);
  const response = new Headers(headers());
  if (!owner) response.set("Set-Cookie", await browser.serialize(randomUUID()));
  const ticket = new URL(request.url).searchParams.get("report");
  if (ticket === null) return data({ status: "form" as const }, { headers: response });
  if (owner && /^[0-9a-f]{64}$/.test(ticket)) {
    const worker = await client().catch(() => null);
    const reply = await worker?.readJobStatus(jobId(owner, ticket));
    if (reply?.ok) {
      if (reply.receipt.status === "pending") return data({ status: "pending" as const }, { headers: response });
      const report = await result(reply.receipt).catch(() => null);
      if (report) return data({ status: "done" as const, report }, { headers: response });
    }
  }
  // A failed lookup can mean a missing row or a temporary read error. Never enqueue on GET.
  return data({ status: "unavailable" as const }, { status: 503, headers: response });
}
