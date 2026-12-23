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
const offline = args[0] === "--offline";
if (offline) args.shift();
const [mode, project, ...targets] = args;
// Exact bytes from the GitHub CLI 2.94.0 project installs in docs/plugins.md.
// This includes all generated metadata. Do not ignore or strip unknown fields.
const githubRef = "1c8d8c0fa3f0806a2dc78775eea4d6eb149e726a";
const implementation = "first-node-csv-worker";
const githubCopies = new Map([
  [implementation, {
    ref: "fec546c12838c6d315748eb86bcc35762f2ba2db",
    source: "d39d999e437187fb705966040c6b6bbe093c2b75a7fad5e764f33884a6b6012a",
    installed: "51a790e262ca6184d82a2c8e143d1f7c72fe96b72c82933c7d41ffb5dd7dc192",
    size: 4108,
  }],
  ["diagnose-job-retries", {
    source: "90b313ef34fa30d2401c0c90e3558ee84bfc9b43d388089747904c481c1c58b0",
    installed: "5222b67bf0d865b315faa1b7c883308e6b1c312371aee9d13ebb95c435b5ddbe",
    size: 2718,
  }],
  ["primitive-background-jobs", {
    source: "81cc9524918adfc73f123111ceb951adfd79d77bfb678907f9b54f9ec50ced0c",
    installed: "4db99b9f1f8612606e3b0b288172c857542931e3966b15d22e3ca6e81c244395",
    size: 3560,
  }],
]);
const github = mode === "--gh-installed";
const selection = github ? targets.shift() : undefined;
const copy = githubCopies.get(selection);
if (github) clients.set("github-copilot", ".agents");
if (args.length) {
  assert(offline && (github ? copy : mode === "--installed") && project && targets.length &&
    targets.every(t => clients.has(t)) && new Set(targets.map(t => clients.get(t))).size === targets.length,
  "Use --offline --installed PATH or --offline --gh-installed PATH SKILL followed by one client per directory (codex or github-copilot, claude-code)");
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
// The implementation skill contains commands. It has its own reviewed pin and
// is intentionally absent from the two read-only aliases on the public site.
if (selection === implementation) {
  const dir = new URL("../skills/" + implementation + "/", import.meta.url);
  assert.deepEqual(await readdir(dir), ["SKILL.md"]);
  // docs/plugins.md pins the CSV-only release. Verify its source even as the live guide evolves.
  const bytes = await readFile(new URL("./fixtures/first-node-csv-worker-1.0.1.txt", import.meta.url));
  await checkCopies(implementation, bytes, "sha256:" + hash("sha256", bytes));
}
const skills = offline ? [] : JSON.parse(await read(index + "/index.json")).skills;
if (!offline) assert.deepEqual(skills.map(s => s.name).sort(), Object.keys(aliases).sort());
for (const [name, alias] of Object.entries(aliases)) {
  if (github && selection !== name) continue;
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
    assert.match(text, /Primitive Systems maintains this guide/);
    assert.match(text, /USD 0\.0001 per billed second/);
    assert(text.includes("USD " + ((300 * 600 + 30 * 60) * 0.0001).toFixed(2)));
  }
  const digest = "sha256:" + hash("sha256", bytes);
  if (!offline) {
    const route = index + "/" + name + "/SKILL.md";
    const item = skills.find(s => s.name === name);
    assert.equal(item.url, site + route);
    assert.equal(item.type, "skill-md");
    assert.equal(item.description, header[2]);
    assert.equal(item.digest, digest);
    for (const path of [route, alias]) assert.deepEqual(await read(path), bytes, path);
  }
  await checkCopies(name, bytes, digest);
}

async function checkCopies(name, bytes, digest) {
  if (copy) assert.equal(digest, "sha256:" + copy.source, "Source changed since the pinned GitHub CLI install");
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
    assert.equal((await lstat(file)).size, copy?.size ?? bytes.length, target + " " + name + " changed size");
    const saved = await readFile(file);
    assert(copy ? hash("sha256", saved) === copy.installed : bytes.equals(saved), target + " " + name + " differs from the reviewed file");
    console.log(target, name, "matches");
  }
  if (github) console.log(name, "GitHub CLI", copy.ref ?? githubRef, "sha256:" + copy.installed);
  else console.log(name, digest, offline ? "local" : "live");
}
