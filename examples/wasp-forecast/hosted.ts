import { Jobs } from "@primitivesystemsdev/sdk";
import { result } from "./jobs/model.js";
import type { Runner } from "./local.js";

const job = "demand-forecast";

export function hosted(env = process.env): Runner | undefined {
  const {
    FORECAST_WORKSPACE_ID: workspace,
    FORECAST_ENVIRONMENT: environment,
    FORECAST_PROJECT_ID: project,
    FORECAST_VERSION_ID: version,
    JOBS_API_URL: origin,
    JOBS_API_KEY: key,
  } = env;
  if (
    env.FORECAST_HOSTED !== "enabled" ||
    !workspace ||
    !environment ||
    !project ||
    !version ||
    !origin ||
    !key
  ) {
    return undefined;
  }
  let client: Jobs;
  try {
    client = new Jobs({ apiKey: key, baseUrl: origin, retries: 0, timeoutMs: 8_000 });
  } catch (error) {
    // A rejected optional origin must leave the local path available.
    if (error instanceof TypeError) return undefined;
    throw error;
  }
  return {
    target: JSON.stringify([client.baseUrl, workspace, project, environment, job, version]),
    async step({ id, input, runId }) {
      const scope = await client.me();
      if (
        scope.workspaceId !== workspace ||
        scope.projectId !== project ||
        scope.environment !== environment
      )
        return { state: "stopped" };
      if (!runId) {
        const active = (await client.jobs.list()).items.find((item) => item.name === job);
        if (active?.activeVersionId !== version) return { state: "stopped" };
        // A lost POST response leaves runId null. Never change this key or
        // generate a replacement run. Reissue only the original request.
        const receipt = await client.runs.create(job, {
          input,
          idempotencyKey: `forecast:${id}`,
        });
        if (
          typeof receipt.id !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.id) ||
          receipt.job !== job
        ) {
          return { state: "stopped" };
        }
        // Activation may race admission. Keep the accepted ID for GET-only
        // rechecks even when this run cannot supply an approved result.
        if (receipt.versionId !== version) return { state: "stopped", runId: receipt.id };
        return { state: "pending", runId: receipt.id };
      }
      const run = await client.runs.get(runId);
      if (run.id !== runId || run.job !== job || run.versionId !== version) {
        return { state: "stopped" };
      }
      switch (run.status) {
        case "queued":
        case "starting":
        case "running":
        case "retry_wait":
          return { state: "pending", runId };
        case "succeeded": {
          const parsed = result.safeParse(run.output);
          if (!parsed.success || parsed.data.seed !== input.seed) return { state: "stopped" };
          return { state: "ready", result: parsed.data };
        }
        default:
          return { state: "stopped" };
      }
    },
  };
}
