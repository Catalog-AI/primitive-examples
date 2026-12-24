import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { readJobResult, readJobStatusChecked, requestJobChecked } from "./first-job/client.mjs";

const file = (name: string) => new URL(name, import.meta.url);

// The host authorizes access and supplies both identifiers, never the model.
export function prepareReport(owner: string, key: string) {
  if (!owner || !key) throw new Error("An owner and stable request key are required.");
  const input = readFileSync(file("sample.json"));
  const job = readFileSync(file("first-job/job.json"));
  if (!isDeepStrictEqual(JSON.parse(job.toString()), {
    spec: "./report.ts#buildReport",
    sha256: hash("sha256", readFileSync(file("report.ts"))),
    state: "separate",
    queue: "first-job",
  })) throw new Error("Restore the reviewed report and worker definition.");

  const id = hash("sha256", JSON.stringify([owner, key, hash("sha256", job), hash("sha256", input)]));

  function authorize(approvedId: string) {
    if (approvedId !== id) throw new Error("The approved request does not match.");
    return async () => {
      const reply = await requestJobChecked(id, input);
      if (!reply.ok) return { id, status: reply.outcome };
      return { id, status: reply.receipt.status };
    };
  }

  async function check() {
    const reply = await readJobStatusChecked(id, input);
    if (!reply.ok) return { id, status: reply.outcome };
    if (reply.receipt.status === "pending") return { id, status: "pending" };
    const result = await readJobResult(reply.receipt);
    const value = result.ok && result.value;
    if (value && typeof value === "object" && "p95Ms" in value && typeof value.p95Ms === "number") {
      return { id, status: "succeeded", p95Ms: value.p95Ms };
    }
    return { id, status: "unavailable" };
  }

  return { id, authorize, check };
}
