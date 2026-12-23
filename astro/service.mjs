import { Jobs } from "@primitivesystemsdev/sdk";
import job from "./jobs/link-review.ts";

// Only call this from a trusted server after authenticating the editor.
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
  if (active?.activeVersionId !== version || settings?.maxAttempts !== job.maxAttempts ||
      settings?.timeoutSeconds !== job.timeoutSeconds) throw new Error("Check active job");
  return { client, version, target: projectId + "/" + version, label: "Hosted development job" };
}
