import { strict as assert } from "node:assert";
import { test } from "node:test";
import { choose, clients, guides, revision } from "./commands.mjs";

const pin = "0519b5bfbf3d85bc0c60209a27fa8f81e899cce5";
const guideRows = [
  ["first-node-csv-worker", "Node.js"],
  ["first-fastapi-worker", "FastAPI"],
  ["first-django-worker", "Django"],
];
const clientRows = [
  ["codex", "Codex", ".agents"],
  ["claude-code", "Claude Code", ".claude"],
  ["github-copilot", "GitHub Copilot", ".agents"],
  ["cursor", "Cursor", ".agents"],
  ["opencode", "OpenCode", ".agents"],
  ["amp", "Amp", ".agents"],
  ["kiro-cli", "Kiro CLI", ".kiro"],
];

test("exports the pin and immutable labels in order", () => {
  assert.equal(revision, pin);
  assert.deepEqual(guides, guideRows.map(([id, label]) => ({ id, label })));
  assert.deepEqual(clients, clientRows.map(([id, label]) => ({ id, label })));
  for (const value of [guides, clients, ...guides, ...clients]) assert(Object.isFrozen(value));
});

for (const [guide] of guideRows) {
  for (const [client, , folder] of clientRows) {
    test(`${guide} for ${client}`, () => {
      const result = choose(guide, client);
      assert.deepEqual(result, {
        preview: `gh skill preview primitivesystemsdev/examples skills/${guide}@${pin}`,
        install: `gh skill install primitivesystemsdev/examples skills/${guide} --pin ${pin} --scope project --agent ${client}`,
        list: `gh skill list --scope project --agent ${client}`,
        file: `${folder}/skills/${guide}/SKILL.md`,
        source: `https://github.com/primitivesystemsdev/examples/blob/${pin}/skills/${guide}/SKILL.md`,
      });
      for (const value of Object.values(result)) assert.doesNotMatch(value, /[\r\n$`;&|<>]/);
    });
  }
}

test("rejects invalid IDs", () => {
  const [guide, client] = ["first-node-csv-worker", "codex"];
  const invalid = [undefined, null, 0, true, {}, Symbol("id"), "", "__proto__", "constructor", "toString"];
  for (const id of [...invalid, client, [guide], new String(guide), `${guide} `, "approved-job-receipt"]) {
    assert.throws(() => choose(id, client), TypeError);
  }
  for (const id of [...invalid, guide, [client], new String(client), "Codex", "codex\n", "grok"]) {
    assert.throws(() => choose(guide, id), TypeError);
  }
});
