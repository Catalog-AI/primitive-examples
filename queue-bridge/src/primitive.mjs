// Optional server-side wiring. Keep this module out of the job bundle.
// The bridge controls the retry budget. One call here means one SDK attempt.
import { Jobs } from "@primitivesystemsdev/sdk";

export function primitiveTarget({
  apiKey,
  baseUrl,
  projectId,
  environment,
  expectedVersionId,
  compare = true,
}) {
  if (
    ![apiKey, baseUrl, projectId, environment, expectedVersionId].every(
      (v) => typeof v === "string" && v.length,
    )
  ) {
    throw new Error(
      "Supply the server credential, origin, project, environment and reviewed version",
    );
  }
  return {
    client: new Jobs({ apiKey, baseUrl, retries: 0, timeoutMs: 10_000 }),
    projectId,
    environment,
    expectedVersionId,
    compare,
  };
}
