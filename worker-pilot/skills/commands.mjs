// Examples commit from docs/plugins.md. Commands target GitHub CLI 2.94.0.
export const revision = "99ba210e9deef9ef9806b7b00c817ae5c70b77cf";

export const guides = Object.freeze([
  Object.freeze({ id: "first-node-csv-worker", label: "Node.js" }),
  Object.freeze({ id: "first-fastapi-worker", label: "FastAPI" }),
  Object.freeze({ id: "first-django-worker", label: "Django" }),
  Object.freeze({ id: "first-nextjs-export", label: "Next.js" }),
  Object.freeze({ id: "first-pydantic-ai-worker", label: "Pydantic AI" }),
  Object.freeze({ id: "approved-job-receipt", label: "AI SDK" }),
]);

export const clients = Object.freeze([
  Object.freeze({ id: "codex", label: "Codex" }),
  Object.freeze({ id: "claude-code", label: "Claude Code" }),
  Object.freeze({ id: "github-copilot", label: "GitHub Copilot" }),
  Object.freeze({ id: "cursor", label: "Cursor" }),
  Object.freeze({ id: "opencode", label: "OpenCode" }),
  Object.freeze({ id: "amp", label: "Amp" }),
  Object.freeze({ id: "kiro-cli", label: "Kiro CLI" }),
  Object.freeze({ id: "junie", label: "JetBrains Junie" }),
  Object.freeze({ id: "windsurf", label: "Devin Local (Windsurf)" }),
  Object.freeze({ id: "cline", label: "Cline" }),
  Object.freeze({ id: "gemini-cli", label: "Gemini CLI" }),
]);

const examplesSource = { repository: "primitivesystemsdev/examples", commit: revision };
const sources = new Map([
  ["first-node-csv-worker", examplesSource],
  ["first-fastapi-worker", examplesSource],
  ["first-django-worker", examplesSource],
  ["first-pydantic-ai-worker", examplesSource],
  ["approved-job-receipt", examplesSource],
  // This guide has its own repository and is not in the examples release.
  ["first-nextjs-export", {
    repository: "primitivesystemsdev/nextjs-background-jobs",
    commit: "0b067c9b052f55c4236d2bec45bda9f758e9cc48",
  }],
]);
const folders = new Map([
  ["codex", ".agents"],
  ["claude-code", ".claude"],
  ["github-copilot", ".agents"],
  ["cursor", ".agents"],
  ["opencode", ".agents"],
  ["amp", ".agents"],
  ["kiro-cli", ".kiro"],
  ["junie", ".junie"],
  ["windsurf", ".windsurf"],
  ["cline", ".agents"],
  ["gemini-cli", ".agents"],
]);

export function choose(guideId, clientId) {
  if (!sources.has(guideId)) throw new TypeError("Unknown guide ID");
  if (!folders.has(clientId)) throw new TypeError("Unknown client ID");
  const { repository, commit } = sources.get(guideId);
  const skill = `skills/${guideId}`;
  return {
    preview: `gh skill preview ${repository} ${skill}@${commit}`,
    install: `gh skill install ${repository} ${skill} --pin ${commit} --scope project --agent ${clientId}`,
    list: `gh skill list --scope project --agent ${clientId}`,
    file: `${folders.get(clientId)}/${skill}/SKILL.md`,
    source: `https://github.com/${repository}/blob/${commit}/${skill}/SKILL.md`,
  };
}
