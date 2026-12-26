import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { choose, clients, guides, revision } from "./commands.mjs";

const pin = "ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba";
const nextPin = "0b067c9b052f55c4236d2bec45bda9f758e9cc48";
const examplesRepo = "primitivesystemsdev/examples";
const nextRepo = "primitivesystemsdev/nextjs-background-jobs";
const approval = "approved-job-receipt";
const guideRows = [
  ["first-node-csv-worker", "Node.js", examplesRepo, pin],
  ["first-fastapi-worker", "FastAPI", examplesRepo, pin],
  ["first-django-worker", "Django", examplesRepo, pin],
  ["first-nextjs-export", "Next.js", nextRepo, nextPin],
  ["first-pydantic-ai-worker", "Pydantic AI", examplesRepo, pin],
  [approval, "AI SDK", examplesRepo, pin],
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
function openPage(hash, { source = script, crypto = globalThis.crypto, writeText = async () => {} } = {}) {
  const elements = new Map();
  const inputs = [];
  const options = [];
  const selections = [];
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
  const window = {
    ...element(),
    getSelection: () => ({ selectAllChildren: node => selections.push(node) }),
  };
  const copyButtons = [...page.matchAll(/<button\b[^>]*\bdata-copy="([^"]+)"/g)]
    .map(([, copy]) => ({ ...element(), dataset: { copy } }));
  runInNewContext(source, {
    URL,
    crypto,
    navigator: { clipboard: { writeText } },
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
    location,
    history: { replaceState(state, title, fragment) { location.hash = fragment; } },
    window,
    document: {
      getElementById,
      createElement(tag) {
        const created = element();
        if (tag === "input") inputs.push(created);
        return created;
      },
      querySelector: () => inputs.find(({ checked }) => checked),
      querySelectorAll: selector => selector === "[data-copy]" ? copyButtons : inputs,
    },
  });
  return {
    get: getElementById,
    location,
    selections,
    copyButton: id => copyButtons.find(({ dataset }) => dataset.copy === id),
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
  assert.equal(get("browser-demo").hidden, !["first-node-csv-worker", "first-nextjs-export"].includes(guide));
  assert.equal(get("shared").hidden, !expected.file.startsWith(".agents/"));
  const [, , folder] = clientRows.find(([id]) => id === client);
  for (const id of ["approval-files", "zip-checks-note"]) assert.equal(get(id).hidden, guide !== approval);
  assert.equal(get("zip-checks").textContent,
    guide === approval ? `${folder}/skills/${approval}/references/acceptance.md` : "");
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
  const badGuides = [...invalid, client, [guide], new String(guide), `${guide} `, "approved-job-receipt@main",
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

const extensionReadme = "https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md";
const pdfTest = "https://github.com/primitivesystemsdev/fastapi-background-worker/tree/b1a64107a73fc765e40ccc5d96467e3bb11a7561/pdf_export";

test("shows both FastAPI outcomes and the optional commands only for FastAPI", () => {
  const [, summary] = page.match(/<section class="summary"[^>]*>([\s\S]*?)<\/section>/);
  const [, passage] = summary.match(/<div id="fastapi-demo" class="path" hidden>([\s\S]*?)<\/div>/);
  const paragraphs = [...passage.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(match => match[1]);
  assert.equal(paragraphs.length, 4);
  const [callback, saved, demo, compare] = paragraphs;
  const links = text => [...text.matchAll(/href="([^"]*)"/g)].map(match => match[1]);
  assert.deepEqual(paragraphs.map(links), [
    [`${extensionReadme}#what-happens-if-the-process-stops-after-fastapi-sends-202`],
    [pdfTest],
    [`${extensionReadme}#install`, `${extensionReadme}#try-it-without-github-cli`],
    [`${extensionReadme}#try-it-in-two-terminals`, `${extensionReadme}#recover-one-report-after-a-lost-202`, `${extensionReadme}#read-the-sample-receipt`],
  ]);
  assert.match(callback, /short callback.*afford to lose it.*app process.*after 202 can interrupt it/);
  assert.match(saved, /Save the payment before 202.*worker builds it.*March payment of 125 cents.*two invoices/);
  assert.match(demo, /macOS or Linux.*<code>gh fastapi-worker demo<\/code> needs no FastAPI/);
  assert(demo.includes("50 and 75 cents to a payment of 125 cents. Expect <code>minimumInvoices</code> of 2"));
  assert.match(demo, /fresh temporary SQLite file and no HTTP/);
  assert.match(compare, /<code>gh fastapi-worker compare<\/code> needs extension v1\.1\.0 through v1\.5\.0 and Python with FastAPI and Pydantic 2/);
  assert.match(compare, /no ports and needs no existing queue/);
  assert.match(compare, /With v1\.2\.0 through v1\.5\.0.*start the worker before the first request/);
  assert.match(compare, /In v1\.4\.0 or v1\.5\.0, .*gh fastapi-worker recover.*fresh trial.*Two customers.*Lose one reply.*In v1\.5\.0, .*read one receipt.*without starting a worker/);
  assert.doesNotMatch(passage, /<button|<input|data-copy/);

  const fastapi = "first-fastapi-worker";
  const assertDemo = ({ get }, guide) => {
    assert.equal(get("name").textContent, guide);
    assert.equal(get("fastapi-demo").hidden, guide !== fastapi, guide);
    assert.equal(get("fastapi-question").hidden, ![fastapi, "first-node-csv-worker"].includes(guide), guide);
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

test("keeps the FastAPI question controls hidden and named in the markup", () => {
  const [, section] = page.match(/<section class="question">([\s\S]*?)<\/section>/);
  const [, controls] = section.match(/<p id="fastapi-question" class="path" hidden>([\s\S]*?)<\/p>/);
  const buttons = controls.match(/<button\b[^>]*>[^<]+<\/button>/g);
  assert.equal(buttons.length, 2);
  for (const button of buttons) assert(button.includes('type="button"'));
  assert(buttons[0].includes('data-copy="prompt" aria-label="Copy question"'));
  assert(buttons[1].includes('id="other-question" aria-controls="prompt"'));
  assert.equal(section.match(/<button/g).length, 2);
});

test("switches FastAPI questions, keeps the choice across agents and resets after another stack", () => {
  const opened = openPage("#first-fastapi-worker/codex");
  const { get, pickClient, pickGuide, pickLink } = opened;
  const ids = ["prompt", "example", "other-question"];
  const read = () => [...ids.map(id => get(id).textContent), get("example").href];
  const commands = () => ["preview", "install", "list", "file", "zip-sha"].map(id => get(id).textContent);
  const callback = read();
  const setup = commands();
  assert.match(callback[0], /^“[^“”]*202[^“”]*BackgroundTasks[^“”]*\?[^“”]*”$/);
  assert.equal(callback[2], "Ask about an invoice PDF");

  get("other-question").onclick();
  const pdf = read();
  assert.match(pdf[0], /^“[^“”]*save the payment before returning 202[^“”]*worker make the PDF[^“”]*\?[^“”]*”$/);
  assert.match(pdf[0], /fewest invoices.*no match/);
  assert.equal(pdf[2], "Ask about a short callback");
  assert.equal(pdf[3], pdfTest);
  assert.equal(get("status").textContent, "Showing the invoice PDF question.");
  assert.deepEqual(commands(), setup);

  pickClient("cursor");
  assert.deepEqual(read(), pdf);
  assert.equal(get("ask").textContent, "Cursor");
  assert.equal(get("status").textContent, "");

  get("other-question").onclick();
  assert.deepEqual(read(), callback);
  assert.equal(get("status").textContent, "Showing the callback question.");

  for (const [other] of guideRows.filter(([guide]) => guide !== "first-fastapi-worker")) {
    const fresh = openPage(`#${other}/cursor`);
    for (const change of [pickGuide, guide => pickLink(`#${guide}/cursor`)]) {
      get("other-question").onclick();
      assert.deepEqual(read(), pdf);
      change(other);
      assert.equal(get("prompt").textContent, fresh.get("prompt").textContent);
      assert.equal(get("example").href, fresh.get("example").href);
      change("first-fastapi-worker");
      assert.deepEqual(read(), callback);
    }
  }
});

const recipe = "https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/next.md";

test("offers a serverless question on the Node.js guide without changing its setup or URL", async () => {
  const node = "first-node-csv-worker";
  const copied = [];
  const { get, copyButton, location, pickClient, pickGuide, pickLink } = openPage("", {
    writeText: async text => { copied.push(text); },
  });
  const read = () => [...["prompt", "example", "other-question"].map(id => get(id).textContent), get("example").href];
  const setup = () => ["name", "summary", "preview", "install", "list", "file", "zip-sha"].map(id => get(id).textContent);
  const invoice = read();
  const before = setup();
  assert.match(invoice[0], /closed VS Code after saving an invoice/);
  assert.equal(invoice[2], "Ask about a serverless app");
  assert(get("summary").textContent.includes(`“${invoice[2]}”`));
  assert.equal(invoice[3], `https://github.com/${examplesRepo}/blob/${pin}/examples/own-function/editor/README.md#use-github-cli`);

  get("other-question").onclick();
  const serverless = read();
  assert.match(serverless[0], /^“I need a result after closing this tab\.[^“”]*serverless Node\.js app[^“”]*\?[^“”]*”$/);
  assert.match(serverless[0], /must not start a second job.*plan before changing anything/);
  assert.equal(serverless[1], "Try the App Router recipe in an SDK checkout");
  assert.equal(serverless[2], "Ask about a VS Code invoice");
  assert.equal(serverless[3], recipe);
  assert.equal(get("status").textContent, "Showing the serverless question.");
  assert.deepEqual(setup(), before);
  assert.equal(location.hash, "");

  await copyButton("prompt").onclick();
  assert.equal(`“${copied.at(-1)}”`, serverless[0]);

  pickClient("cursor");
  assert.deepEqual(read(), serverless);
  assert.equal(location.hash, `#${node}/cursor`);
  get("other-question").onclick();
  assert.deepEqual(read(), invoice);
  assert.equal(get("status").textContent, "Showing the VS Code question.");

  for (const [other] of guideRows.filter(([guide]) => guide !== node)) {
    const fresh = openPage(`#${other}/cursor`);
    for (const change of [pickGuide, guide => pickLink(`#${guide}/cursor`)]) {
      get("other-question").onclick();
      assert.deepEqual(read(), serverless);
      change(other);
      assert.equal(get("prompt").textContent, fresh.get("prompt").textContent);
      assert.equal(get("example").href, fresh.get("example").href);
      change(node);
      assert.deepEqual(read(), invoice);
    }
  }
});

test("links the serverless recipe without scripts and in the README", () => {
  const [, fallback] = page.match(/<section id="alternatives">([\s\S]*?)<\/section>/);
  const items = fallback.split("<li>").slice(1);
  assert.deepEqual(items.map(item => item.includes(`href="${recipe}"`)), guideRows.map((row, index) => index === 0));

  const readme = readFileSync(new URL("README.md", import.meta.url), "utf8");
  const guide = "skills/first-node-csv-worker/SKILL.md";
  assert(readme.includes(`(${recipe})`));
  assert(items[0].includes('href="https://github.com/primitivesystemsdev/nextjs-web-worker"'));
  const [, demo] = page.match(/<p id="browser-demo" class="path" hidden>([\s\S]*?)<\/p>/);
  for (const link of [
    "https://primitive-stockroom.vercel.app/",
    "https://github.com/primitivesystemsdev/nextjs-web-worker/blob/d20eaa2fff662dc99d7b9a5b12764626544741b4/WORKER.md",
  ]) {
    assert(demo.includes(`href="${link}"`));
    assert(readme.includes(`(${link})`));
  }
  assert(readme.includes(`(https://github.com/${examplesRepo}/blob/${pin}/${guide}#approve-a-forecast-and-check-it-later)`));
  assert.match(readFileSync(new URL(`../../${guide}`, import.meta.url), "utf8"), /^## Approve a forecast and check it later$/m);
});

test("copies each FastAPI question without its display quotes", async () => {
  const copied = [];
  const { get, copyButton } = openPage("#first-fastapi-worker/codex", {
    writeText: async text => { copied.push(text); },
  });
  const button = copyButton("prompt");
  for (let turn = 0; turn < 2; turn++) {
    await button.onclick();
    assert.equal(`“${copied.at(-1)}”`, get("prompt").textContent);
    assert.equal(button.textContent, "Copied");
    assert.equal(get("status").textContent, "Copied the question.");
    get("other-question").onclick();
    assert.equal(button.textContent, "Copy question");
  }
  assert.notEqual(copied[0], copied[1]);

  for (const id of ["preview", "install", "list"]) {
    await copyButton(id).onclick();
    assert.equal(copied.at(-1), get(id).textContent);
    assert.equal(copyButton(id).textContent, "Copied");
    assert.equal(button.textContent, "Copy question");
    assert.equal(get("status").textContent, `Copied the ${id} command.`);
  }
});

test("selects the text when the clipboard is unavailable", async () => {
  const { get, copyButton, selections } = openPage("#first-fastapi-worker/codex", {
    writeText: async () => { throw new Error("denied"); },
  });
  for (const [id, label] of [["prompt", "question"], ["install", "install command"]]) {
    await copyButton(id).onclick();
    assert.equal(copyButton(id).textContent, "Copy manually");
    assert.equal(selections.at(-1), get(id));
    assert.equal(get("status").textContent, `Clipboard access is unavailable. Copy the ${label} manually.`);
  }
});

test("ignores a pending question copy after the question changes", async () => {
  for (const settle of ["resolve", "reject"]) {
    const pending = Promise.withResolvers();
    const { get, copyButton, selections } = openPage("#first-fastapi-worker/codex", {
      writeText: () => pending.promise,
    });
    const copy = copyButton("prompt").onclick();
    get("other-question").onclick();
    pending[settle]();
    await copy;
    assert.equal(copyButton("prompt").textContent, "Copy question");
    assert.equal(get("status").textContent, "Showing the invoice PDF question.");
    assert.equal(selections.length, 0);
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

test("names every stack in the description and distinguishes both AI guides in the footer", () => {
  const [, description] = page.match(/<meta name="description" content="([^"]*)">/);
  for (const [, label] of guideRows) assert(description.includes(label), label);
  const [, footer] = page.match(/<footer>([\s\S]*?)<\/footer>/);
  assert(footer.includes(`Pydantic AI and AI SDK source at <code>${pin.slice(0, 8)}</code>`));
});

test("keeps the acceptance checks with the approved job through editor and guide changes", () => {
  const { get, pickClient, pickGuide, location } = openPage("#" + approval + "/codex");
  const checks = "skills/" + approval + "/references/acceptance.md";
  const url = "https://github.com/" + examplesRepo + "/blob/" + pin + "/" + checks;
  assert.equal(get("example").href, url + "#optional-example-check");
  assert.ok(page.includes('href="' + url + '"'));
  assert.match(readFileSync(new URL("../../" + checks, import.meta.url), "utf8"), /^## Optional example check$/m);
  assert.match(get("prompt").textContent, /saved approval.*do not send a second/);
  pickClient("claude-code");
  assert.equal(location.hash, "#" + approval + "/claude-code");
  assert.equal(get("zip-checks").textContent, ".claude/" + checks);
  pickGuide("first-fastapi-worker");
  assert.equal(get("approval-files").hidden, true);
  assert.equal(get("zip-checks-note").hidden, true);
  assert.equal(get("zip-checks").textContent, "");
  assert.ok(!get("example").href.includes(approval));
  assert.ok(!get("prompt").textContent.includes("paid calculation"));
});

test("updates the ZIP, checksum and project path when switching guides and editors", () => {
  const base = "https://github.com/primitivesystemsdev/examples/releases/download/skills-v1.34.0/";
  const digests = {
    [approval]: "35d39a0e574239c05e914faa0e166b5779685cde42bfc29cd31807a397e54f1f",
    "first-nextjs-export": "3993733fb3e73dcc691197bb28ae6b8c6bcc4a41883d819b0d176d29f6d222ae",
    "first-node-csv-worker": "3129a9fe3a18938d5f31992994d115da3ee102718e7c16685a18d9c6ad9a86d0",
    "first-fastapi-worker": "8176a2d536bb08f9aadd925b899d0783a052f9b4b5ef6ab607c867787274dbf1",
    "first-django-worker": "adbb6ed9093a3cec5f9608a2e8c6319ad8872909e1262af36ac6392f0b74c603",
    "first-pydantic-ai-worker": "74617b8b61446c8b62a2ffd8af1f7131ada36c39670df08f3ab04fb86c54ce9c",
  };
  const { get, pickGuide, pickClient } = openPage("#first-nextjs-export/claude-code");
  const assertZip = (guide, folder) => {
    const digest = digests[guide];
    const next = guide === "first-nextjs-export";
    const file = next ? "first-nextjs-export-0b067c9b.zip" : guide + "-1.34.0.zip";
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
const source = script.replace("3129a9fe3a18938d5f31992994d115da3ee102718e7c16685a18d9c6ad9a86d0", createHash("sha256").update(zipBytes).digest("hex"));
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
  await pickZip(new File([otherBytes], "first-node-csv-worker-1.34.0.zip", { type: "application/zip" }));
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
  const blocks = [...page.matchAll(/<details\b(?! id="(?:zip|catalog)")([^>]*)>([\s\S]*?)<\/details>/g)];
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
  const manifest = JSON.parse(readFileSync(new URL("../../examples/first-worker-package/manifest.json", import.meta.url), "utf8"));
  const [name, slug] = skill.split("#");
  const file = `skills/${slug}/SKILL.md`;
  assert.equal(manifest.name, name);
  assert(manifest.files.includes(file));
  assert(body.includes(`<code>node_modules/${name}/${file}</code>`));
  assert.deepEqual([...body.matchAll(/href="([^"]*)"/g)].map(match => match[1]), [
    `https://tanstack.com/intent/registry/${encodeURIComponent(name)}/${slug}`,
    "https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent",
  ]);
});

test("the project URL installs one guide and clears stale commands on other choices", async () => {
  const [, attributes, body] = page.match(/<details id="catalog"([^>]*)>([\s\S]*?)<\/details>/);
  assert.equal(attributes.trim(), 'class="packaged path" hidden');
  assert.match(body, /Project.*find-skills.*<strong>No<\/strong>/);
  assert.doesNotMatch(body, /--yes|--global/);
  const copied = [];
  const ui = openPage("#first-node-csv-worker/codex", { writeText: async value => copied.push(value) });
  const base = "npx --workspaces=false --ignore-scripts skills@1.12.2 add https://primitivesystemsdev.github.io/examples/skills/";
  for (const [guide, , repo] of guideRows) {
    ui.pickGuide(guide);
    for (const [agent, , dir] of clientRows) {
      ui.pickClient(agent);
      const supported = repo === examplesRepo && (agent === "codex" || agent === "claude-code");
      assert.equal(ui.get("catalog").hidden, !supported);
      assert.equal(ui.get("browse").textContent, supported ? base + " --list" : "");
      assert.equal(ui.get("catalog-file").textContent, supported ? `${dir}/skills/${guide}/SKILL.md` : "");
      const install = `${base} --skill ${guide} --agent ${agent} --copy`;
      assert.equal(ui.get("add").textContent, supported ? install : "");
      if (supported) {
        await ui.copyButton("add").onclick();
        assert.equal(copied.at(-1), install);
      }
    }
  }
  assert.equal(copied.length, 10);
});
