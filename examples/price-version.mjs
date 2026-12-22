// Compare the active deployment to the same files reviewed locally.
// The API can still activate a different version between this read and a POST.
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const read = (ext) =>
  readFileSync(new URL("../jobs/prepared-prices." + ext, import.meta.url));
export const spec = JSON.parse(read("json"));
export const moduleDigest = hash("sha256", read("mjs"));

export async function checkVersion(jobs, version) {
  const { items } = await jobs.jobs.list();
  const job = items.find((item) => item.name === spec.name);
  const v = job?.versions.find((item) => item.id === version);
  if (
    v?.active !== true ||
    job.activeVersionId !== version ||
    v.name !== spec.name ||
    v.digest !== moduleDigest ||
    v.timeoutSeconds !== spec.timeoutSeconds ||
    v.maxAttempts !== spec.maxAttempts ||
    !isDeepStrictEqual(v.inputSchema, spec.inputSchema)
  )
    throw Error("Check the active job version.");
}
