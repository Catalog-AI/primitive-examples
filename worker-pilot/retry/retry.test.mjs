// Run on Node 24: node --test worker-pilot/retry/retry.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as retry from "./retry.mjs";

const { replayCrash, exportCsv } = retry;
const example = fileURLToPath(new URL("../../examples/worker-crash.mjs", import.meta.url));
const sameKey = "alice/2026-11/report-1";
const states = {
  same: [
    { number: 1, key: sameKey, inserted: true, exit: 42 },
    { number: 2, key: sameKey, inserted: false, exit: 0 },
  ],
  changed: [
    { number: 1, key: "attempt-1", inserted: true, exit: 42 },
    { number: 2, key: "attempt-2", inserted: true, exit: 0 },
  ],
};

test("exports only the two functions", () => {
  assert.deepEqual(Object.keys(retry).sort(), ["exportCsv", "replayCrash"]);
});

for (const [mode, attempts] of Object.entries(states)) {
  test(`${mode}: every step has the exact state`, () => {
    for (const steps of [0, 1, 2]) {
      const done = attempts.slice(0, steps);
      const keys = done.filter((a) => a.inserted).map((a) => a.key);
      assert.deepEqual(replayCrash(mode, steps), { attempts: done, keys });
    }
    assert.deepEqual(replayCrash(mode), replayCrash(mode, 2));
  });

  test(`${mode}: replays are independent`, () => {
    const first = replayCrash(mode);
    const saved = structuredClone(first);
    first.attempts[0].key = "edited";
    first.keys.length = 0;
    assert.deepEqual(replayCrash(mode), saved);
  });

  test(`${mode}: model matches the real worker run`, () => {
    const args = mode === "changed" ? [example, "--duplicate"] : [example];
    const stdout = execFileSync(process.execPath, args, {
      encoding: "utf8",
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60_000,
    });
    const model = replayCrash(mode);
    const csv = exportCsv();
    assert.deepEqual(JSON.parse(stdout), {
      exits: model.attempts.map((a) => a.exit),
      writes: model.keys.length,
      rows: csv.split("\n").length - 2, // header and trailing newline
      sha256: createHash("sha256").update(csv).digest("hex"),
    });
  });
}

test("keys match the example source, which does not print them", () => {
  const source = readFileSync(example, "utf8");
  assert.ok(source.includes(`const key = duplicate ? "attempt-" + attempt : "${sameKey}";`));
});

test("CSV has the exact size, digest and boundary rows", () => {
  const csv = exportCsv();
  assert.equal(Buffer.byteLength(csv), 2377880);
  assert.equal(
    createHash("sha256").update(csv).digest("hex"),
    "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
  );
  const lines = csv.split("\n");
  assert.equal(lines.length, 100_002);
  assert.deepEqual(lines.slice(0, 3), [
    "account,month,row,total_cents",
    "alice,2026-11,0,0",
    "alice,2026-11,1,17",
  ]);
  assert.deepEqual(lines.slice(-2), ["alice,2026-11,99999,98", ""]);
});

test("rejects invalid inputs", () => {
  for (const mode of [undefined, null, "", "Same", "same ", "duplicate", 1, ["same"], {}]) {
    assert.throws(() => replayCrash(mode), TypeError);
  }
  for (const steps of [null, -1, 3, 0.5, NaN, Infinity, "1", true, [1], 1n]) {
    assert.throws(() => replayCrash("same", steps), RangeError);
  }
});

test("the offline document contains its own script and stylesheet with matching hashes", () => {
  const build = fileURLToPath(new URL("./build.mjs", import.meta.url));
  const html = execFileSync(process.execPath, [build], { encoding: "utf8", timeout: 15_000 });
  const [, policy] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(policy.startsWith("default-src 'none';"));
  for (const tag of ["script", "style"]) {
    const [body] = [...html.matchAll(new RegExp("<" + tag + ">([\\s\\S]+?)</" + tag + ">", "g"))];
    const digest = createHash("sha256").update(body[1]).digest("base64");
    assert.ok(policy.includes(tag + "-src 'sha256-" + digest + "'"));
  }
  assert.doesNotMatch(html, /<script[^>]+src=|<link\b|@import\b|\/\* (SCRIPT|STYLES) \*\//i);
  assert.ok(html.includes(createHash("sha256").update(exportCsv()).digest("hex")));
});

test("the Python download has the exact source bytes and digest", () => {
  const build = fileURLToPath(new URL("./build.mjs", import.meta.url));
  const html = execFileSync(process.execPath, [build], { encoding: "utf8", timeout: 15_000 });
  const source = readFileSync(new URL("../../python/free_export.py", import.meta.url));
  const links = [...html.matchAll(
    /<a download="free_export\.py" href="data:application\/octet-stream;base64,([A-Za-z0-9+/]+={0,2})">/g,
  )];
  assert.equal(links.length, 1);
  const bytes = Buffer.from(links[0][1], "base64");
  assert.ok(bytes.equals(source));
  const digest = createHash("sha256").update(bytes).digest("hex");
  assert.equal(html.split(`<code class="hash">${digest}</code>`).length, 2);
  assert.match(html, /\/blob\/[0-9a-f]{40}\/python\/free_export\.py"/);
  assert.ok(html.includes("<code>python3 -ISB free_export.py --check-local</code>"));
  assert.doesNotMatch(html, /PYTHON_(BASE64|SHA256)|--run-free-sample/);
});
