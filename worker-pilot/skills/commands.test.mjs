import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { choose, clients, guides, revision } from "./commands.mjs";

const pin = "ae46968be765a4577c1ed9eb2e9374cc815ded3f";
const nextPin = "0b067c9b052f55c4236d2bec45bda9f758e9cc48";
const examplesRepo = "primitivesystemsdev/examples";
const nextRepo = "primitivesystemsdev/nextjs-background-jobs";
const guideRows = [
  ["first-node-csv-worker", "Node.js", examplesRepo, pin],
  ["first-fastapi-worker", "FastAPI", examplesRepo, pin],
  ["first-django-worker", "Django", examplesRepo, pin],
  ["first-nextjs-export", "Next.js", nextRepo, nextPin],
  ["first-pydantic-ai-worker", "Pydantic AI", examplesRepo, pin],
];
const clientRows = [
  ["codex", "Codex", ".agents"],
  ["claude-code", "Claude Code", ".claude"],
  ["github-copilot", "GitHub Copilot", ".agents"],
  ["cursor", "Cursor", ".agents"],
  ["opencode", "OpenCode", ".agents"],
  ["amp", "Amp", ".agents"],
  ["kiro-cli", "Kiro CLI", ".kiro"],
  ["junie", "JetBrains Junie", ".junie"],
  ["windsurf", "Devin Local (Windsurf)", ".windsurf"],
  ["cline", "Cline", ".agents"],
  ["gemini-cli", "Gemini CLI", ".agents"],
];

const build = () => execFileSync(process.execPath, [fileURLToPath(new URL("build.mjs", import.meta.url))], { encoding: "utf8" });
const page = build();
const script = page.match(/<script type="module">([\s\S]*)<\/script>/)[1];

// Run the built script with only the DOM features used on load and change.
function openPage(hash, { source = script, crypto = globalThis.crypto } = {}) {
  const elements = new Map();
  const inputs = [];
  const options = [];
  const element = () => ({
    textContent: "",
    addEventListener(type, listener) { this[`on${type}`] = listener; },
    removeAttribute(name) { delete this[name]; },
    append() {},
  });
  elements.set("agent", {
    ...element(),
    value: "",
    add: option => options.push(option),
    get selectedOptions() { return options.filter(({ value }) => value === this.value); },
  });
  const getElementById = id => {
    assert(page.includes(`id="${id}"`), `Missing element: ${id}`);
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const location = { hash, protocol: "https:" };
  const window = element();
  runInNewContext(source, {
    URL,
    crypto,
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
    location,
    window,
    document: {
      getElementById,
      createElement(tag) {
        const created = element();
        if (tag === "input") inputs.push(created);
        return created;
      },
      querySelector: () => inputs.find(({ checked }) => checked),
      querySelectorAll: selector => selector === "[data-copy]" ? [] : inputs,
    },
  });
  return {
    get: getElementById,
    checked: inputs.filter(({ checked }) => checked).map(({ value }) => value),
    pickGuide(guide) {
      for (const input of inputs) input.checked = input.value === guide;
      inputs.find(({ checked }) => checked).onchange({ type: "change" });
    },
    pickClient(client) {
      const agent = getElementById("agent");
      agent.value = client;
      agent.onchange({ type: "change" });
    },
    pickLink(next) {
      location.hash = next;
      window.onhashchange();
    },
    pickZip(file) {
      const input = getElementById("zip-pick");
      Object.assign(input, { value: "chosen", files: [file] });
      return input.onchange();
    },
  };
}

function assertPage(hash, [guide, , repository, commit], client) {
  const { get, checked } = openPage(hash);
  const expected = choose(guide, client);
  assert.deepEqual(checked, [guide]);
  assert.equal(get("agent").value, client);
  assert.equal(get("name").textContent, guide);
  assert.equal(get("repository").textContent, repository);
  assert.equal(get("commit").textContent, commit);
  assert.equal(get("source").href, expected.source);
  assert.equal(get("shared").hidden, !expected.file.startsWith(".agents/"));
  for (const id of ["preview", "install", "list", "file"]) assert.equal(get(id).textContent, expected[id]);
  assert.equal(get("setup").hidden, false);
  assert.equal(get("alternatives").hidden, true);
}

test("exports the pin and immutable labels in order", () => {
  assert.equal(revision, pin);
  assert.deepEqual(guides, guideRows.map(([id, label]) => ({ id, label })));
  assert.deepEqual(clients, clientRows.map(([id, label]) => ({ id, label })));
  for (const value of [guides, clients, ...guides, ...clients]) assert(Object.isFrozen(value));
});

for (const row of guideRows) {
  const [guide, , repository, commit] = row;
  for (const [client, , folder] of clientRows) {
    test(`${guide} for ${client}`, () => {
      const result = choose(guide, client);
      assert.deepEqual(result, {
        preview: `gh skill preview ${repository} skills/${guide}@${commit}`,
        install: `gh skill install ${repository} skills/${guide} --pin ${commit} --scope project --agent ${client}`,
        list: `gh skill list --scope project --agent ${client}`,
        file: `${folder}/skills/${guide}/SKILL.md`,
        source: `https://github.com/${repository}/blob/${commit}/skills/${guide}/SKILL.md`,
      });
      for (const value of Object.values(result)) assert.doesNotMatch(value, /[\r\n$`;&|<>]/);
      assertPage(`#${guide}/${client}`, row, client);
    });
  }
}

test("rejects invalid IDs", () => {
  const [guide, client] = ["first-node-csv-worker", "codex"];
  const invalid = [undefined, null, 0, true, {}, Symbol("id"), "", "__proto__", "constructor", "toString"];
  const next = "first-nextjs-export";
  const badGuides = [...invalid, client, [guide], new String(guide), `${guide} `, "approved-job-receipt",
    `${next}@main`, `${next}@${nextPin}`, `../${next}`, "First-nextjs-export", `${next}<b>`];
  for (const [validClient] of clientRows) {
    for (const id of badGuides) assert.throws(() => choose(id, validClient), TypeError);
  }
  for (const [validGuide] of guideRows) {
    for (const id of [...invalid, guide, [client], new String(client), "Codex", "codex\n", "grok"]) {
      assert.throws(() => choose(validGuide, id), TypeError);
    }
  }
});

test("falls back to Node.js for unknown guides in the URL", () => {
  for (const hash of ["", "#", "#main", "#__proto__/codex", "#first-nextjs-export@main/cursor",
    "#First-nextjs-export/cursor", "#<img src=x onerror=alert(1)>/cursor"]) {
    assertPage(hash, guideRows[0], "codex");
    assert.equal(openPage(hash).get("zip-check").textContent,
      openPage("#first-node-csv-worker/codex").get("zip-check").textContent);
  }
});

test("keeps a known guide and its pin when the rest of the URL is bad", () => {
  for (const row of guideRows) {
    for (const suffix of ["", "/", "/grok", "/<b>"]) assertPage(`#${row[0]}${suffix}`, row, "codex");
    assertPage(`#${row[0]}/cursor/main`, row, "cursor");
  }
});

test("links the Next.js next step at the pinned commit", () => {
  assert.equal(openPage("#first-nextjs-export").get("example").href,
    `https://github.com/${nextRepo}/blob/${nextPin}/README.md#offline-csv-check`);
});

test("shows the optional GitHub CLI demo only for FastAPI", () => {
  const [, summary] = page.match(/<section class="summary"[^>]*>([\s\S]*?)<\/section>/);
  const [, passage] = summary.match(/<p id="fastapi-demo" class="path" hidden>([\s\S]*?)<\/p>/);
  assert.deepEqual([...passage.matchAll(/href="([^"]*)"/g)].map(match => match[1]), [
    "https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3760a1cc0f25b96f3b459fc880df4a7f11cd785f/README.md#install",
  ]);
  assert(passage.includes("<code>gh fastapi-worker demo</code>"));
  assert(passage.includes("50 and 75 cents to a payment of 125 cents. Expect <code>minimumInvoices</code> of 2"));
  assert.match(passage, /fresh temporary SQLite file and no HTTP/);
  assert.doesNotMatch(passage, /<button|<input|data-copy/);

  const fastapi = "first-fastapi-worker";
  const assertDemo = ({ get }, guide) => {
    assert.equal(get("name").textContent, guide);
    assert.equal(get("fastapi-demo").hidden, guide !== fastapi, guide);
    if (guide === fastapi) {
      assert.equal(get("example").href, "https://primitivesystemsdev.github.io/examples/fastapi/");
    }
  };
  assertDemo(openPage(""), guideRows[0][0]);
  for (const [guide] of guideRows) assertDemo(openPage(`#${guide}/codex`), guide);

  const opened = openPage(`#${fastapi}/codex`);
  for (const [other] of guideRows.filter(([guide]) => guide !== fastapi)) {
    for (const change of [
      guide => opened.pickGuide(guide),
      guide => opened.pickLink(`#${guide}/codex`),
    ]) {
      change(other);
      assertDemo(opened, other);
      change(fastapi);
      assertDemo(opened, fastapi);
    }
  }
});

test("gives Pydantic AI the same commands and paths as Django for every agent", () => {
  const [added, django] = ["first-pydantic-ai-worker", "first-django-worker"];
  for (const [client] of clientRows) {
    const renamed = Object.fromEntries(Object.entries(choose(added, client))
      .map(([key, value]) => [key, value.replaceAll(added, django)]));
    assert.deepEqual(renamed, choose(django, client));
  }
});

test("shows the Pydantic AI question and plain source link, then restores Django", () => {
  const { get, pickGuide } = openPage("#first-django-worker/cursor");
  const ids = ["name", "summary", "prompt", "example", "zip-sha", "zip-file", "install"];
  const read = () => ids.map(id => get(id).textContent);
  const before = read();
  pickGuide("first-pydantic-ai-worker");
  assert.match(get("summary").textContent, /fresh chat.*deferred call after approval/);
  assert.match(get("prompt").textContent, /^“[^“”]*Pydantic AI[^“”]*\?[^“”]*”$/);
  assert.equal(get("ask").textContent, "Cursor");
  assert.equal(get("example").href,
    `https://github.com/${examplesRepo}/blob/${pin}/skills/first-pydantic-ai-worker/SKILL.md`);
  for (const [index, value] of read().entries()) assert.notEqual(value, before[index], ids[index]);
  pickGuide("first-django-worker");
  assert.deepEqual(read(), before);
});

test("names every stack in the description and Pydantic AI in the source footer", () => {
  const [, description] = page.match(/<meta name="description" content="([^"]*)">/);
  for (const [, label] of guideRows) assert(description.includes(label), label);
  const [, footer] = page.match(/<footer>([\s\S]*?)<\/footer>/);
  assert(footer.includes(`Pydantic AI source at <code>${pin.slice(0, 8)}</code>`));
});

test("updates the ZIP, checksum and project path when switching guides and editors", () => {
  const base = "https://github.com/primitivesystemsdev/examples/releases/download/skills-v1.27.0/";
  const digests = {
    "first-nextjs-export": "3993733fb3e73dcc691197bb28ae6b8c6bcc4a41883d819b0d176d29f6d222ae",
    "first-node-csv-worker": "f0bced0542f291f0625712224c7aaa01bb03dffa0029b85302343002b852b9e7",
    "first-fastapi-worker": "ed75cac66829872b7878ae91e62d5cddfd227402cbaa2d8dbf3b0c82c94d2ce2",
    "first-django-worker": "adbb6ed9093a3cec5f9608a2e8c6319ad8872909e1262af36ac6392f0b74c603",
    "first-pydantic-ai-worker": "74617b8b61446c8b62a2ffd8af1f7131ada36c39670df08f3ab04fb86c54ce9c",
  };
  const { get, pickGuide, pickClient } = openPage("#first-nextjs-export/claude-code");
  const assertZip = (guide, folder) => {
    const digest = digests[guide];
    const next = guide === "first-nextjs-export";
    const file = next ? "first-nextjs-export-0b067c9b.zip" : guide + "-1.27.0.zip";
    const prefix = next ? `https://github.com/${nextRepo}/releases/download/first-nextjs-export-0b067c9b/` : base;
    assert.equal(get("zip").hidden, false);
    assert.equal(get("zip-url").href, prefix + file);
    assert.equal(get("zip-url").textContent, file);
    assert.equal(get("zip-sha").textContent, digest);
    assert.equal(get("zip-file").textContent, `${folder}/skills/${guide}/SKILL.md`);
    assert.equal(get("zip-check").textContent, String.raw`printf '%s  %s\n' ${digest} ${file} | shasum -a 256 -c -`);
  };
  assertZip("first-nextjs-export", ".claude");
  for (const [guide] of guideRows) {
    pickGuide(guide);
    for (const [client, , folder] of clientRows) {
      pickClient(client);
      assertZip(guide, folder);
    }
  }
});

test("hides mismatched releases independently when a source changes", () => {
  for (const [old, stale, current] of [
    [pin, "first-node-csv-worker", "first-nextjs-export"],
    [pin, "first-pydantic-ai-worker", "first-nextjs-export"],
    [nextPin, "first-nextjs-export", "first-fastapi-worker"],
  ]) {
    const source = script.replace(old, "0".repeat(40));
    const { get, pickGuide } = openPage("#" + current, { source });
    assert.equal(get("zip").hidden, false);
    pickGuide(stale);
    assert.equal(get("zip").hidden, true);
    assert.equal(get("zip-url").href, undefined);
    for (const id of ["zip-url", "zip-sha", "zip-file", "zip-check", "zip-status"]) assert.equal(get(id).textContent, "");
    pickGuide(current);
    assert.equal(get("zip").hidden, false);
  }
});

// Swap the Node.js digest for a small fixture's so matches use real SHA-256.
const zipBytes = new TextEncoder().encode("guide zip");
const otherBytes = zipBytes.map((byte, index) => index ? byte : byte ^ 1);
const source = script.replace("f0bced0542f291f0625712224c7aaa01bb03dffa0029b85302343002b852b9e7", createHash("sha256").update(zipBytes).digest("hex"));
const zipHash = "#first-node-csv-worker/codex";
const matched = /^The SHA-256 matches\./;
const mismatched = /^The SHA-256 doesn’t match\./;
function heldFile(bytes) {
  const { promise, resolve } = Promise.withResolvers();
  return { size: bytes.length, arrayBuffer: () => promise, finish: () => resolve(bytes) };
}

test("checks ZIP bytes against the active guide, not the name or type", async () => {
  const { get, pickGuide, pickZip } = openPage(zipHash, { source });
  const status = get("zip-status");
  const command = get("zip-check").textContent;
  const good = new File([zipBytes], "renamed.txt", { type: "text/plain" });
  await pickZip(good);
  assert.match(status.textContent, matched);
  assert.equal(get("zip-check").textContent, command);
  assert.doesNotMatch(status.textContent, /renamed/);
  await pickZip(new File([otherBytes], "first-node-csv-worker-1.27.0.zip", { type: "application/zip" }));
  assert.match(status.textContent, mismatched);
  assert.doesNotMatch(status.textContent, /first-node/);
  pickGuide("first-fastapi-worker");
  await pickZip(good);
  assert.match(status.textContent, mismatched);
});

test("checks a Pydantic AI ZIP against its own digest", async () => {
  const hash = "#first-pydantic-ai-worker/claude-code";
  const listed = openPage(hash).get("zip-sha").textContent;
  assert.match(listed, /^[a-f0-9]{64}$/);
  const source = script.replace(listed, createHash("sha256").update(zipBytes).digest("hex"));
  const { get, pickGuide, pickZip } = openPage(hash, { source });
  const status = get("zip-status");
  await pickZip(new File([zipBytes], "guide.zip"));
  assert.match(status.textContent, matched);
  await pickZip(new File([otherBytes], "guide.zip"));
  assert.match(status.textContent, mismatched);
  pickGuide("first-django-worker");
  assert.equal(status.textContent, "");
  await pickZip(new File([zipBytes], "guide.zip"));
  assert.match(status.textContent, mismatched);
});

test("bounds ZIP reads and explains a failed check", async () => {
  let reads = 0;
  const file = size => ({ size, async arrayBuffer() { reads++; throw new Error("/private/guide.zip"); } });
  const { get, pickZip } = openPage(zipHash);
  await pickZip(file(64 * 1024));
  assert.match(get("zip-status").textContent, /too large/);
  const old = openPage(zipHash, { crypto: {} });
  await old.pickZip(file(1));
  assert.match(old.get("zip-status").textContent, /terminal check below/);
  assert.match(old.get("zip-check").textContent, /^printf .+ \| shasum -a 256 -c -$/);
  assert.equal(old.get("zip-check").textContent, get("zip-check").textContent);
  assert.equal(reads, 0);
  await pickZip(file(64 * 1024 - 1));
  assert.equal(reads, 1);
  assert.match(get("zip-status").textContent, /^This file couldn’t be checked\./);
  assert.doesNotMatch(get("zip-status").textContent, /private/);
});

test("clears finished and pending ZIP checks on every switch", async () => {
  for (const change of [
    page => page.pickGuide("first-django-worker"),
    page => page.pickGuide("first-nextjs-export"),
    page => page.pickGuide("first-pydantic-ai-worker"),
    page => page.pickClient("cursor"),
    page => page.pickLink("#first-node-csv-worker/cursor"),
    page => page.get("zip-pick").onclick(),
  ]) {
    for (const finished of [true, false]) {
      const opened = openPage(zipHash, { source });
      const status = opened.get("zip-status");
      const file = heldFile(zipBytes);
      const check = opened.pickZip(file);
      if (finished) {
        file.finish();
        await check;
        assert.match(status.textContent, matched);
      }
      change(opened);
      assert.equal(opened.get("zip-pick").value, "");
      assert.equal(status.textContent, "");
      file.finish();
      await check;
      assert.equal(status.textContent, "");
    }
  }
});

test("keeps the latest ZIP result when reads overlap", async () => {
  const { get, pickZip } = openPage(zipHash, { source });
  const status = get("zip-status");
  const [first, second] = [heldFile(zipBytes), heldFile(otherBytes)];
  const checks = [pickZip(first), pickZip(second)];
  second.finish();
  await checks[1];
  assert.match(status.textContent, mismatched);
  first.finish();
  await checks[0];
  assert.match(status.textContent, mismatched);
  const third = heldFile(zipBytes);
  const check = pickZip(third);
  assert.equal(status.textContent, "");
  third.finish();
  await check;
  assert.match(status.textContent, matched);
});

test("keeps the ZIP disclosure closed with a terminal check and no docs link", () => {
  const [, attributes, body] = page.match(/<details id="zip"([^>]*)>([\s\S]*?)<\/details>/);
  assert.equal(attributes.trim(), 'class="packaged path" hidden');
  assert.match(body, /^\s*<summary>[^<]+<\/summary>/);
  assert.match(body, /<label for="zip-pick">[^<]+<\/label><input id="zip-pick" type="file" accept="\.zip">/);
  assert(body.includes('<p id="zip-status" role="status"></p>'));
  assert.doesNotMatch(body, /<button|<script|data-copy|\son\w+=/);
  assert.doesNotMatch(body, /href=/);
  // A direct child of the disclosure gets the block and select-all styles.
  assert.match(body, /<\/p>\s*<code id="zip-check"><\/code>\s*<p>Stop unless [^\n]*<code>OK<\/code>/);
});

test("builds the same page twice with no tokens left", () => {
  assert.equal(build(), page);
  assert.doesNotMatch(page, /RELEASE_REV|SHORT_REV|SCRIPT_HASH|STYLE_HASH|\/\* (?:STYLES|SCRIPT) \*\//);
});

test("shows every source and full commit without scripts", () => {
  assert(page.includes('<div id="setup" hidden>'));
  const fallback = page.match(/<section id="alternatives">([\s\S]*?)<\/section>/)[1];
  const items = fallback.split("<li>").slice(1);
  assert.equal(items.length, guideRows.length);
  for (const [index, [guide, , repository, commit]] of guideRows.entries()) {
    assert(items[index].includes(`href="https://github.com/${repository}/blob/${commit}/skills/${guide}/SKILL.md"`));
    assert(items[index].includes(`From <code>${repository}</code> at commit <code>${commit}</code>`));
  }
});

test("offers the packaged guide in a closed disclosure without scripts", () => {
  const blocks = [...page.matchAll(/<details\b(?! id="zip")([^>]*)>([\s\S]*?)<\/details>/g)];
  assert.equal(blocks.length, 1);
  const [{ index, 1: attributes, 2: body }] = blocks;
  assert.equal(attributes.trim(), 'class="packaged"');
  // It follows the no-script section, outside the hidden setup.
  assert(index > page.indexOf('<section id="alternatives">'));
  assert.match(body, /^\s*<summary><h2>[^<]+<\/h2><\/summary>/);
  assert.doesNotMatch(body, /<button|<script|data-copy|\son\w+=/);

  const skill = "@primitivesystemsdev/first-worker#primitive-local-forecast";
  const intent = "npx --workspaces=false --ignore-scripts --yes @tanstack/intent@0.5.7";
  const commands = [...body.matchAll(/<div class="terminal"><code>([^<]*)<\/code><\/div>/g)].map(match => match[1]);
  assert.deepEqual(commands, [
    JSON.stringify({ intent: { skills: [skill] } }),
    `${intent} list --json`,
    `${intent} load '${skill}'`,
  ]);
  assert(body.includes("<code>@primitivesystemsdev/first-worker@0.23.0</code>"));
  assert.deepEqual([...body.matchAll(/href="([^"]*)"/g)].map(match => match[1]), [
    "https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent",
  ]);
});
