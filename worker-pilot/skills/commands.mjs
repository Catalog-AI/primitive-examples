// Pinned commit from docs/plugins.md. Commands target GitHub CLI 2.94.0.
export const revision = "0519b5bfbf3d85bc0c60209a27fa8f81e899cce5";

export const guides = Object.freeze([
  Object.freeze({ id: "first-node-csv-worker", label: "Node.js" }),
  Object.freeze({ id: "first-fastapi-worker", label: "FastAPI" }),
  Object.freeze({ id: "first-django-worker", label: "Django" }),
]);

export const clients = Object.freeze([
  Object.freeze({ id: "codex", label: "Codex" }),
  Object.freeze({ id: "claude-code", label: "Claude Code" }),
  Object.freeze({ id: "github-copilot", label: "GitHub Copilot" }),
  Object.freeze({ id: "cursor", label: "Cursor" }),
  Object.freeze({ id: "opencode", label: "OpenCode" }),
  Object.freeze({ id: "amp", label: "Amp" }),
  Object.freeze({ id: "kiro-cli", label: "Kiro CLI" }),
]);

const repository = "primitivesystemsdev/examples";
const folders = new Map([
  ["codex", ".agents"],
  ["claude-code", ".claude"],
  ["github-copilot", ".agents"],
  ["cursor", ".agents"],
  ["opencode", ".agents"],
  ["amp", ".agents"],
  ["kiro-cli", ".kiro"],
]);

export function choose(guideId, clientId) {
  if (!guides.some(({ id }) => id === guideId)) throw new TypeError("Unknown guide ID");
  if (!folders.has(clientId)) throw new TypeError("Unknown client ID");
  const skill = `skills/${guideId}`;
  return {
    preview: `gh skill preview ${repository} ${skill}@${revision}`,
    install: `gh skill install ${repository} ${skill} --pin ${revision} --scope project --agent ${clientId}`,
    list: `gh skill list --scope project --agent ${clientId}`,
    file: `${folders.get(clientId)}/${skill}/SKILL.md`,
    source: `https://github.com/${repository}/blob/${revision}/${skill}/SKILL.md`,
  };
}
