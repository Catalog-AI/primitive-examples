import { isDeepStrictEqual } from "node:util";
import { Jobs } from "@primitivesystemsdev/sdk";
import job from "./jobs/link-review.ts";
import manifest from "./jobs/link-review.json" with { type: "json" };

// Top-level digest from the reviewed offline preview. Never learn it from the server.
const reviewedDigest = "61ffa30281cf51544596bf19b72f8ddf044cfab48c852aed57fe9d28f40fd560";

// Call per request on the trusted server after authorizing the editor. Do not cache.
// Neither npm start nor the tests pass a project credential.
export async function hosted({ apiKey, workspaceId, projectId, version }) {
  if (!apiKey || !/^ws_[a-f0-9]{32}$/.test(workspaceId) ||
      !/^prj_[a-f0-9]{32}$/.test(projectId) || !/^ver_[a-f0-9]{32}$/.test(version))
    throw new Error("Choose a development workspace, project and version first");
  const client = new Jobs({ apiKey, baseUrl: "https://primitivesystems.dev", retries: 0 });
  const me = await client.me();
  if (me.workspaceId !== workspaceId || me.projectId !== projectId ||
      me.environment !== "development" || !["read", "run"].every(s => me.scopes.includes(s)) ||
      me.scopes.length !== 2) throw new Error("Wrong project or permissions");
  const active = (await client.jobs.list()).items.find(item => item.name === job.name);
  const settings = active?.versions.find(v => v.id === version);
  if (active?.activeVersionId !== version || settings?.active !== true ||
      settings.name !== job.name || settings.maxAttempts !== job.maxAttempts ||
      settings.timeoutSeconds !== job.timeoutSeconds) throw new Error("Check active job and settings");
  if (settings.digest !== reviewedDigest)
    throw new Error("Check active job bundle digest against the reviewed preview");
  if (!manifest.inputSchema || !isDeepStrictEqual(settings.inputSchema, manifest.inputSchema))
    throw new Error("Check active job input schema against the reviewed manifest");
  return { client, version, target: projectId + "/" + version, label: "Hosted development job" };
}
