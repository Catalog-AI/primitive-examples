import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { summarize } from "./template/content/first-export.mjs";

const script = fileURLToPath(new URL("./template/content/first-export.mjs", import.meta.url));

test("the report counts only sales at or above the requested minimum", () => {
  assert.deepEqual(summarize({ minimumCents: 500 }), { rows: 95, totalCents: 70954 });
  assert.deepEqual(summarize({ minimumCents: 1000 }), { rows: 0, totalCents: 0 });
  for (const minimumCents of [-1, 0.5, "500", null, undefined, 2 ** 53]) {
    assert.throws(() => summarize({ minimumCents }), /Invalid minimum/);
  }
});

for (const [stop, writes] of [["before-write", [0, 1]], ["after-write", [1, 1]]]) {
  test(`the second worker leaves one readable CSV after ${stop}`, () => {
    const output = execFileSync(process.execPath, [script, stop], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(output), {
      stop,
      exits: [42, 0],
      writes,
      bytes: 4107,
      secondOwnerDenied: true,
    });
  });
}
