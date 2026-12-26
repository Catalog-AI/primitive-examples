import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const verify = fileURLToPath(new URL("verify-skills.mjs", import.meta.url));
const source = new URL("../skills", import.meta.url);
const ref190 = "534e444b6ec5ee6e6693484d974293cac0628af3";
const releasedNode = new URL("./fixtures/first-node-csv-worker-1.9.0.txt", import.meta.url);
const pinnedNode = new URL("./fixtures/first-node-csv-worker-1.10.0.txt", import.meta.url);
const ref112 = "9e70ede4eef3ab1567b36ca0240359aa7f45ee0a";
const guide112 = name => new URL("./fixtures/" + name + "-1.12.0.txt", import.meta.url);
const ref113 = "a4062eed725394187d71ed4c7b79816a1f7a12ce";
const guide113 = name => new URL("./fixtures/" + name + "-1.13.0.txt", import.meta.url);
const ref114 = "9151a0cc2e337bb39be06ed833c7dce0af6264a2";
const ref115 = "e468c1d48883b3864a82cbc10b29fec8a86ce637";
const ref116 = "79c181cd83125861446784131e7aca853a30f7d7";
const ref117 = "bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d";
const ref118 = "8800d7122cbdd03a14dc673cb9f4a569fc12303a";
const ref119 = "177b74af27e7db37629fa8f1ee4560218b68e738";
const ref120 = "0519b5bfbf3d85bc0c60209a27fa8f81e899cce5";
const ref121 = "e9fb9639b8a8b7717fdd76c36bb5f99cda22e191";
const ref122 = "2051452c2abb4de0364ffe7305ead19b773d03f9";
const ref123 = "a6fbdea1405ff03a424fd40a59d3da83f0041d4f";
const ref124 = "1d4ca290eee96e4ee0a0c4acefd8422429becc4a";
const ref125 = "63222517eca4e6791fbdef9304efe8ff0d26ed83";
const ref126 = "fb45144eec3a28daaca860682dd626c4e725a45d";
const ref127 = "ae46968be765a4577c1ed9eb2e9374cc815ded3f";
const ref128 = "d60d3f115d0c3ddbb2736867ce381280052f75ac";
const ref129 = "fceb35aa7c98e2a50b927c4b143e514a0c793ff1";
const ref130 = "fb180ff9bdf385f9ad094418c2cef8fc50155b56";
const ref131 = "99ba210e9deef9ef9806b7b00c817ae5c70b77cf";
const ref132 = "0ed9f8dd3c554dc2d35420c3a279f4fceecbd982";
const ref133 = "cc412ece945e0d97b95ef4268c59c0c6e9ca9896";
const ref134 = "ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba";
const guide134 = name => new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide133 = name => ["first-fastapi-worker", "first-node-csv-worker"].includes(name)
  ? new URL("./fixtures/" + name + "-1.33.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide132 = name => ["first-fastapi-worker", "first-node-csv-worker"].includes(name)
  ? new URL("./fixtures/" + name + "-1.32.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide131 = name => ["first-fastapi-worker", "first-node-csv-worker"].includes(name)
  ? new URL("./fixtures/" + name + "-1.31.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide130 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.30.0.txt", import.meta.url)
  : guide131(name);
// The Node guide was identical in 1.26.0 through 1.29.0.
const guide129 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.29.0.txt", import.meta.url)
  : guide131(name);
const guide128 = guide129;
const guide127 = name => name === "first-fastapi-worker"
  ? new URL("./fixtures/" + name + "-1.27.0.txt", import.meta.url)
  : guide129(name);
// These releases share the same FastAPI guide, each with its own installation metadata.
const guide126 = name => name === "first-fastapi-worker"
  ? new URL("./fixtures/" + name + "-1.22.0.txt", import.meta.url)
  : guide129(name);
// 1.24.0 and 1.25.0 shipped identical Node guides with separate installation metadata.
const guide124 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.24.0.txt", import.meta.url)
  : guide126(name);
const guide123 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.23.0.txt", import.meta.url)
  : guide126(name);
const guide122 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.22.0.txt", import.meta.url)
  : guide126(name);
const guide121 = name => name === "first-node-csv-worker" || name === "first-fastapi-worker"
  ? new URL("./fixtures/" + name + "-1.21.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide120 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.20.0.txt", import.meta.url)
  : guide121(name);
const guide119 = name => name === "first-node-csv-worker" || name === "first-fastapi-worker"
  ? new URL("./fixtures/" + name + "-1.19.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide118 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.18.0.txt", import.meta.url)
  : guide119(name);
const guide117 = name => name === "first-fastapi-worker" || name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.17.0.txt", import.meta.url)
  : new URL("../skills/" + name + "/SKILL.md", import.meta.url);
const guide116 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.16.0.txt", import.meta.url)
  : guide117(name);
const guide115 = name => new URL("./fixtures/" + name + "-1.15.0.txt", import.meta.url);
const guide114 = name => name === "first-node-csv-worker"
  ? new URL("./fixtures/" + name + "-1.14.0.txt", import.meta.url)
  : guide115(name);
function check(t, ...clients) {
  // Match the subprocess cwd even when macOS points TMPDIR through /var.
  const project = realpathSync(mkdtempSync(join(tmpdir(), "skill-copies-")));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  for (const dir of [".agents", ".claude"]) cpSync(source, join(project, dir, "skills"), { recursive: true });
  return {
    project,
    dir: join(project, ".agents", "skills", "primitive-background-jobs"),
    run: (skill, targets = clients) => spawnSync(process.execPath,
      [verify, "--offline", ...(skill ? ["--gh-installed", project, skill] : ["--installed", project]), ...targets],
      { encoding: "utf8", cwd: project }),
  };
}

test("both project clients can be verified offline", (t) => {
  const result = check(t, "codex", "claude-code").run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.match(/ matches$/gm)?.length, 4);
});
test("accept the pinned GitHub CLI copy only in its own mode, including metadata", (t) => {
  const { dir, run } = check(t, "codex");
  const name = "primitive-background-jobs";
  const file = join(dir, "SKILL.md");
  const [, title, description, , , ...body] = readFileSync(file, "utf8").split("\n");
  const installed = [
    "---", description, "metadata:",
    "    github-path: skills/primitive-background-jobs",
    "    github-ref: 1c8d8c0fa3f0806a2dc78775eea4d6eb149e726a",
    "    github-repo: https://github.com/primitivesystemsdev/examples",
    "    github-tree-sha: 3e12e313270ba0575fa6a0e42980fb30791153e6",
    title, "---", ...body,
  ].join("\n");
  writeFileSync(file, installed);
  const result = run(name);
  assert.equal(result.status, 0, result.stderr);
  assert.match(run().stderr, /changed size/);
  writeFileSync(file, installed.replace("github-ref: 1", "github-ref: 2"));
  assert.match(run(name).stderr, /differs from/);
});
test("reject same-length edits and extra files for the selected clients", (t) => {
  const { dir, run } = check(t, "codex");
  const file = join(dir, "SKILL.md");
  const sourceBytes = readFileSync(file);
  const changed = Buffer.from(sourceBytes);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(run().stderr, /differs from/);
  writeFileSync(file, sourceBytes);
  writeFileSync(join(dir, "unreviewed.txt"), "unexpected");
  assert.match(run().stderr, /one regular/);
});
test("reject linked directories and invalid client names", (t) => {
  const { dir, run } = check(t, "codex");
  rmSync(dir, {recursive: true});
  symlinkSync(new URL("../skills/primitive-background-jobs", import.meta.url), dir, "dir");
  assert.match(run().stderr, /copied directories/);
  assert.match(check(t, "unknown").run().stderr, /Use --offline/);
});

const tagRef = "refs/tags/skills-v1.11.0";
const oldTag = "refs/tags/skills-v1.10.0";

function githubInstall(name, path, ref, tree, pin) {
  const fields = readFileSync(path, "utf8").split("\n");
  const license = fields[2] === "license: MIT" ? fields.splice(2, 1) : [];
  const [, title, description, , , ...body] = fields;
  return [
    "---", description, ...license, "metadata:",
    "    github-path: skills/" + name,
    ...(pin ? ["    github-pinned: " + ref] : []),
    "    github-ref: " + ref,
    "    github-repo: https://github.com/primitivesystemsdev/examples",
    "    github-tree-sha: " + tree,
    title, "---", ...body,
  ].join("\n");
}

function checkTagCopy(file, run, name, pinned, tagged, guide, ref = tagRef) {
  const selector = name + "@" + ref.slice("refs/tags/".length);
  assert.ok(guide.includes('"' + selector + '"'));
  assert.notEqual(run(selector).status, 0, "A pinned install cannot stand in for a tag");
  writeFileSync(file, tagged);
  const result = run(selector);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(name + " matches"));
  assert.ok(result.stdout.includes(name + " GitHub CLI " + ref));
  assert.notEqual(run(pinned).status, 0, "A tag cannot stand in for a pinned install");
  assert.notEqual(run(name).status, 0, "Never infer a tag from the file");
  assert.notEqual(run(name + "@skills-v1.10.1").status, 0);
  writeFileSync(file, tagged.replace(ref, "refs/tags/skills-v1.10.1"));
  assert.match(run(selector).stderr, /differs from/);
  writeFileSync(file, tagged.replace("github-tree-sha:", "github-tree-bad:"));
  assert.match(run(selector).stderr, /differs from/);
}

function checkClientCopies(project, run, name, selected) {
  const shared = join(project, ".agents", "skills", name, "SKILL.md");
  for (const client of ["cline", "gemini-cli"]) {
    const result = run(selected, [client]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(client + " " + name + " matches"));
  }
  for (const [client, dir] of [["kiro-cli", ".kiro"], ["junie", ".junie"], ["windsurf", ".windsurf"]]) {
    const file = join(project, dir, "skills", name, "SKILL.md");
    cpSync(shared, file);
    const result = run(selected, [client]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(client + " " + name + " matches"));
    // A valid shared copy must not mask an edit in the client's own directory.
    writeFileSync(file, readFileSync(file, "utf8").replace("github-pinned:", "github-edited:"));
    assert.match(run(selected, [client]).stderr, /differs from/);
    assert.match(run(undefined, [client]).stderr, /Use --offline/);
  }
}

test("Grok checks its native project skill even with a matching shared copy", t => {
  const { project, run } = check(t, "grok");
  const name = "first-node-csv-worker";
  const native = join(project, ".grok", "skills", name);
  const verifyNative = () => spawnSync(process.execPath,
    [verify, "--offline", "--worker-source", project, "grok"], { encoding: "utf8" });
  assert.match(verifyNative().stderr, /ENOENT/);
  cpSync(join(project, ".agents", "skills", name), native, { recursive: true });
  const result = verifyNative();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /grok first-node-csv-worker matches/);
  const file = join(native, "SKILL.md");
  const changed = readFileSync(file);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(verifyNative().stderr, /differs from/);
  assert.match(run(name + "@" + ref117).stderr, /Use --offline/);
});

test("OpenCode V2 checks the project skill ID even when the GitHub copy matches", t => {
  const { project, run } = check(t, "opencode");
  const name = "first-node-csv-worker";
  const selected = name + "@" + ref117;
  const shared = join(project, ".agents", "skills");
  const native = join(project, ".opencode", "skills");
  const tree = "f7c82d9877fd0bfb84a0e40845ca4d2e194143b2";
  writeFileSync(join(shared, name, "SKILL.md"), githubInstall(name, guide117(name), ref117, tree, true));
  assert.equal(run(selected).status, 0);

  const flat = join(native, name + ".md");
  const team = join(native, "team");
  const nested = join(team, name, "SKILL.md");
  const other = "---\nname: Another display name\ndescription: An older guide\n---\n";
  cpSync(guide116(name), flat);
  writeFileSync(flat, other);
  assert.match(run(selected).stderr, /OpenCode V2.*first-node-csv-worker/);
  assert.equal(run(selected, ["cursor"]).status, 0);
  rmSync(flat);
  cpSync(guide116(name), nested);
  assert.match(run(selected).stderr, /OpenCode V2.*first-node-csv-worker/);

  // A skill is a boundary. Its own examples cannot override another ID.
  writeFileSync(join(team, "SKILL.md"), other);
  cpSync(guide116(name), join(native, ".archive", name, "SKILL.md"));
  assert.equal(run(selected).status, 0);
  assert.equal(readFileSync(join(team, "SKILL.md"), "utf8"), other);
  symlinkSync(team, join(native, "linked"), "dir");
  assert.match(run(selected).stderr, /OpenCode V2 check incomplete/);
  rmSync(join(native, "linked"));
  writeFileSync(join(shared, "SKILL.md"), other);
  assert.match(run(selected).stderr, /OpenCode V2.*first-node-csv-worker/);
});

test("verify the current worker source separately from older pinned installs", t => {
  const { project } = check(t);
  const run = () => spawnSync(process.execPath,
    [verify, "--offline", "--worker-source", project, "codex", "claude-code"], { encoding: "utf8" });
  const file = join(project, ".agents", "skills", "first-node-csv-worker", "SKILL.md");
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex first-node-csv-worker matches/);
  assert.match(result.stdout, /claude-code first-node-csv-worker matches/);
  assert.match(result.stdout, /first-node-csv-worker sha256:[a-f0-9]{64} local/);
  const changed = readFileSync(file);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(run().stderr, /differs from/);
  cpSync(releasedNode, file);
  assert.notEqual(run().status, 0);
  cpSync(guide112("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide113("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide114("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide116("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide115("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide118("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide119("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide120("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide121("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide122("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide124("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide123("first-node-csv-worker"), file);
  assert.notEqual(run().status, 0);
});

test("the 1.12.0 through 1.34.0 Node guides need explicit pins for sync and Copilot", t => {
  const docs = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
  for (const mode of ["--synced-worker", "--copilot-worker"]) {
    assert.ok(docs.includes(mode + " " + ref134));
  }
  checkWorkerPin(t, ref112, guide112, guide113, "1ed345a439d3a9a6c214d6c1344e9a8114b6febd1a250aaf2da241c7f6c8ea78");
  checkWorkerPin(t, ref113, guide113, guide112, "96f471306a84274e0f6eeebf8ea674b7f47c4e3b2af4c8479178818f567fa295");
  checkWorkerPin(t, ref114, guide114, guide113, "8a53de52935d5c3e92bcfb7ef83de45f985f04e9371d6dd966e1c662655cb209");
  checkWorkerPin(t, ref115, guide115, guide114, "66f030de88a1eab39c56f93c35dbcc525dfff8125ca739256956adaaf81e2ab3");
  checkWorkerPin(t, ref116, guide116, guide115, "c54fbec148cb7723d0e0e166177111ebd00af2e2e2e62332216b78835cbc9674");
  checkWorkerPin(t, ref117, guide117, guide116, "2a88be9792e3de911f1f8788fb24c7d7612dcc997dba50512139ff257a678f69");
  checkWorkerPin(t, ref118, guide118, guide117, "c750eaaccb23d8cf1e5c9f4cf17b2345d6f480331f35e3d6ea746a5dc747e7b9");
  checkWorkerPin(t, ref119, guide119, guide118, "4d54f6a2cf47730004f96a2982a8e723e9e0e1e62416c37cc45128e9d46e4f80");
  checkWorkerPin(t, ref120, guide120, guide119, "d252071037a78be886e81e29390d210573736df232dc0ce9a90e53fc0e596837");
  checkWorkerPin(t, ref121, guide121, guide120, "284b9891e696cd79d3044e65b544c6847afe8151da7febee2cae0f05349871cc");
  checkWorkerPin(t, ref122, guide122, guide121, "6a32b67aa403da8a670911012f0540a01f4a9439131aef0411b62c27ddbcf7a9");
  checkWorkerPin(t, ref123, guide123, guide122, "1ee1c0ec0109c80ae850df95cbc8befd569533949065abd1381b29ee3a18e8be");
  checkWorkerPin(t, ref124, guide124, guide123, "998134703cfc57becd5f489dd8fcc3e59c9bd83820c3bc9d7c0d7dda5b4d4a96");
  checkWorkerPin(t, ref125, guide124, guide123, "998134703cfc57becd5f489dd8fcc3e59c9bd83820c3bc9d7c0d7dda5b4d4a96");
  checkWorkerPin(t, ref126, guide126, guide124, "0c76936158ed1d8bad217f9ef3b3bfe6982cdc15d5185740ddf155540cda4a24");
  checkWorkerPin(t, ref127, guide127, guide124, "0c76936158ed1d8bad217f9ef3b3bfe6982cdc15d5185740ddf155540cda4a24");
  checkWorkerPin(t, ref128, guide128, guide124, "0c76936158ed1d8bad217f9ef3b3bfe6982cdc15d5185740ddf155540cda4a24");
  checkWorkerPin(t, ref129, guide129, guide124, "0c76936158ed1d8bad217f9ef3b3bfe6982cdc15d5185740ddf155540cda4a24");
  checkWorkerPin(t, ref130, guide130, guide129, "7410cec58a572d469f20a830da5b67de50855a1820f9273566ddda3e92630168");
  checkWorkerPin(t, ref131, guide131, guide130, "0fc2a8ffd482a62ed50943398546200f27f15c09ac6569034cebf388b81d4151");
  checkWorkerPin(t, ref132, guide132, guide131, "c5d3cc463fbc14706673dfe9007892569948a243d6bb6dd118ffb6b5d18210cd");
  checkWorkerPin(t, ref133, guide133, guide132, "32f2ac582142448949f73de68e7d20a4ebfe5d4f6088da4ff2fcdf539a885bdd");
  checkWorkerPin(t, ref134, guide134, guide133, "deec9f138fa46c5eabcb3ae8d9a71c9e599f441f15c6b6f38ad8e6dc828c00b4");
});

function checkWorkerPin(t, ref, guide, other, computedHash) {
  const { project } = check(t);
  const name = "first-node-csv-worker";
  const source = "primitivesystemsdev/examples";
  const skills = [{ source, ref, skills: [name] }];
  writeFileSync(join(project, "package.json"), JSON.stringify({ skills }));
  const row = {
    source, ref, sourceType: "github", commit: ref, via: ".", skillPath: "skills/" + name + "/SKILL.md",
    computedHash,
  };
  writeFileSync(join(project, "skills-lock.json"), JSON.stringify({ version: 2, skills: { [name]: row } }));
  const sync = (...args) => spawnSync(process.execPath, [verify, "--offline", "--synced-worker", ...args],
    { cwd: project, encoding: "utf8" });
  const item = { name, path: join(".agents", "skills", name), enabled: true, source: "project" };
  const file = join(project, item.path, "SKILL.md");
  cpSync(other(name), file);
  assert.notEqual(sync(ref).status, 0, "A different guide cannot satisfy this lock");
  assert.notEqual(copilotList(project, [item], ref).status, 0);
  cpSync(guide(name), file);
  assert.equal(sync(ref).status, 0);
  assert.notEqual(sync().status, 0);
  assert.equal(copilotList(project, [item], ref).status, 0);
  assert.notEqual(copilotList(project, [item]).status, 0);
  const changed = readFileSync(file);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(sync(ref).stderr, /differs from the reviewed file/);
  assert.match(copilotList(project, [item], ref).stderr, /different worker guide/);
  cpSync(pinnedNode, file);
  assert.notEqual(sync(ref).status, 0);
  assert.notEqual(copilotList(project, [item], ref).status, 0);
}

test("check the declared source, sync lock and actual worker copy independently", t => {
  const { project } = check(t);
  const name = "first-node-csv-worker";
  const docs = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
  const section = docs.split("## Pin the Node guide in package.json\n")[1].split("\n## ")[0];
  const pkg = JSON.parse(section.match(/^\x60{3}json\n([\s\S]+?)\n\x60{3}/m)[1]);
  const [{ source }] = pkg.skills;
  const ref = "68d77cadbb8e95343736f5e047e7ab6310befa3d";
  assert.equal(pkg.skills[0].ref, ref134);
  // Exercise the previous default even after the documentation moves forward.
  pkg.skills[0].ref = ref;
  const row = {
    source, ref, sourceType: "github", commit: ref, via: ".", skillPath: "skills/" + name + "/SKILL.md",
    computedHash: "1ac4deb125fdabc892cacf7c1533b7dbc2719eaea1d5a8fe422865307fd3171e",
  };
  const writeLock = () => writeFileSync(join(project, "skills-lock.json"),
    JSON.stringify({ version: 2, skills: { [name]: row } }));
  const verifyCopy = (...args) => spawnSync(process.execPath, [verify, "--offline", "--synced-worker", ...args],
    { cwd: project, encoding: "utf8" });
  writeFileSync(join(project, "package.json"), JSON.stringify(pkg));
  writeLock();
  const file = join(project, ".agents", "skills", name, "SKILL.md");
  cpSync(pinnedNode, file);
  const result = verifyCopy();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Verified the synced worker guide/);
  const dir = join(project, ".agents", "skills", name);
  const original = readFileSync(file, "utf8");
  assert.notEqual(verifyCopy(ref190).status, 0);
  assert.notEqual(verifyCopy("unreviewed").status, 0);
  assert.match(verifyCopy("skills-v1.11.0").stderr, /use --offline --synced-worker/);
  cpSync(releasedNode, file);
  assert.match(verifyCopy().stderr, /differs from the reviewed file/);
  writeFileSync(file, original.replace("Node.js", "Node.JS"));
  assert.match(verifyCopy().stderr, /differs from the reviewed file/);
  writeFileSync(file, original);
  writeFileSync(join(dir, "extra.md"), "Unexpected");
  assert.match(verifyCopy().stderr, /one regular SKILL.md/);
  rmSync(join(dir, "extra.md"));
  row.computedHash = "0".repeat(64);
  writeLock();
  assert.match(verifyCopy().stderr, /differs from skills-lock/);
  row.commit = "0".repeat(40);
  writeLock();
  assert.match(verifyCopy().stderr, /pinned worker source/);
  pkg.skills[0].ref = ref190;
  writeFileSync(join(project, "package.json"), JSON.stringify(pkg));
  assert.match(verifyCopy(ref190).stderr, /pinned worker source/);
  Object.assign(row, {
    ref: ref190, commit: ref190,
    computedHash: "fbfc984e58170346efd7d62efd7cdc44f462fa93563cc01b13772624d686a7b2",
  });
  writeLock();
  assert.notEqual(verifyCopy(ref190).status, 0, "New bytes cannot satisfy the 1.9.0 lock");
  cpSync(releasedNode, file);
  assert.equal(verifyCopy(ref190).status, 0);
  assert.notEqual(verifyCopy().status, 0, "Never infer the pin from an older project");
  writeFileSync(join(project, "package.json"), '{"skills":[]}');
  assert.match(verifyCopy().stderr, /pinned worker declaration/);
  writeFileSync(join(project, "package.json"), '{"not-public"');
  const invalid = verifyCopy();
  assert.match(invalid.stderr, /Invalid JSON in package.json/);
  assert.doesNotMatch(invalid.stderr, /not-public/);
});

function copilotList(project, input, ...args) {
  return spawnSync(process.execPath, [verify, "--offline", "--copilot-worker", ...args], {
    cwd: project, encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input),
  });
}

test("require an enabled project worker in Copilot's list without echoing other skills", t => {
  const { project } = check(t, "github-copilot");
  const name = "first-node-csv-worker";
  const path = join(".agents", "skills", name);
  const item = { name, path, enabled: true, source: "project" };
  const file = join(project, path, "SKILL.md");
  cpSync(pinnedNode, file);
  assert.notEqual(copilotList(project, [item], ref190).status, 0);
  assert.notEqual(copilotList(project, [item], "unreviewed").status, 0);
  const result = copilotList(project, [{ name: "unrelated" }, item]);
  assert.equal(result.status, 0, result.stderr);
  for (const input of [
    [], [item, item], [{ ...item, enabled: false }], [{ ...item, path: "../unrelated" }],
    [{ ...item, source: "personal" }], [{ ...item, path: undefined }], "unrelated: malformed JSON",
  ]) {
    const failed = copilotList(project, input);
    assert.notEqual(failed.status, 0);
    assert.doesNotMatch(failed.stderr, /unrelated/);
  }
  rmSync(file);
  symlinkSync(pinnedNode, file);
  assert.match(copilotList(project, [item]).stderr, /one regular/);
});

test("Copilot accepts the reviewed offline ZIP layout and rejects a changed or linked license", t => {
  const { project } = check(t, "github-copilot");
  const name = "first-node-csv-worker";
  const path = join(".agents", "skills", name);
  const listed = (...args) => copilotList(project, [{ name, path, enabled: true, source: "project" }], ...args);
  const license = join(project, path, "LICENSE");
  const original = new URL("../skills/LICENSE", import.meta.url);
  cpSync(pinnedNode, join(project, path, "SKILL.md"));
  cpSync(original, license);
  const result = listed();
  assert.equal(result.status, 0, result.stderr);
  cpSync(releasedNode, join(project, path, "SKILL.md"));
  assert.notEqual(listed().status, 0);
  assert.equal(listed(ref190).status, 0);
  cpSync(guide115(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref115).status, 0);
  cpSync(guide116(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref116).status, 0);
  cpSync(guide117(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref117).status, 0);
  cpSync(guide118(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref118).status, 0);
  cpSync(guide119(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref119).status, 0);
  cpSync(guide120(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref120).status, 0);
  cpSync(guide121(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref121).status, 0);
  cpSync(guide122(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref122).status, 0);
  cpSync(guide123(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref123).status, 0);
  cpSync(guide124(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref124).status, 0);
  assert.equal(listed(ref125).status, 0);
  assert.notEqual(listed(ref126).status, 0);
  cpSync(guide126(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref125).status, 0);
  assert.equal(listed(ref126).status, 0);
  assert.equal(listed(ref127).status, 0);
  assert.equal(listed(ref128).status, 0);
  assert.equal(listed(ref129).status, 0);
  assert.notEqual(listed(ref130).status, 0);
  cpSync(guide130(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref129).status, 0);
  assert.equal(listed(ref130).status, 0);
  assert.notEqual(listed(ref131).status, 0);
  cpSync(guide131(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref130).status, 0);
  assert.equal(listed(ref131).status, 0);
  assert.notEqual(listed(ref132).status, 0);
  cpSync(guide132(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref131).status, 0);
  assert.equal(listed(ref132).status, 0);
  assert.notEqual(listed(ref133).status, 0);
  cpSync(guide133(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref132).status, 0);
  assert.equal(listed(ref133).status, 0);
  assert.notEqual(listed(ref134).status, 0);
  cpSync(guide134(name), join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref133).status, 0);
  assert.equal(listed(ref134).status, 0);
  assert.notEqual(listed("skills-v1.34.0").status, 0, "A ZIP cannot stand in for a GitHub CLI tag");
  assert.notEqual(listed(ref114).status, 0);
  cpSync(guide114(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref114).status, 0);
  assert.notEqual(listed(ref113).status, 0);
  cpSync(guide113(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref113).status, 0);
  assert.notEqual(listed(ref112).status, 0);
  cpSync(guide112(name), join(project, path, "SKILL.md"));
  assert.equal(listed(ref112).status, 0);
  assert.notEqual(listed().status, 0);
  writeFileSync(license, Buffer.alloc(readFileSync(original).length));
  assert.match(listed(ref112).stderr, /license differs/);
  cpSync(releasedNode, join(project, path, "SKILL.md"));
  assert.notEqual(listed(ref190).status, 0);
  cpSync(pinnedNode, join(project, path, "SKILL.md"));
  assert.notEqual(listed().status, 0);
  rmSync(license);
  symlinkSync(original, license);
  assert.notEqual(listed().status, 0);
});

test("verify only the requested worker revision including GitHub CLI metadata", (t) => {
  const { dir, run, project } = check(t, "github-copilot");
  const name = "first-node-csv-worker";
  const file = join(dir, "..", name, "SKILL.md");
  const guide = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
  const rev = "68d77cadbb8e95343736f5e047e7ab6310befa3d";
  assert.ok(guide.includes('gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project'));
  const selected = name + "@" + rev;
  assert.notEqual(run(name).status, 0);
  const previous = new URL("./fixtures/first-node-csv-worker-1.0.1.txt", import.meta.url);
  const installed = (path, ref, tree, pin = false) => githubInstall(name, path, ref, tree, pin);
  const previousRef = "8f6e0a1c22a05813a5874589dac04fca12fd3eb0";
  assert.ok(guide.includes(previousRef));
  const pinned = new URL("./fixtures/first-node-csv-worker-1.1.0.txt", import.meta.url);
  const pinnedTree = "5a30a269b0165c245e6418b22733c451701bf05e";
  const released = new URL("./fixtures/first-node-csv-worker-1.3.0.txt", import.meta.url);
  const releasedRef = "264ef394656c39d15d70ad373f37b7743a7a31be";
  const releasedTree = "4294cc09b3fb22b03e71eba5890e4b330e912ef3";
  assert.ok(guide.includes(releasedRef));
  const guide140 = new URL("./fixtures/first-node-csv-worker-1.4.0.txt", import.meta.url);
  const ref140 = "3ef71ca704c01729cf5f52e17029252ef7c1c2fc";
  assert.ok(guide.includes(ref140));
  const old = installed(guide140, ref140, "ce0a4a839e56888114d9c560313fcd58211ee9f5", true);
  const guide150 = new URL("./fixtures/first-node-csv-worker-1.5.0.txt", import.meta.url);
  const ref150 = "b96c2c8d94c9c7cdaf73ae0279e6864da6e80b3a";
  assert.ok(guide.includes(ref150));
  const from150 = installed(guide150, ref150, "30c26e858cdd2ab0964edb6592fced5d1ee8e63c", true);
  const guide160 = new URL("./fixtures/first-node-csv-worker-1.6.0.txt", import.meta.url);
  const ref160 = "6f426ade07cccdab13e992e48a5dd99c4f54a741";
  assert.ok(guide.includes(ref160));
  const from160 = installed(guide160, ref160, "ccfaa43df58a09b5ba8cab2898fda323058fa9f9", true);
  const guide161 = new URL("./fixtures/first-node-csv-worker-1.6.1.txt", import.meta.url);
  const ref161 = "d92ffdf158c1d4b8489da6ce2666380d10ac131e";
  assert.ok(guide.includes(ref161));
  const from161 = installed(guide161, ref161, "a11129137db4ff0e8e84553c3ce23b20880106d2", true);
  const guide170 = new URL("./fixtures/first-node-csv-worker-1.7.0.txt", import.meta.url);
  const tree170 = "8f6786ca34f44d93efc0f5d28a2f237bdbf827d3";
  const ref170 = "dc3d891089a99230e4cf12d26c458ae566381e9a";
  assert.ok(guide.includes(ref170));
  const from170 = installed(guide170, ref170, tree170, true);
  const guide180 = new URL("./fixtures/first-node-csv-worker-1.8.0.txt", import.meta.url);
  const tree180 = "20ab9ca14921ef894c9544de1e97b4e09fc3d788";
  const ref180 = "3a580cbc86d1ae1593cc221f2b6396f962a45d27";
  assert.ok(guide.includes(ref180));
  const from180 = installed(guide180, ref180, tree180, true);
  const tree190 = "16da1ae796b3bdf19b6338dd43a9ec41b4386c11";
  const from190 = installed(releasedNode, ref190, tree190, true);
  assert.ok(guide.includes('"$skill@' + ref190 + '"'));
  const currentTree = "405269fed826745f7ea31188d0f714c23eab8a2e";
  const current = installed(pinnedNode, rev, currentTree, true);
  const tagged = installed(pinnedNode, tagRef, currentTree);
  const priorTagged = installed(pinnedNode, oldTag, currentTree);
  writeFileSync(file, installed(pinnedNode, ref190, tree190, true));
  assert.notEqual(run(name + "@" + ref190).status, 0, "New bytes must fail under the 1.9.0 pin");
  writeFileSync(file, installed(releasedNode, rev, currentTree, true));
  assert.notEqual(run(selected).status, 0, "Old bytes must fail under the new pin");
  writeFileSync(file, installed(file, ref180, tree180, true));
  assert.notEqual(run(name + "@" + ref180).status, 0, "The updated guide cannot stand in for 1.8.0");
  writeFileSync(file, installed(file, ref170, tree170, true));
  assert.notEqual(run(name + "@" + ref170).status, 0, "The invoice guide cannot stand in for 1.7.0");
  writeFileSync(file, from161.replace("first-worker@0.6.1", "first-worker@0.7.0"));
  assert.match(run(name + "@" + ref161).stderr, /differs from/);
  writeFileSync(file, from160.replace("first-worker@0.6.0", "first-worker@0.6.1"));
  assert.match(run(name + "@" + ref160).stderr, /differs from/);
  writeFileSync(file, from150.replace("first-worker@0.5.0", "first-worker@0.6.0"));
  assert.match(run(name + "@" + ref150).stderr, /differs from/);
  writeFileSync(file, old.replace("first-worker@0.4.0", "first-worker@0.5.0"));
  assert.match(run(name + "@" + ref140).stderr, /differs from/);
  writeFileSync(file, installed(file, releasedRef, releasedTree, true));
  assert.notEqual(run(name + "@" + releasedRef).status, 0);
  writeFileSync(file, from170.replace("first-worker@0.7.0", "first-worker@0.6.1"));
  assert.match(run(name + "@" + ref170).stderr, /differs from/);
  writeFileSync(file, from180.replace("first-worker@0.8.0", "first-worker@0.7.0"));
  assert.match(run(name + "@" + ref180).stderr, /differs from/);
  writeFileSync(file, from190.replace("first-worker@0.8.1", "first-worker@0.8.0"));
  assert.match(run(name + "@" + ref190).stderr, /differs from/);
  writeFileSync(file, current.replace("first-worker@0.9.0", "first-worker@0.8.1"));
  assert.match(run(selected).stderr, /differs from/);
  // New contents with the old pin and tree must still be rejected.
  writeFileSync(file, installed(guide140, previousRef, pinnedTree, true));
  assert.notEqual(run(name + "@" + previousRef).status, 0);
  const tree = "cdd892107764604ecbd5835b84d93f368ba1a4f0";
  for (const [selector, text] of [
    [name, installed(previous, "fec546c12838c6d315748eb86bcc35762f2ba2db", tree)],
    [name + "@skills-v1.0.1", installed(previous, "refs/tags/skills-v1.0.1", tree)],
    [name + "@" + previousRef, installed(pinned, previousRef, pinnedTree, true)],
    [name + "@" + releasedRef, installed(released, releasedRef, releasedTree, true)],
    [name + "@" + ref140, old],
    [name + "@" + ref150, from150],
    [name + "@" + ref160, from160],
    [name + "@" + ref161, from161],
    [name + "@" + ref170, from170],
    [name + "@" + ref180, from180],
    [name + "@" + ref190, from190],
    [selected, current],
  ]) {
    writeFileSync(file, text);
    const result = run(selector);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /github-copilot first-node-csv-worker matches/);
    assert.notEqual(run(selector === selected ? name : selected).status, 0);
    writeFileSync(file, text.replace("github-ref:", "github-tag:"));
    assert.match(run(selector).stderr, /differs from/);
  }
  writeFileSync(file, current);
  checkTagCopy(file, run, name, selected, tagged, guide);
  checkTagCopy(file, run, name, selected, priorTagged, guide, oldTag);
  writeFileSync(file, current);
  // A verified GitHub CLI install can coexist with different bytes under .github.
  const native = join(project, ".github", "skills", name, "SKILL.md");
  const listed = (path, ...args) => copilotList(project, [{ name, path, source: "project", enabled: true }], ...args);
  cpSync(guide170, native);
  assert.equal(run(selected).status, 0);
  assert.match(listed(native).stderr, /different worker guide/);
  assert.equal(listed(file).status, 0);
  cpSync(releasedNode, native);
  assert.notEqual(listed(native).status, 0);
  assert.equal(listed(native, ref190).status, 0);
  writeFileSync(file, from190);
  assert.equal(listed(file, ref190).status, 0);
  assert.notEqual(listed(file).status, 0);
  writeFileSync(file, current);
  cpSync(pinnedNode, native);
  assert.equal(listed(native).status, 0);
  // The two releases have identical source bytes and different GitHub metadata.
  const tag = "skills-v1.11.0";
  assert.notEqual(listed(native, tag).status, 0);
  writeFileSync(file, tagged);
  assert.equal(listed(file, tag).status, 0);
  assert.notEqual(listed(file, "skills-v1.10.0").status, 0);
  assert.notEqual(listed(file).status, 0);
  writeFileSync(file, tagged.replace("github-ref:", "github-tag:"));
  assert.notEqual(listed(file, tag).status, 0);
  writeFileSync(file, priorTagged);
  assert.equal(listed(file, "skills-v1.10.0").status, 0);
  writeFileSync(file, current);
  writeFileSync(native, readFileSync(native, "utf8").replace("first-worker@0.9.0", "first-worker@0.8.1"));
  assert.match(listed(native).stderr, /different worker guide/);
  checkClientCopies(project, run, name, selected);
  for (const client of ["cursor", "opencode"]) {
    const result = run(selected, [client]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(client + " " + name + " matches"));
    assert.match(run(undefined, [client]).stderr, /Use --offline/);
  }
  assert.match(run(selected, ["cursor", "opencode"]).stderr, /one client per directory/);
  writeFileSync(file, current.replace("github-pinned:", "github-edited:"));
  assert.match(run(selected).stderr, /differs from/);
  assert.match(check(t, "github-copilot", "codex").run(name).stderr, /one client per directory/);
});

test("check only raw Django guides at the selected project paths", t => {
  const { project, run } = check(t, "codex");
  const verifyDjango = () => spawnSync(process.execPath,
    [verify, "--offline", "--django-source", project, "codex", "claude-code"], { encoding: "utf8" });
  const result = verifyDjango();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex first-django-worker matches/);
  assert.match(result.stdout, /claude-code first-django-worker matches/);
  assert.match(result.stdout, /first-django-worker sha256:[a-f0-9]{64} local/);
  assert.notEqual(run("first-django-worker").status, 0);

  const dir = join(project, ".claude", "skills", "first-django-worker");
  const file = join(dir, "SKILL.md");
  const original = readFileSync(file);
  const changed = Buffer.from(original);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(verifyDjango().stderr, /differs from/);
  rmSync(file);
  writeFileSync(join(dir, "guide.md"), original);
  assert.match(verifyDjango().stderr, /one regular SKILL.md/);
});

test("check only raw Pydantic AI guides at the selected project paths", t => {
  const { project, run } = check(t, "codex");
  const name = "first-pydantic-ai-worker";
  const verifyPydantic = (script = verify) => spawnSync(process.execPath,
    [script, "--offline", "--pydantic-source", project, "codex", "claude-code"], { encoding: "utf8" });
  const result = verifyPydantic();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex first-pydantic-ai-worker matches/);
  assert.match(result.stdout, /claude-code first-pydantic-ai-worker matches/);
  assert.match(result.stdout, /first-pydantic-ai-worker sha256:9cef8a64ba92397d486b36c6b7347f58641c9338e3767586bfc26abce68747fc local/);
  assert.notEqual(run(name).status, 0);

  const dir = join(project, ".claude", "skills", name);
  const file = join(dir, "SKILL.md");
  const original = readFileSync(file);
  const changed = Buffer.from(original);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(verifyPydantic().stderr, /differs from/);
  writeFileSync(file, original);
  writeFileSync(join(dir, "extra.md"), "Unexpected file\n");
  assert.match(verifyPydantic().stderr, /one regular SKILL.md/);
  rmSync(join(dir, "extra.md"));

  // Run a copied verifier so its reviewed source can change without touching the repository.
  const script = join(project, "examples", "verify-skills.mjs");
  const reviewed = join(project, "skills", name, "SKILL.md");
  cpSync(verify, script);
  cpSync(file, reviewed);
  assert.equal(verifyPydantic(script).status, 0);
  // Matching copies must not hide a source that differs from the pinned digest.
  for (const path of [reviewed, file, join(project, ".agents", "skills", name, "SKILL.md")]) writeFileSync(path, changed);
  assert.match(verifyPydantic(script).stderr, /guide source changed/);
});

const releasedCalculation = new URL("./fixtures/first-fastapi-worker-c0c9886.txt", import.meta.url);

test("check the FastAPI router source separately from installed GitHub copies", t => {
  const { project } = check(t);
  const run = () => spawnSync(process.execPath,
    [verify, "--offline", "--fastapi-source", project, "codex", "claude-code"], { encoding: "utf8" });
  const file = join(project, ".agents", "skills", "first-fastapi-worker", "SKILL.md");
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex first-fastapi-worker matches/);
  assert.match(result.stdout, /claude-code first-fastapi-worker matches/);
  writeFileSync(file, readFileSync(file, "utf8").replace("--app-jobs", "--app-jobx"));
  assert.match(run().stderr, /differs from/);
  cpSync(releasedCalculation, file);
  assert.notEqual(run().status, 0);
  cpSync(guide112("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide113("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide119("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide127("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide126("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
  cpSync(guide121("first-fastapi-worker"), file);
  assert.notEqual(run().status, 0);
});

test("verify the FastAPI guide and its pinned GitHub metadata", (t) => {
  const { dir, run, project } = check(t, "codex");
  const name = "first-fastapi-worker";
  const file = join(dir, "..", name, "SKILL.md");
  const guide = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
  const rev = "c0c98865c6935b6dadf50b9fca12bc23000b610f";
  const selected = name + "@" + rev;
  assert.notEqual(run(selected).status, 0, "An unpinned copy must not pass");
  const render = (path, ref, tree, pin = true) => githubInstall(name, path, ref, tree, pin);
  const previous = new URL("./fixtures/first-fastapi-worker-1.3.0.txt", import.meta.url);
  const waitGuide = new URL("./fixtures/first-fastapi-worker-1.4.0.txt", import.meta.url);
  const standalone = new URL("./fixtures/first-fastapi-worker-1.5.0.txt", import.meta.url);
  const approval = new URL("./fixtures/first-fastapi-worker-148c67d.txt", import.meta.url);
  const editable = new URL("./fixtures/first-fastapi-worker-25fed65.txt", import.meta.url);
  const editableRef = "25fed65ceb413ca22fd320588ea12ecb456d1f66";
  const editableTree = "f513b73173b37370de759fe22c846aeb89eff524";
  assert.ok(guide.includes(editableRef));
  const currentTree = "a6742a98676c8886ee70a7af8a922b01e50faa47";
  const released = new URL("./fixtures/first-fastapi-worker-534e444.txt", import.meta.url);
  const priorRef = "534e444b6ec5ee6e6693484d974293cac0628af3";
  const priorTagged = render(released, oldTag, currentTree, false);
  assert.ok(guide.includes(priorRef));
  const calculationTree = "36c93571792fcad7c05fa4844327dbf5d603616b";
  const installed = render(releasedCalculation, rev, calculationTree);
  const tagged = render(releasedCalculation, tagRef, calculationTree, false);
  const wrongSource = render(file, rev, calculationTree);
  writeFileSync(file, render(file, editableRef, editableTree));
  assert.notEqual(run(name + "@" + editableRef).status, 0);
  writeFileSync(file, wrongSource);
  assert.notEqual(run(selected).status, 0, "New text cannot use the previous pin");
  for (const [fixture, pin, tree] of [
    [previous, "50db53f8d287480c61f5c3dd571ea19a34c8548e", "be6190cc8e673dd48fa73b319e5187cfb8991e65"],
    [previous, "fd1b56840aad172ef34a35e027b53aaaa49294f1", "be6190cc8e673dd48fa73b319e5187cfb8991e65"],
    [waitGuide, "6a5f6e8ae0cab8fb157c0d2899f8afd0b7b78ff3", "82d2662d35f3321ffb36dd73153da7bdfe163e6d"],
    [standalone, "6c2f9ded1c57ded2e94e6a9c85f4452219f444d8", "ec76cd3af23e59e2813c28c0413591e203389ba9"],
    [approval, "148c67ddc86b4c6aad49a8094ce1ce98913b7b82", "4784df92eab2f62b8020f94d5cd1bf9c82c4c3b8"],
    [editable, editableRef, editableTree],
    [released, priorRef, currentTree],
  ]) {
    writeFileSync(file, render(fixture, pin, tree));
    const earlier = run(name + "@" + pin);
    assert.equal(earlier.status, 0, earlier.stderr);
    assert.notEqual(run(selected).status, 0, "A previous install cannot stand in for the current pin");
  }
  writeFileSync(file, installed);
  const result = run(selected);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex first-fastapi-worker matches/);
  checkTagCopy(file, run, name, selected, tagged, guide);
  checkTagCopy(file, run, name, selected, priorTagged, guide, oldTag);
  writeFileSync(file, installed);
  checkClientCopies(project, run, name, selected);
  assert.notEqual(run(name).status, 0);
  writeFileSync(file, installed.replace("github-pinned:", "github-edited:"));
  assert.match(run(selected).stderr, /differs from/);
  writeFileSync(file, installed.replace("receipt --recover", "receipt --rebuild"));
  assert.match(run(selected).stderr, /differs from/);
  writeFileSync(file, installed.replace("31,002", "34,927"));
  assert.match(run(selected).stderr, /differs from/);
});

const releasedGuides = new Map([
  [ref112, ["1.12.0", guide112]],
  [ref113, ["1.13.0", guide113]],
  [ref114, ["1.14.0", guide114]],
  [ref115, ["1.15.0", guide115]],
  [ref116, ["1.16.0", guide116]],
  [ref117, ["1.17.0", guide117]],
  [ref118, ["1.18.0", guide118]],
  [ref119, ["1.19.0", guide119]],
  [ref120, ["1.20.0", guide120]],
  [ref121, ["1.21.0", guide121]],
  [ref122, ["1.22.0", guide122]],
  [ref123, ["1.23.0", guide123]],
  [ref124, ["1.24.0", guide124]],
  [ref125, ["1.25.0", guide124]],
  [ref126, ["1.26.0", guide126]],
  [ref127, ["1.27.0", guide127]],
  [ref128, ["1.28.0", guide128]],
  [ref129, ["1.29.0", guide129]],
  [ref130, ["1.30.0", guide130]],
  [ref131, ["1.31.0", guide131]],
  [ref132, ["1.32.0", guide132]],
  [ref133, ["1.33.0", guide133]],
  [ref134, ["1.34.0", guide134]],
]);

const githubGuides = [
  ["first-node-csv-worker", ref112, "1ff5357a8908ad33b5aa79d9c8ea0b5a0e4b3522", pinnedNode],
  ["first-fastapi-worker", ref112, "be5f4bd01953f66d19754253071152b7e6e19924", releasedCalculation],
  ["first-node-csv-worker", ref113, "8d5e8102d99fcdb4920b068b949815dd4b6839bc", guide112("first-node-csv-worker")],
  ["first-fastapi-worker", ref113, "35521e01b6bfc615bf5b85707afa315c3271f11c", guide112("first-fastapi-worker")],
  ["first-node-csv-worker", ref114, "88545639b44e55e9d794e6e24d81163e552ec3e2", guide113("first-node-csv-worker")],
  ["first-fastapi-worker", ref114, "657629918de9ae4ba22174331e0b222f83ba0684", guide113("first-fastapi-worker")],
  ["first-node-csv-worker", ref115, "f8f7cd716ea8339831edd91b835a825a3600ff5e", guide114("first-node-csv-worker")],
  ["first-fastapi-worker", ref115, "657629918de9ae4ba22174331e0b222f83ba0684"],
  ["first-django-worker", ref115, "1e62bb8594d2a7414bfa583d47829a4eef5bd0d4"],
  ["first-django-worker", ref116, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref116, "34d7264abcc22685bd30d083a86cf1d0dbc4f756", guide115("first-fastapi-worker")],
  ["first-node-csv-worker", ref116, "f09d3fda0c1ea0e2421e695063d54780d5c2ca53", guide115("first-node-csv-worker")],
  ["first-django-worker", ref117, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref117, "34d7264abcc22685bd30d083a86cf1d0dbc4f756", guide115("first-fastapi-worker")],
  ["first-node-csv-worker", ref117, "f7c82d9877fd0bfb84a0e40845ca4d2e194143b2", guide116("first-node-csv-worker")],
  ["first-django-worker", ref118, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref118, "407ee380895d9b311a624efbba6eb936ece93a16", guide117("first-fastapi-worker")],
  ["first-node-csv-worker", ref118, "6480dfbaa2415b1de2140ba95154cbd8feeaad72", guide117("first-node-csv-worker")],
  ["first-django-worker", ref119, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref119, "407ee380895d9b311a624efbba6eb936ece93a16", guide117("first-fastapi-worker")],
  ["first-node-csv-worker", ref119, "6da379ae2572bf46667401bfc0682b805c19a89a", guide118("first-node-csv-worker")],
  ["first-django-worker", ref120, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref120, "8ea6f6c86ae1853c0ebe4918619026741383960c", guide119("first-fastapi-worker")],
  ["first-node-csv-worker", ref120, "16c7ec12a1ea4d97f55a63c60989fc806d652e74", guide119("first-node-csv-worker")],
  ["first-django-worker", ref121, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref121, "8ea6f6c86ae1853c0ebe4918619026741383960c", guide119("first-fastapi-worker")],
  ["first-node-csv-worker", ref121, "4c9c63e80057dc6a857cd58a76240ec2e0169cfc", guide120("first-node-csv-worker")],
  ["first-django-worker", ref122, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref122, "63d8b5edffff2374dd620fbfcc19bdddfe377949", guide121("first-fastapi-worker")],
  ["first-node-csv-worker", ref122, "48aaf7d1fe1274588cefcb83c9a108ee427d49aa", guide121("first-node-csv-worker")],
  ["first-django-worker", ref123, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref123, "63d8b5edffff2374dd620fbfcc19bdddfe377949", guide121("first-fastapi-worker")],
  ["first-node-csv-worker", ref123, "2a023cd616c1929224fba3b811b4e076fd6a3864", guide122("first-node-csv-worker")],
  ["first-django-worker", ref124, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref124, "63d8b5edffff2374dd620fbfcc19bdddfe377949", guide121("first-fastapi-worker")],
  ["first-node-csv-worker", ref124, "b49a5a561c3d8399ad2a589f5f708a7a9f6d4b9b", guide123("first-node-csv-worker")],
  ["first-django-worker", ref125, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref125, "63d8b5edffff2374dd620fbfcc19bdddfe377949", guide121("first-fastapi-worker")],
  ["first-node-csv-worker", ref125, "b49a5a561c3d8399ad2a589f5f708a7a9f6d4b9b", guide123("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref125, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref126, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref126, "63d8b5edffff2374dd620fbfcc19bdddfe377949", guide121("first-fastapi-worker")],
  ["first-node-csv-worker", ref126, "2f384f1b824eb9976f8ed30bd135fc1405f049a7", guide124("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref126, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref127, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref127, "3ff86f67c79f7605a323c9e1542a516dd6d7f251", guide126("first-fastapi-worker")],
  ["first-node-csv-worker", ref127, "2f384f1b824eb9976f8ed30bd135fc1405f049a7", guide124("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref127, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref128, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref128, "f93bfbaae6010fd3042f9d47fcc084ff10c87cc7", guide127("first-fastapi-worker")],
  ["first-node-csv-worker", ref128, "2f384f1b824eb9976f8ed30bd135fc1405f049a7", guide124("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref128, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref129, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref129, "f93bfbaae6010fd3042f9d47fcc084ff10c87cc7", guide127("first-fastapi-worker")],
  ["first-node-csv-worker", ref129, "2f384f1b824eb9976f8ed30bd135fc1405f049a7", guide124("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref129, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref130, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref130, "f93bfbaae6010fd3042f9d47fcc084ff10c87cc7", guide127("first-fastapi-worker")],
  ["first-node-csv-worker", ref130, "5931967d0be2f16105fcf36a1887e0d97731f15d", guide129("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref130, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref131, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref131, "f93bfbaae6010fd3042f9d47fcc084ff10c87cc7", guide127("first-fastapi-worker")],
  ["first-node-csv-worker", ref131, "ef2a64b7974107982825ed884dbf0b637a2a4186", guide130("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref131, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref132, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref132, "85b20ee53eb1beb8418af81777a4a9d6e38f5479", guide131("first-fastapi-worker")],
  ["first-node-csv-worker", ref132, "07c26f20fbaf23f2fe393ab9d76d5e453d6e0b3d", guide131("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref132, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref133, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref133, "e0ef39fbb65354b0701cb2e86f1b72ac18574d1d", guide132("first-fastapi-worker")],
  ["first-node-csv-worker", ref133, "be157a7372fea049271161299735854e859d72f0", guide132("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref133, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
  ["first-django-worker", ref134, "ec18050a4a379b1accade0b05fce6098b0ca99b0", guide115("first-django-worker")],
  ["first-fastapi-worker", ref134, "cfc19fa2cb972760c28cd0a7fecb5852abd6751a", guide133("first-fastapi-worker")],
  ["first-node-csv-worker", ref134, "806517d6811c817bdf7ca86b1a1e4363df645f07", guide133("first-node-csv-worker")],
  ["first-pydantic-ai-worker", ref134, "c4aa441fe6d289bb00f5d7f2a0f35eaf5fc51121"],
];

for (const [name, rev, tree, previous] of githubGuides) {
  const [version, sourceFile] = releasedGuides.get(rev);
  test("verify the " + version + " pin and tag independently for " + name, t => {
    const { dir, run, project } = check(t, "codex");
    const file = join(dir, "..", name, "SKILL.md");
    const guide = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
    const tag = "refs/tags/skills-v" + version;
    assert.match(rev, /^[a-f0-9]{40}$/);
    const selected = name + "@" + rev;
    const path = sourceFile(name);
    const pinned = githubInstall(name, path, rev, tree, true);
    const tagged = githubInstall(name, path, tag, tree, false);
    assert.notEqual(run(selected).status, 0, "A raw source file is not a GitHub install");
    if (rev !== ref134) {
      const earlier = name === "first-node-csv-worker" ? '"$skill@' + rev + '"' : rev + "/skills/" + name;
      assert.ok(guide.includes(earlier) || guide.includes('"' + selected + '"'));
    } else {
      assert.ok(guide.includes("rev=" + rev + "\nskill=" + name));
    }
    if (!readFileSync(file).equals(readFileSync(path))) {
      writeFileSync(file, githubInstall(name, file, rev, tree, true));
      assert.notEqual(run(selected).status, 0, "Current guide with " + version + " metadata");
    }
    if (previous) {
      writeFileSync(file, githubInstall(name, previous, rev, tree, true));
      assert.notEqual(run(selected).status, 0, "Old guide with new metadata");
    }
    writeFileSync(file, pinned);
    const result = run(selected);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("codex " + name + " matches"));
    assert.ok(result.stdout.includes(name + " GitHub CLI " + rev));
    // Releases can share a skill tree. The installed metadata must still match its pin.
    for (const [otherName, otherRev, otherTree] of githubGuides) {
      if (name === otherName && tree === otherTree && rev !== otherRev) {
        assert.match(run(name + "@" + otherRev).stderr, /differs from/);
      }
    }
    const amp = run(selected, ["amp"]);
    assert.equal(amp.status, 0, amp.stderr);
    assert.ok(amp.stdout.includes("amp " + name + " matches"));
    assert.match(run(selected, ["amp", "codex"]).stderr, /one client per directory/);
    if (name === "first-node-csv-worker") {
      const item = { name, path: file, enabled: true, source: "project" };
      assert.equal(copilotList(project, [item], rev).status, 0);
      assert.notEqual(copilotList(project, [item], rev === ref114 ? ref113 : ref114).status, 0);
      const release = "skills-v" + version;
      assert.notEqual(copilotList(project, [item], release).status, 0);
      writeFileSync(file, tagged);
      assert.equal(copilotList(project, [item], release).status, 0);
      assert.notEqual(copilotList(project, [item], rev).status, 0);
      writeFileSync(file, pinned);
    }
    checkClientCopies(project, run, name, selected);
    checkTagCopy(file, run, name, selected, tagged, guide, tag);
    if (name === "first-pydantic-ai-worker") {
      writeFileSync(file, pinned.replace("license: MIT\n", ""));
      assert.match(run(selected).stderr, /changed size/);
      writeFileSync(file, pinned.replace("license: MIT", "license: ISC"));
      assert.match(run(selected).stderr, /differs from/);
    }
    for (const [selector, text] of [[selected, pinned], [name + "@skills-v" + version, tagged]]) {
      writeFileSync(file, text.replace("\n# ", "\n! "));
      assert.match(run(selector).stderr, /differs from/);
      assert.match(run(selector, ["amp"]).stderr, /differs from/);
    }
  });
}

const receipt = "approved-job-receipt";
const receiptRef = ref129;
const receiptTag = "skills-v1.29.0";
const receiptTree = "9b5f54dbedb20269c19f07a2c6769bef74b2f74a";
const receiptSource = new URL("../skills/approved-job-receipt/SKILL.md", import.meta.url);
const receiptForms = () => ({
  raw: readFileSync(receiptSource, "utf8"),
  pinned: githubInstall(receipt, receiptSource, receiptRef, receiptTree, true),
  tagged: githubInstall(receipt, receiptSource, "refs/tags/" + receiptTag, receiptTree, false),
});
const sha256 = text => createHash("sha256").update(text).digest("hex");

function installReceipt(project, text) {
  for (const dir of [".agents", ".claude"]) {
    writeFileSync(join(project, dir, "skills", receipt, "SKILL.md"), text);
  }
}

function editSameSize(file) {
  const bytes = readFileSync(file);
  bytes[bytes.length >> 1] ^= 1;
  writeFileSync(file, bytes);
}

function acceptReceipts(result) {
  assert.equal(result.status, 0, result.stderr);
  for (const client of ["codex", "claude-code"]) {
    assert.ok(result.stdout.includes(client + " " + receipt + " matches"));
  }
}

// Change only the second client's copy, so checking the first one is not enough.
function rejectReceiptChanges(project, verifyCopies, otherForms) {
  const dir = join(project, ".claude", "skills", receipt);
  const good = join(project, "good-copy");
  const skill = join(dir, "SKILL.md");
  const reference = join(dir, "references", "acceptance.md");
  cpSync(dir, good, { recursive: true });
  const reset = () => {
    rmSync(dir, { recursive: true });
    cpSync(good, dir, { recursive: true });
  };
  // Every link points to matching content. Only the link itself is wrong.
  const link = (path, type) => {
    rmSync(join(dir, path), { recursive: true });
    symlinkSync(join(good, path), join(dir, path), type);
  };
  const changes = [
    ["missing reference", () => rmSync(reference)],
    ["replaced reference", () => writeFileSync(reference, "# Another checklist\n")],
    ["same-size SKILL.md edit", () => editSameSize(skill)],
    ["same-size reference edit", () => editSameSize(reference)],
    ["linked SKILL.md", () => link("SKILL.md", "file")],
    ["linked reference", () => link(join("references", "acceptance.md"), "file")],
    ["linked references directory", () => link("references", "dir")],
    ["linked skill directory", () => link(".", "dir")],
    ["license beside SKILL.md", () => cpSync(new URL("../skills/LICENSE", import.meta.url), join(dir, "LICENSE"))],
    ["extra file in references", () => writeFileSync(join(dir, "references", "extra.md"), "Unexpected\n")],
    ...Object.entries(otherForms).map(([form, text]) => [form + " SKILL.md", () => writeFileSync(skill, text)]),
  ];
  for (const [label, change] of changes) {
    reset();
    change();
    assert.notEqual(verifyCopies().status, 0, label);
  }
  // The rejections above mean nothing if reset leaves a bad copy.
  reset();
  acceptReceipts(verifyCopies());
  editSameSize(join(project, ".agents", "skills", receipt, "references", "acceptance.md"));
  assert.notEqual(verifyCopies().status, 0, "The first client's reference must also match");
}

test("check both files in raw approval guides at the selected project paths", t => {
  const { project } = check(t);
  const verifyApproval = () => spawnSync(process.execPath,
    [verify, "--offline", "--approval-source", project, "codex", "claude-code"], { encoding: "utf8" });
  acceptReceipts(verifyApproval());
  const { pinned, tagged } = receiptForms();
  rejectReceiptChanges(project, verifyApproval, { pinned, tagged });
});

test("check both files in pinned GitHub CLI approval guides", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const { raw, pinned, tagged } = receiptForms();
  // Digest of the file GitHub CLI installed, so the generated copy cannot drift from it.
  assert.equal(sha256(pinned), "adf34c21ee2a4bab7c824d1dc84da3811298cf5e18fb0c64480d5bafb70da187");
  installReceipt(project, pinned);
  const verifyPinned = () => run(receipt + "@" + receiptRef);
  acceptReceipts(verifyPinned());
  rejectReceiptChanges(project, verifyPinned, { raw, tagged });
});

test("check both files in tagged GitHub CLI approval guides", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const { raw, pinned, tagged } = receiptForms();
  assert.equal(sha256(tagged), "1a86d4c9a3f0221f89999db8e5bb33efc2551d105c6237caebe21b0b1e780ec4");
  installReceipt(project, tagged);
  const verifyTagged = () => run(receipt + "@" + receiptTag);
  acceptReceipts(verifyTagged());
  // The pinned test covers file layout. Here, check the tag's own digest and reference.
  const dir = join(project, ".claude", "skills", receipt);
  for (const [form, text] of Object.entries({ raw, pinned })) {
    writeFileSync(join(dir, "SKILL.md"), text);
    assert.notEqual(verifyTagged().status, 0, form + " SKILL.md");
  }
  writeFileSync(join(dir, "SKILL.md"), tagged);
  editSameSize(join(dir, "references", "acceptance.md"));
  assert.notEqual(verifyTagged().status, 0, "A tag must also check the reference");
});

test("OpenCode checks the approval reference and a conflicting native skill", t => {
  const { project, run } = check(t, "opencode");
  installReceipt(project, receiptForms().pinned);
  const selected = receipt + "@" + receiptRef;
  const result = run(selected);
  assert.equal(result.status, 0, result.stderr);
  const reference = join(project, ".agents", "skills", receipt, "references", "acceptance.md");
  const original = readFileSync(reference);
  editSameSize(reference);
  assert.notEqual(run(selected).status, 0, "Edited reference");
  writeFileSync(reference, original);
  cpSync(receiptSource, join(project, ".opencode", "skills", receipt, "SKILL.md"));
  assert.notEqual(run(selected).status, 0, "Conflicting native skill");
  // Cursor reads the same shared copy, so only the native skill caused the failure.
  assert.equal(run(selected, ["cursor"]).status, 0);
});

test("both approval files also verify at 1.30.0 with the original acceptance checks", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const pinned = githubInstall(receipt, receiptSource, ref130, receiptTree, true);
  const tagged = githubInstall(receipt, receiptSource, "refs/tags/skills-v1.30.0", receiptTree, false);
  installReceipt(project, pinned);
  const pin = () => run(receipt + "@" + ref130);
  const tag = () => run(receipt + "@skills-v1.30.0");
  assert.equal(pin().status, 0);
  assert.notEqual(tag().status, 0);
  installReceipt(project, tagged);
  assert.equal(tag().status, 0);
  assert.notEqual(pin().status, 0);
  writeFileSync(join(project, ".claude", "skills", receipt, "references", "acceptance.md"), "changed");
  assert.notEqual(tag().status, 0);
});

test("both approval files also verify at 1.31.0 with the original acceptance checks", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const pinned = githubInstall(receipt, receiptSource, ref131, receiptTree, true);
  const tagged = githubInstall(receipt, receiptSource, "refs/tags/skills-v1.31.0", receiptTree, false);
  installReceipt(project, pinned);
  const pin = () => run(receipt + "@" + ref131);
  const tag = () => run(receipt + "@skills-v1.31.0");
  assert.equal(pin().status, 0);
  assert.notEqual(tag().status, 0);
  installReceipt(project, tagged);
  assert.equal(tag().status, 0);
  assert.notEqual(pin().status, 0);
  writeFileSync(join(project, ".claude", "skills", receipt, "references", "acceptance.md"), "changed");
  assert.notEqual(tag().status, 0);
});

test("both approval files also verify at 1.32.0 with the original acceptance checks", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const pinned = githubInstall(receipt, receiptSource, ref132, receiptTree, true);
  const tagged = githubInstall(receipt, receiptSource, "refs/tags/skills-v1.32.0", receiptTree, false);
  installReceipt(project, pinned);
  const pin = () => run(receipt + "@" + ref132);
  const tag = () => run(receipt + "@skills-v1.32.0");
  assert.equal(pin().status, 0);
  assert.notEqual(tag().status, 0);
  installReceipt(project, tagged);
  assert.equal(tag().status, 0);
  assert.notEqual(pin().status, 0);
  writeFileSync(join(project, ".claude", "skills", receipt, "references", "acceptance.md"), "changed");
  assert.notEqual(tag().status, 0);
});

test("both approval files also verify at 1.33.0 with the original acceptance checks", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const pinned = githubInstall(receipt, receiptSource, ref133, receiptTree, true);
  const tagged = githubInstall(receipt, receiptSource, "refs/tags/skills-v1.33.0", receiptTree, false);
  installReceipt(project, pinned);
  const pin = () => run(receipt + "@" + ref133);
  const tag = () => run(receipt + "@skills-v1.33.0");
  assert.equal(pin().status, 0);
  assert.notEqual(tag().status, 0);
  installReceipt(project, tagged);
  assert.equal(tag().status, 0);
  assert.notEqual(pin().status, 0);
  writeFileSync(join(project, ".claude", "skills", receipt, "references", "acceptance.md"), "changed");
  assert.notEqual(tag().status, 0);
});

test("both approval files also verify at 1.34.0 with the original acceptance checks", t => {
  const { project, run } = check(t, "codex", "claude-code");
  const pinned = githubInstall(receipt, receiptSource, ref134, receiptTree, true);
  const tagged = githubInstall(receipt, receiptSource, "refs/tags/skills-v1.34.0", receiptTree, false);
  installReceipt(project, pinned);
  const pin = () => run(receipt + "@" + ref134);
  const tag = () => run(receipt + "@skills-v1.34.0");
  assert.equal(pin().status, 0);
  assert.notEqual(tag().status, 0);
  installReceipt(project, tagged);
  assert.equal(tag().status, 0);
  assert.notEqual(pin().status, 0);
  writeFileSync(join(project, ".claude", "skills", receipt, "references", "acceptance.md"), "changed");
  assert.notEqual(tag().status, 0);
});
