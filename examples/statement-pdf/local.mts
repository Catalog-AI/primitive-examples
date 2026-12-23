import { hash } from "node:crypto";
import { readJobResult, readJobStatus, requestJob } from "./first-job-statements/client.mjs";
import { parse, render } from "./jobs/statements.ts";

// Only the worker calls this export. Keep the saved value within 256 KiB of JSON.
export async function renderStatement(value: unknown) {
  const pdf = await render(parse(value), new AbortController().signal);
  return Buffer.from(pdf).toString("base64");
}

const headers = { "Cache-Control": "private, no-store" };
const empty = (status: number) => new Response(null, { status, headers });

// The app loads one immutable revision for this viewer, or null if any site is off limits.
export async function statementResponse(
  method: string,
  loadApproved: () => Promise<ReturnType<typeof parse> | null>,
) {
  if (method !== "POST" && method !== "GET") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, GET" } });
  }
  const snapshot = await loadApproved();
  if (!snapshot) return empty(404);

  // The same account, month and ordered snapshot bytes select the same local job.
  let input: string;
  try {
    input = JSON.stringify(parse(snapshot));
  } catch {
    return empty(409);
  }
  const id = hash("sha256", input);
  const reply = method === "POST" ? await requestJob(id, Buffer.from(input)) : await readJobStatus(id);
  if (!reply.ok) return empty(503);
  if (reply.receipt.status === "pending") return empty(202);
  if (method === "POST") return empty(200);

  const result = await readJobResult(reply.receipt);
  if (!result.ok || typeof result.value !== "string") return empty(503);
  const pdf = Buffer.from(result.value, "base64");
  if (pdf.toString("base64") !== result.value || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    return empty(503);
  }

  // The viewer may have lost access while we read the saved result.
  if (JSON.stringify(await loadApproved()) !== input) return empty(404);
  return new Response(pdf, {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="statements.pdf"',
    },
  });
}
