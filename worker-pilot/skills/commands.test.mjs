import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { choose, clients, guides, revision } from "./commands.mjs";

const pin = "2051452c2abb4de0364ffe7305ead19b773d03f9";
const nextPin = "0b067c9b052f55c4236d2bec45bda9f758e9cc48";
const examplesRepo = "primitivesystemsdev/examples";
const nextRepo = "primitivesystemsdev/nextjs-background-jobs";
const guideRows = [
  ["first-node-csv-worker", "Node.js", examplesRepo, pin],
  ["first-fastapi-worker", "FastAPI", examplesRepo, pin],
  ["first-django-worker", "Django", examplesRepo, pin],
  ["first-nextjs-export", "Next.js", nextRepo, nextPin],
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
function openPage(hash) {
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
  runInNewContext(script, {
    URL,
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
    location: { hash, protocol: "https:" },
    window: { addEventListener() {} },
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

test("updates the ZIP on change and clears it for Next.js", () => {
  const base = "https://github.com/primitivesystemsdev/examples/releases/download/skills-v1.22.0/";
  const digests = {
    "first-node-csv-worker": "e02652696b9ef48cb5337cf962ed504fcb723df28eb4b96b5a83c8c563e13af5",
    "first-fastapi-worker": "7826ddb33e58b8b2199b1f2313882ff86381834afb93517b1acd9e72f5f2b5d8",
    "first-django-worker": "adbb6ed9093a3cec5f9608a2e8c6319ad8872909e1262af36ac6392f0b74c603",
  };
  const { get, pickGuide, pickClient } = openPage("#first-nextjs-export/claude-code");
  const assertZip = (guide, folder) => {
    const digest = digests[guide];
    const url = digest && `${base}${guide}-1.22.0.zip`;
    assert.equal(get("zip").hidden, !digest);
    assert.equal(get("zip-url").href, url);
    assert.equal(get("zip-url").textContent, digest ? guide + "-1.22.0.zip" : "");
    assert.equal(get("zip-sha").textContent, digest ?? "");
    assert.equal(get("zip-file").textContent, digest ? `${folder}/skills/${guide}/SKILL.md` : "");
  };
  const next = "first-nextjs-export";
  assertZip(next);
  for (const guide of Object.keys(digests)) {
    pickGuide(guide);
    assertZip(guide, ".claude");
    for (const [client, , folder] of clientRows) {
      pickClient(client);
      assertZip(guide, folder);
    }
    pickGuide(next);
    assertZip(next);
    pickClient("claude-code");
    assertZip(next);
  }
  pickGuide("first-node-csv-worker");
  assertZip("first-node-csv-worker", ".claude");
  pickGuide("first-django-worker");
  assertZip("first-django-worker", ".claude");
});

test("keeps the ZIP disclosure closed with one pinned docs link", () => {
  const [, attributes, body] = page.match(/<details id="zip"([^>]*)>([\s\S]*?)<\/details>/);
  assert.equal(attributes.trim(), 'class="packaged path" hidden');
  assert.match(body, /^\s*<summary>[^<]+<\/summary>/);
  assert.doesNotMatch(body, /<button|<script|data-copy|\son\w+=/);
  assert.deepEqual([...body.matchAll(/href="([^"]*)"/g)].map(match => match[1]), [
    "https://github.com/primitivesystemsdev/examples/blob/599c6093699520e5be9e6b59d931e83067317855/docs/offline-skills.md#verify-before-copying",
  ]);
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
