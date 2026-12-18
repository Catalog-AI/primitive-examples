import assert from "node:assert/strict";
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
assert.equal(o.plugins.length, 1);
assert.equal(c.plugins.length, 1);
for (const plugin of [cc, o.plugins[0], c.plugins[0]]) assert.equal(plugin.name, cfg.name);
for (const item of [cc, c.plugins[0]]) assert.equal(item.version, cfg.version);
for (const source of [c.plugins[0].source, o.plugins[0].source.path]) {
  assert.equal(new URL(source + "/", repo).href, root.href);
}
assert.equal(o.plugins[0].policy.installation, "AVAILABLE");
const url = "https://primitivesystems.dev/mcp";
assert.deepEqual((await load(root, "mcp.json")).mcpServers, { docs: { type: "streamable-http", url } });
assert.deepEqual(await load(root, ".mcp.json"), { mcpServers: { docs: { type: "http", url } } });
assert.deepEqual((await load(repo, "server.json")).remotes, [{ type: "streamable-http", url }]);
const allowed = new Set(["plugin.json", "mcp.json", ".mcp.json", ".claude-plugin/plugin.json"]);
for (const name of ["primitive-background-jobs", "diagnose-job-retries"]) {
  const skill = "skills/" + name + "/SKILL.md";
  allowed.add(skill);
  assert.deepEqual(await readFile(new URL(skill, root)), await readFile(new URL(skill, repo)));
}
for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
  assert.ok(!entry.isSymbolicLink());
  if (!entry.isDirectory()) {
    const relative = relativePath(fileURLToPath(root), entry.parentPath + "/" + entry.name).split(sep).join("/");
    assert.ok(allowed.delete(relative), relative);
  }
}
assert.equal(allowed.size, 0);
console.log(cfg.name, cfg.version, "2 matching skills, 1 public MCP server, no executables or hooks");
