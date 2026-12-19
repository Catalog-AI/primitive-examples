import { strict as assert } from "node:assert";
import { lstat, readFile, readdir } from "node:fs/promises";
import { hash } from "node:crypto";
import { join } from "node:path";

const site = "https://primitivesystems.dev";
const index = "/.well-known/agent-skills";
const aliases = {
  "primitive-background-jobs": "/SKILL.md",
  "diagnose-job-retries": "/skills/diagnose-job-retries/SKILL.md",
};
const clients = new Map([["codex", ".agents"], ["claude-code", ".claude"]]);
const args = process.argv.slice(2);
// The site and repository roll out independently. The default check still
// requires an exact match with this checkout, including the displayed name.
const rollout = args[0] === "--brand-rollout";
if (rollout) args.shift();
const offline = args[0] === "--offline";
if (offline) args.shift();
const [mode, project, ...targets] = args;
if (args.length) {
  assert(offline && mode === "--installed" && project && targets.length &&
    targets.every(t => clients.has(t)) && new Set(targets).size === targets.length,
  "Use --offline --installed PATH followed by codex, claude-code or both");
}
async function read(path) {
  const response = await fetch(site + path, {
    redirect: "error",
    headers: { DNT: "1" },
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}
const skills = offline ? [] : JSON.parse(await read(index + "/index.json")).skills;
if (!offline) assert.deepEqual(skills.map(s => s.name).sort(), Object.keys(aliases).sort());
for (const [name, alias] of Object.entries(aliases)) {
  const dir = new URL("../skills/" + name + "/", import.meta.url);
  assert.deepEqual(await readdir(dir), ["SKILL.md"]);
  const bytes = await readFile(new URL("SKILL.md", dir));
  const text = bytes.toString("utf8");
  const header = text.match(/^---\nname: ([a-z-]+)\ndescription: ([^\n]+)\n---\n/);
  assert.equal(header?.[1], name);
  // Dollar-prefixed digits are positional arguments when Claude Code loads a skill.
  assert.doesNotMatch(text, /\$\d/, "Use USD for prices in " + name);
  assert.doesNotMatch(text, /\x60\x60\x60|~~~|\b(curl|wget|npx|bash|powershell|sudo)\b|\.(mjs|sh|exe)\b|<script|\b(hooks|allowed-tools):/i);
  for (const [, target] of text.matchAll(/\]\(([^)]+)\)/g)) {
    assert.equal(new URL(target).origin, site);
    assert.ok(["/limits", "/pricing", "/background-jobs/nextjs-export-timeout"].includes(new URL(target).pathname));
  }
  if (name === "diagnose-job-retries") {
    for (const verdict of ["duplicate", "one_confirmed", "unknown"]) assert.ok(text.includes(verdict));
    assert.match(text, /read-only/);
    assert.match(text, /synthetic/);
  } else {
    assert.match(text, /no general internet access/);
    assert.match(text, /existing worker/);
    assert.match(text, /Primitive maintains this guide/);
    assert.match(text, /USD 0\.0001 per billed second/);
    assert(text.includes("USD " + ((300 * 600 + 30 * 60) * 0.0001).toFixed(2)));
  }
  let digest = "sha256:" + hash("sha256", bytes);
  if (!offline) {
    const route = index + "/" + name + "/SKILL.md";
    const item = skills.find(s => s.name === name);
    assert.equal(item.url, site + route);
    assert.equal(item.type, "skill-md");
    const published = await read(route);
    digest = "sha256:" + hash("sha256", published);
    assert.equal(item.digest, digest);
    assert.deepEqual(await read(alias), published, alias);
    if (rollout && name === "primitive-background-jobs" &&
        digest === "sha256:81cc9524918adfc73f123111ceb951adfd79d77bfb678907f9b54f9ec50ced0c") {
      const renamed = value => value.replaceAll("Primitive Systems", "Primitive");
      assert.equal(renamed(item.description), header[2]);
      assert.deepEqual(Buffer.from(renamed(published.toString("utf8"))), bytes, route);
      console.log("Checked the previous published skill during rollout");
    } else {
      assert.equal(item.description, header[2]);
      assert.deepEqual(published, bytes, route);
    }
  }
  for (const target of targets) {
    let installed = project;
    for (const part of [clients.get(target), "skills", name]) {
      installed = join(installed, part);
      assert((await lstat(installed)).isDirectory(), "Expected copied directories for " + target);
    }
    const entries = await readdir(installed, { withFileTypes: true });
    assert(entries.length === 1 && entries[0].name === "SKILL.md" && entries[0].isFile(),
      target + " " + name + " should contain just one regular SKILL.md");
    const file = join(installed, "SKILL.md");
    assert.equal((await lstat(file)).size, bytes.length, target + " " + name + " changed size");
    const saved = await readFile(file);
    assert(bytes.equals(saved), target + " " + name + " differs from the checked-out source");
    console.log(target, name, "matches");
  }
  console.log(name, digest, offline ? "local" : "live");
}
