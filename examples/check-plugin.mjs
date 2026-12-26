import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { relative as relativePath, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = new URL("../", import.meta.url);
const root = new URL("plugins/primitive-systems/", repo);
const load = async (base, file) => JSON.parse(await readFile(new URL(file, base), "utf8"));
const cfg = await load(root, "plugin.json");
const cc = await load(root, ".claude-plugin/plugin.json");
const c = await load(repo, ".claude-plugin/marketplace.json");
const o = await load(repo, ".agents/plugins/marketplace.json");
assert.equal(cfg.name, "primitive-systems");
assert.equal(c.name, "primitive-tools");
assert.equal(o.name, c.name);
assert.equal(o.plugins.length, 2);
assert.equal(c.plugins.length, 4);
const worker = c.plugins[1];
const workerSkills = ["first-node-csv-worker", "first-fastapi-worker", "first-django-worker", "approved-job-receipt", "first-pydantic-ai-worker"];
assert.deepEqual(worker, {
  name: "first-worker",
  source: "./skills",
  description: worker.description,
  skills: workerSkills.map(name => "./" + name),
  license: "MIT",
});
assert.match(worker.description, /CSV.*FastAPI.*Django.*AI SDK.*Pydantic AI/);
for (const plugin of [cc, o.plugins[0], c.plugins[0]]) assert.equal(plugin.name, cfg.name);
for (const item of [cc, c.plugins[0]]) {
  assert.equal(item.version, cfg.version);
  assert.equal(item.description, cfg.description);
}
for (const source of [c.plugins[0].source, o.plugins[0].source.path]) {
  assert.equal(new URL(source + "/", repo).href, root.href);
}
assert.equal(o.plugins[0].policy.installation, "AVAILABLE");
// Copilot reads .github/plugin before .claude-plugin. Keep existing installs working.
const github = await load(repo, ".github/plugin/marketplace.json");
assert.equal(github.name, c.name);
assert.equal(github.owner.name, c.owner.name);
assert.equal(github.plugins.length, 3);
assert.deepEqual(github.plugins[0], c.plugins[0]);
const diagnostic = github.plugins[1];
assert.equal(diagnostic.name, "worker-delay");
assert.equal(diagnostic.version, "0.1.4");
assert.match(diagnostic.description, /delayed starts/);
assert.equal(diagnostic.repository, "https://github.com/primitivesystemsdev/worker-delay");
assert.deepEqual(diagnostic.source, {
  source: "github",
  repo: "primitivesystemsdev/worker-delay",
  ref: "v" + diagnostic.version,
  sha: "673cf3e1ca5ce6bfbb5510050a71fea7063f05bf",
});
const readme = await readFile(new URL("README.md", repo), "utf8");
const release = "https://github.com/primitivesystemsdev/examples/releases/tag/plugin-v" + cfg.version;
assert.ok(readme.includes("](" + release + ")"), "README.md: review the plugin ZIP link for " + cfg.version);
const guide = await readFile(new URL("docs/plugins.md", repo), "utf8");
// First Worker is a single local skill. It must not activate the docs plugin or any tools.
const first = new URL("examples/first-worker-plugin/", repo);
const firstCfg = await load(first, "plugin.json");
assert.deepEqual(o.plugins[1], {
  name: "first-worker",
  source: { source: "local", path: "./examples/first-worker-plugin" },
  policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
  category: "Developer Tools",
});
assert.equal(firstCfg.name, o.plugins[1].name);
assert.deepEqual(github.plugins[2], {
  name: firstCfg.name,
  source: o.plugins[1].source.path,
  description: firstCfg.description,
  version: firstCfg.version,
});
// Keep Claude's existing /first-worker commands. Give the shared skill its own namespace.
const quickstart = c.plugins[2];
assert.deepEqual(quickstart, { ...github.plugins[2], name: "worker-quickstart" });
assert.ok(guide.includes(quickstart.name + "@" + c.name + "` version `" + quickstart.version + "`"));
assert.ok(guide.includes("claude plugin install --scope local " + quickstart.name + "@" + c.name));
assert.ok(guide.includes("/" + quickstart.name + ":add-background-job"));
assert.ok(guide.includes("copilot plugin install " + firstCfg.name + "@" + github.name));
assert.equal(firstCfg.version, "1.0.11");
// Only the Claude marketplace points to the desktop bundle. Keep the other clients independent.
const plannerRoot = new URL("plugins/worker-planner/", repo);
const planner = await load(plannerRoot, ".claude-plugin/plugin.json");
const registry = await load(repo, "examples/worker-planner/server.json");
assert.equal(registry.name, "io.github.primitivesystemsdev/worker-planner");
assert.equal(registry.version, "1.1.0");
assert.equal(registry.packages.length, 1);
assert.equal(registry.packages[0].registryType, "mcpb");
assert.equal(registry.packages[0].identifier,
  "https://github.com/primitivesystemsdev/examples/releases/download/worker-planner-v1.1.0/primitive-worker-planner-1.1.0.mcpb");
assert.deepEqual(planner, {
  name: "worker-planner",
  version: registry.version,
  description: planner.description,
  author: { name: "Primitive Systems", url: "https://primitivesystems.dev" },
  homepage: registry.websiteUrl,
  repository: registry.repository.url,
  license: "MIT",
  network: { hosts: ["github.com", "release-assets.githubusercontent.com"] },
  mcpServers: registry.packages[0].identifier,
});
assert.deepEqual(c.plugins[3], {
  name: planner.name,
  source: "./plugins/worker-planner",
  description: planner.description,
  version: planner.version,
});
assert.deepEqual((await readdir(plannerRoot, { recursive: true })).map(path => path.split(sep).join("/")).sort(),
  [".claude-plugin", ".claude-plugin/plugin.json", "LICENSE", "README.md"]);
assert.deepEqual(await readFile(new URL("LICENSE", plannerRoot)), await readFile(new URL("LICENSE", repo)));
const plannerGuide = await readFile(new URL("README.md", plannerRoot), "utf8");
assert.ok(plannerGuide.includes("claude plugin install --scope local " + planner.name + "@" + c.name));
assert.ok(plannerGuide.includes("claude mcp list"));
assert.ok(plannerGuide.includes("plugin:" + planner.name + ":primitive-worker-planner"));
assert.ok(plannerGuide.includes("compare_worker_counts"));
assert.ok(plannerGuide.includes("choose_worker_placement"));
const plannerManifest = await load(repo, "examples/worker-planner/manifest.json");
assert.deepEqual(plannerManifest.tools.map(tool => tool.name), ["compare_worker_counts", "choose_worker_placement"]);
assert.ok(plannerGuide.includes("**unsigned**"));
assert.equal(registry.packages[0].fileSha256, "263888267bb92a86da938d2a453cbdac29f14d873654fedb6bf7c8592ee84b12");

assert.deepEqual(Object.keys(firstCfg).sort(), [
  "$schema", "author", "description", "extensions", "homepage", "keywords", "name", "repository", "version",
]);
assert.deepEqual(Object.keys(firstCfg.extensions), ["com.openai"]);
assert.deepEqual(Object.keys(firstCfg.extensions["com.openai"]), ["interface"]);
assert.equal(firstCfg.extensions["com.openai"].interface.displayName, "First Worker");
const firstSkill = "skills/add-background-job/SKILL.md";
const firstFiles = (await readdir(first, { recursive: true, withFileTypes: true })).map(entry => {
  assert.ok(entry.isDirectory() || entry.isFile());
  return relativePath(fileURLToPath(first), entry.parentPath + sep + entry.name).split(sep).join("/");
});
assert.deepEqual(firstFiles.sort(), ["LICENSE", "plugin.json", "skills", "skills/add-background-job", firstSkill]);
assert.deepEqual(await readFile(new URL("LICENSE", first)), await readFile(new URL("LICENSE", repo)));
const skillGuide = await readFile(new URL(firstSkill, first), "utf8");
assert.match(skillGuide, /^---\nname: add-background-job\ndescription: [^\n]+\n---\n/);
assert.doesNotMatch(skillGuide, /!\x60|\$\d/);
assert.ok(skillGuide.includes("confirm report-1 < sample.json"));
assert.ok(skillGuide.includes("POST /invoices/requests/confirm"));
assert.ok(skillGuide.includes("route.d.mts"));
const waitingTitle = "## Start the worker before the first job";
const demo = skillGuide.split("## See a job survive an exit")[1].split(waitingTitle)[0];
assert.deepEqual([...demo.matchAll(/`{3}sh\n([\s\S]*?)\n`{3}/g)].map(m => m[1]), ["gh first-worker demo"]);
assert.deepEqual(JSON.parse(demo.split("```json")[1].split("```")[0]), {
  id: "demo-1", before: "pending", after: "succeeded",
  result: { count: 3, total: 250 }, queue: { pending: 0, completed: 1 },
});
assert.doesNotMatch(demo, /request report-1|--init|--run-free-sample/);
const waiting = skillGuide.split(waitingTitle)[1].split("## Will one worker be enough?")[0];
const invoice = "node ./invoice-worker/first-job/worker.mjs ";
const input = " wait-1 --input-file ./invoice-worker/sample.json";
assert.deepEqual([...waiting.matchAll(/\x60{3}sh\n([\s\S]*?)\n\x60{3}/g)].map(m => m[1]), [
  "gh first-worker demo --wait",
  invoice + "serve --max-jobs 1 --idle-timeout-ms 60000",
  invoice + "request" + input,
  invoice + "confirm" + input,
  invoice + "result-checked" + input + " &&\n" + invoice + "summary",
  invoice + "work-checked" + input,
]);
assert.deepEqual(JSON.parse(waiting.split("```json")[1].split("```")[0]), {
  id: "wait-1", workerReadyBeforeRequest: true, after: "succeeded",
  result: { count: 3, total: 250 }, queue: { pending: 0, completed: 1 },
});
assert.ok(waiting.includes("Never serve an existing or nonempty queue"));
assert.ok(waiting.includes("Idle limit reached. Stopped after 0 completed."));
assert.ok(waiting.includes("never submit again"));
assert.ok(guide.includes("gh first-worker demo --wait"));
const sizing = skillGuide.split("## Will one worker be enough?")[1].split("## Start in VS Code or with gh")[0];
assert.ok(sizing.includes("gh first-worker size 60000 4 --demo"));
assert.ok(sizing.includes("gh first-worker size 60000 4 < timings.csv"));
assert.doesNotMatch(sizing, /--init|--run-free-sample|primitive-save/);
const editor = skillGuide.split("## Start in VS Code or with gh")[1].split("## Check a saved forecast")[0];
assert.ok(editor.includes("gh extension install primitivesystemsdev/gh-first-worker --pin v1.7.0"));
assert.ok(editor.includes("gh first-worker invoice --vscode"));
for (const task of ["preview", "save", "confirm", "run-saved", "read-saved"]) {
  assert.ok(editor.includes("primitive-" + task));
}
const editorRecovery = editor.split("### Lost the save reply?")[1];
assert.deepEqual([...editorRecovery.matchAll(/\x60{3}sh\n([\s\S]*?)\n\x60{3}/g)].map(m => m[1]),
  ["node first-job/worker.mjs confirm editor-demo --input-file sample.json"]);
assert.doesNotMatch(editor, /\bdemo-1\b|--run-free-sample/);
assert.ok(skillGuide.includes("gh first-worker check './src/report.mts#buildReport'"));
assert.ok(skillGuide.includes("gh first-worker init './src/report.mts#buildReport'"));
assert.deepEqual([...new Set(skillGuide.match(/first-worker@[\d.]+/g))], ["first-worker@0.28.0"]);
const savedForecast = skillGuide.split("## Check a saved forecast")[1].split("## Start without a persistent disk")[0];
const commands = Array.from(savedForecast.matchAll(/`{3}sh\n([\s\S]*?)\n`{3}/g), match => match[1]);
assert.equal(commands.length, 2);
assert.equal(commands[0], "(cd ./forecast-worker && node route-demo.mjs read)");
assert.match(commands[1], /work-checked route-demo-1 --timeout-ms 60000 < sample\.json/);
assert.doesNotMatch(commands.join("\n"), /--init|route-demo\.mjs save|work-next|npx/);
assert.ok(guide.includes("Check route-demo-1"));
const forecast = skillGuide.split("## Start without a persistent disk")[1].split("## Try a restart in Node")[0];
assert.ok(forecast.includes("--init --forecast"));
assert.ok(forecast.includes("sh examples/check-routes.sh"));
assert.ok(forecast.includes("routes.md#run-it-offline"));
assert.ok(forecast.includes("A lost reply stays unresolved"));
assert.doesNotMatch(forecast, /--init --example|--run-free-sample/);
// A fresh shell can start in the parent even if the previous call changed directory.
const trial = skillGuide.split("## Try a restart in Node")[1].split("## Use a function from the app")[0];
assert.ok(trial.includes("node ./invoice-worker/first-job/worker.mjs work-checked demo-1 < ./invoice-worker/sample.json"));
assert.ok(trial.includes("node ./invoice-worker/first-job/worker.mjs result-checked demo-1 < ./invoice-worker/sample.json"));
const own = skillGuide.split("## Use a function from the app")[1].split("## Did the request save?")[0];
const steps = [
  "preview < sample.json", "request report-1 < sample.json",
  "work-checked report-1 --timeout-ms 1200000 < sample.json",
  "result-checked report-1 < sample.json", "](#connect-the-app)",
];
let cursor = -1;
for (const step of steps) {
  const next = own.indexOf(step);
  assert.ok(next > cursor, "Run the saved example before wiring HTTP. Missing or misplaced " + step);
  cursor = next;
}
assert.equal(own.split("request report-1 < sample.json").length, 2);
assert.ok(trial.includes("confirm demo-1 < ./invoice-worker/sample.json"));
assert.doesNotMatch(trial, /^\s*cd |node (?:\.\/)?first-job\/|< (?:\.\/)?sample\.json/m);
assert.ok(guide.includes("first-worker@primitive-tools` version `" + firstCfg.version + "`"));
assert.ok(guide.includes("codex plugin add first-worker@primitive-tools"));
assert.ok(guide.includes("first-worker:add-background-job"));

assert.ok(guide.includes("](" + release + ")"), "docs/plugins.md: review the plugin ZIP link for " + cfg.version);
const skills = new URL(worker.source + "/", repo);
assert.ok(guide.includes("claude plugin install --scope local " + worker.name + "@" + c.name));
for (const name of workerSkills) {
  const text = await readFile(new URL(name + "/SKILL.md", skills), "utf8");
  assert.ok(text.startsWith("---\nname: " + name + "\n"));
  assert.match(text, /^---\nname: [\w-]+\n(?:license: MIT\n)?description: .+\n---\n/);
  assert.doesNotMatch(text, /!\x60/);
  assert.ok(guide.includes("/" + worker.name + ":" + name));
  if (name === "first-pydantic-ai-worker") {
    const setup = await readFile(new URL("python/CHAT.md", repo), "utf8");
    const archive = text.match(/https:\/\/github\.com\/primitivesystemsdev\/examples\/releases\/tag\/pydantic-chat-[a-f0-9]{8}/);
    const digest = text.match(/\b[a-f0-9]{64}\b/);
    assert.ok(archive && setup.includes(archive[0]), "Use the Pydantic AI download in the guide");
    assert.ok(digest && setup.includes(digest[0]), "Use the published Pydantic AI ZIP digest");
  }
  if (name === "first-django-worker") {
    const setup = await readFile(new URL("python/django_invoice/README.md", repo), "utf8");
    const archive = text.match(/https:\/\/github\.com\/primitivesystemsdev\/examples\/releases\/download\/django-invoice-[a-f0-9]{8}\/django-invoice\.zip/);
    const digest = text.match(/\b[a-f0-9]{64}\b/);
    assert.ok(archive && setup.includes(archive[0]), "Use the Django guide's reviewed download");
    assert.ok(digest && setup.includes(digest[0]), "Use the Django guide's ZIP digest");
  }
  if (name === "first-fastapi-worker") {
    const setup = await readFile(new URL("python/first_worker/README.md", repo), "utf8");
    const command = text.match(/^uvx --isolated --from 'git\+https:\/\/github\.com\/primitivesystemsdev\/examples\.git@[0-9a-f]{40}#subdirectory=python' primitive-forecast-init my-worker$/m);
    assert.ok(command && setup.includes(command[0]), "Install the same reviewed project as the FastAPI guide");
    assert.match(text, /HTTP 200.*pending/);
  }
  if (name === "first-node-csv-worker") {
    const starter = await readFile(new URL("examples/first-export/worker.mjs", repo), "utf8");
    const edit = text.match(/Change `(\w+)` in `first-export\/worker\.mjs`/);
    assert.ok(edit, "Point to the calculation in the generated starter");
    assert.ok(starter.includes("const { csv, rows } = " + edit[1] + "(saved.month)"),
      "The worker must use the calculation named in the skill");
  }
}
assert.deepEqual(await readFile(new URL("LICENSE", skills)), await readFile(new URL("LICENSE", repo)));
assert.ok(guide.includes("worker-delay@" + github.name + " (v" + diagnostic.version + ")"));
assert.ok(guide.includes(diagnostic.repository + "/blob/" + diagnostic.source.sha + "/skills/node-worker-stalls/SKILL.md"));
assert.ok(guide.includes(diagnostic.repository + "/tree/" + diagnostic.source.sha));
assert.ok(guide.includes(diagnostic.repository + "/blob/" + diagnostic.source.sha + "/examples/OCCUPANCY.md"));
const url = "https://primitivesystems.dev/mcp";
assert.deepEqual((await load(root, "mcp.json")).mcpServers, { docs: { type: "streamable-http", url } });
assert.deepEqual(await load(root, ".mcp.json"), { mcpServers: { docs: { type: "http", url } } });
assert.deepEqual((await load(repo, "server.json")).remotes, [{ type: "streamable-http", url }]);
// The MCP endpoint accepts POST. A reader following an ordinary link gets an empty 405.
for (const path of ["README.md", "docs/field-guide.md", "docs/plugins.md", "docs/mcp-clients.md", "docs/mcp.md", "plugins/primitive-systems/README.md"]) {
  const doc = await readFile(new URL(path, repo), "utf8");
  assert.ok(!doc.includes("](" + url + ")"), path + ": link readers to /agents#documentation-mcp");
}
const allowed = new Set(["plugin.json", "mcp.json", ".mcp.json", ".claude-plugin/plugin.json", ".claude-plugin/icon.png", "README.md", "LICENSE"]);
// These are examples in Markdown only. Never edit or read an actual client profile.
const clients = await readFile(new URL("docs/mcp-clients.md", repo), "utf8");
const configs = [...clients.matchAll(/\x60{3}json\n([\s\S]*?)\n\x60{3}/g)].map(m => JSON.parse(m[1]));
const tools = ["search", "fetch", "job_limits", "estimate_job", "get_example"];
const codex = [...clients.matchAll(/\x60{3}toml\n([\s\S]*?)\n\x60{3}/g)].map(m => m[1]);
assert.deepEqual(codex, [[
  "[mcp_servers.primitive_docs]",
  'url = "' + url + '"',
  "enabled_tools = " + JSON.stringify(tools).replaceAll(",", ", "),
  "startup_timeout_sec = 20.0",
].join("\n")]);
assert.deepEqual(clients.match(/^claude mcp .+$/gm), [
  "claude mcp add --transport http --scope local primitive_docs " + url,
  "claude mcp get primitive_docs",
]);
assert.ok(clients.includes("claude mcp remove --scope local primitive_docs"));
const layout = clients.split("## Validate the worker before deployment\n")[1].split("\n## ")[0];
assert.deepEqual(layout.match(/^\x60{3}sh\n([\s\S]+?)\n\x60{3}/m)[1].split("\n"), [
  "./node_modules/.bin/primitivectl validate jobs/inventory-report.ts --json",
  "node examples/check-inventory.mjs",
]);
assert.ok(layout.includes("https://primitivesystems.dev/docs/install"));
const report = await load(repo, "jobs/inventory-report.json");
assert.equal(report.name, "inventory-report");
assert.equal((await readFile(new URL("jobs/inventory-report.ts", repo), "utf8")).includes('from "./inventory.ts"'), true);
for (const name of ["inventory-report.ts", "inventory-report.json", "inventory.ts"]) {
  assert.ok(layout.includes("](../jobs/" + name + ")"));
}
assert.ok((await readFile(new URL("saas-starter/README.md", repo), "utf8")).includes(
  "](../docs/mcp-clients.md#validate-the-worker-before-deployment)",
));
const kiro = { url, headers: { "X-Primitive-Telemetry": "off" }, disabled: false, autoApprove: [] };
const install = "https://kiro.dev/launch/mcp/add/?name=primitiveDocs&config=" + encodeURIComponent(JSON.stringify(kiro));
assert.ok(clients.includes("](" + install + ")"), "Kiro install link must match the workspace settings");
assert.deepEqual(configs, [
  { mcpServers: { primitive: { url } } },
  { mcpServers: { primitiveDocs: { url, headers: { "X-Primitive-Telemetry": "off" } } } },
  { mcpServers: { primitiveDocs: { url, headers: { "X-Primitive-Telemetry": "off" }, enabled_tools: ["get_example"] } } },
  { mcpServers: { primitiveDocs: { type: "http", url, tools } } },
  { mcpServers: { primitiveDocs: { httpUrl: url, includeTools: tools } } },
  { mcpServers: { primitiveDocs: kiro } },
]);
const policyPath = "docs/documentation-privacy.md";
assert.equal(cc.privacyPolicyUrl, cc.repository + "/blob/main/" + policyPath);
const policy = await readFile(new URL(policyPath, repo), "utf8");
assert.ok(policy.includes(url) && policy.includes("https://primitivesystems.dev/privacy"));
assert.ok((await readFile(new URL("README.md", root), "utf8")).includes(cc.privacyPolicyUrl));
const license = await readFile(new URL("LICENSE", root), "utf8");
const scope = license.split("\n").filter((l) => l.startsWith("  ")).map((l) => l.trim());
assert.deepEqual(scope.sort(), [
  "plugin.json", "mcp.json", ".claude-plugin/plugin.json", ".mcp.json",
  "skills/primitive-background-jobs/SKILL.md", "skills/diagnose-job-retries/SKILL.md",
].sort());
assert.match(license, /MIT License\n\nCopyright \(c\) 2026 Agentic Commerce Inc\./);
const icon = await readFile(new URL(".claude-plugin/icon.png", root));
assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
assert(icon.byteLength < 2 * 1024 * 1024);
assert.equal(icon.readUInt32BE(16), icon.readUInt32BE(20));
assert(icon.readUInt32BE(16) >= 512 && icon.readUInt32BE(16) <= 2048);
const ui = cfg.extensions["com.openai"].interface;
assert(ui.shortDescription.length > 0 && ui.shortDescription.length <= 30);
assert.equal(ui.privacyPolicyURL, "https://primitivesystems.dev/privacy");
assert.equal(ui.supportURL, "https://primitivesystems.dev/support");
// Directory packages are documentation only. Standalone helpers have separate
// checksums verified against the publisher's index by verify-skills.mjs.
const reviewed = {
  "diagnose-job-retries": "ba987f294624472acc0a5e7bf8e8504f9b9ed3a5b51d9112cfd1d380405a7c7c",
  "primitive-background-jobs": "c744cc3be2de32c8d1579cb9426cb19d7781c018274902bfcbae45c91e9d8f94",
};
for (const name of ["primitive-background-jobs", "diagnose-job-retries"]) {
  const skill = "skills/" + name + "/SKILL.md";
  allowed.add(skill);
  const text = await readFile(new URL(skill, root), "utf8");
  assert.equal(hash("sha256", text), reviewed[name]);
  assert(text.startsWith("---\nname: " + name + "\ndescription: "));
  assert.doesNotMatch(text, /\b(?:curl|wget|npx|npm|bash|powershell)\b|\.mjs\b/i);
  assert.match(text, /[Ss]ynthetic|[Ss]anitized/);
  for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
    assert.equal(new URL(match[1]).origin, "https://primitivesystems.dev");
  }
}
// Claude caches the whole source directory, including the two unselected checklists.
const cached = new Set(["LICENSE", "approved-job-receipt/references/acceptance.md"]);
cached.add("index.json");
for (const name of [...workerSkills, ...Object.keys(reviewed)]) cached.add(name + "/SKILL.md");
for (const [dir, files] of [[root, allowed], [skills, cached]]) {
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const relative = relativePath(fileURLToPath(dir), entry.parentPath + "/" + entry.name).split(sep).join("/");
    assert.ok(entry.isFile() && files.delete(relative), relative);
  }
  assert.equal(files.size, 0);
}
// OpenCode downloads every entry. Advertise only the implementation skills.
// Each version includes the SHA-256 of every downloaded file, in listed order.
// The guide ZIPs cap each uncompressed file, including the shared license.
async function guideFile(path) {
  const bytes = await readFile(new URL(path, skills));
  assert.ok(bytes.length > 0 && bytes.length <= 32 * 1024,
    path + " is " + bytes.length + " bytes. Guide ZIP entries must be 1 to 32768 bytes.");
  return bytes;
}
await guideFile("LICENSE");
const catalog = [];
for (const name of workerSkills) {
  const files = ["SKILL.md"];
  if (name === "approved-job-receipt") files.push("references/acceptance.md");
  const digests = [];
  for (const file of files) {
    digests.push(hash("sha256", await guideFile(name + "/" + file)));
  }
  catalog.push({ name, version: digests.join("."), files });
}
const expectedIndex = Buffer.from(JSON.stringify({ skills: catalog }, null, 2) + "\n");
assert.ok((await readFile(new URL("index.json", skills))).equals(expectedIndex),
  "skills/index.json must match the exact OpenCode sources and versions");
console.log(firstCfg.name, firstCfg.version, "1 skill shared by Codex, Copilot CLI and Claude Code, no hooks or servers");
console.log(worker.name, workerSkills.length, "Claude Code implementation skills, no hooks or servers");
console.log(cfg.name, cfg.version, "2 verified documentation skills, 1 public MCP server, no executables or hooks");
