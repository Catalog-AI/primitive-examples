import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { checkJobInput } from "./check-job-input.mjs";

const path = fileURLToPath(new URL("./check-job-input.mjs", import.meta.url));
const check = (source) => checkJobInput(Buffer.from(source));
const run = (input, ...args) => {
  const child = spawnSync(process.execPath, [path, ...args], {
    env: {},
    input,
    encoding: "utf8",
  });
  assert.equal(child.stderr, "");
  const json = JSON.parse(child.stdout);
  assert.equal(child.status, json.ok ? 0 : 1);
  return json;
};
test("decoded keys are unique per object, including objects inside arrays", () => {
  const issue = check('{"sku":1,\r\n"\\u0073ku":2}').error;
  assert.equal(issue.code, "duplicate");
  assert.equal(issue.line, 2);
  assert.equal(issue.column, 1);
  for (const text of [
    '{"a":[{"a":1,"a":2}]}',
    '{"🚚":1,"\\ud83d\\ude9a":2}',
    '{"__proto__":1,"__proto__":2}',
  ]) {
    assert.equal(check(text).error.code, "duplicate");
  }
  assert.ok(
    check(
      JSON.stringify({
        sku: 1,
        rows: [{ sku: 2 }, { sku: 3 }],
        note: '"},"sku":1,',
      }),
    ).ok,
  );
});

test("rejects changes to numeric values but accepts equivalent decimal forms", () => {
  for (const text of [
    "9007199254740993",
    "-9007199254740993",
    "1e-400",
    "1.00000000000000001",
    "-0",
    "-0.00",
  ]) {
    assert.equal(check(text).error.code, "number", text);
  }
  assert.equal(check("1e9999").error.code, "overflow");
  assert.ok(check('[1.20,12e-1,1e+30,0,5e-324,"9007199254740993"]').ok);
  assert.ok(check("1." + "0".repeat(125000)).ok);
});

test("checks malformed UTF-8, unsafe strings, syntax and the depth of the request", () => {
  assert.equal(check([34, 0xc3, 0x28, 34]).error.code, "encoding");
  for (const text of ['"\\ud800"', '{"\\u0000":1}', '"\\u0000"'])
    assert.equal(check(text).error.code, "unicode");
  for (const text of ["", "\uFEFF{}", "{} []", "[1,]"])
    assert.equal(check(text).error.code, "syntax");
  const nested = (n) => "[".repeat(n) + "0" + "]".repeat(n);
  assert.ok(check(nested(38)).ok);
  assert.equal(check(nested(39)).error.code, "depth");
});

test("counts original and reserialized UTF-8 separately", () => {
  const boundary = JSON.stringify("é".repeat(131071));
  assert.deepEqual(check(boundary), {
    ok: true,
    fileBytes: 262144,
    serializedBytes: 262144,
    remainingBytes: 0,
  });
  assert.equal(check(boundary + " ").error.code, "file_size");
  const large = "[" + "1e20,".repeat(12500) + "0]";
  assert.ok(large.length < 65536);
  assert.equal(check(large).error.code, "serialized_size");
});

test("an optional private copy is exact, never overwrites and hides data and paths", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "private-fixture.json"),
    input = '{"id":"9007199254740993", "item":"private-marker"}\n';
  const invalid = run('{"private-marker":}', "--save", file);
  assert.equal(invalid.error.code, "syntax");
  assert.ok(!existsSync(file));
  const ok = run(input, "--save", file);
  assert.ok(ok.saved);
  if (process.platform !== "win32")
    assert.equal(statSync(file).mode & 0o077, 0);
  const denied = run("{}", "--save", file);
  assert.equal(denied.error.code, "save");
  if (process.platform !== "win32") {
    const link = join(dir, "link");
    symlinkSync(file, link);
    assert.equal(run("[]", "--save", link).error.code, "save");
  }
  assert.equal(readFileSync(file, "utf8"), input);
  assert.doesNotMatch(
    JSON.stringify([ok, denied, invalid]),
    /private-marker|private-fixture|9007199254740993/,
  );
});

test("slow piped input is checked in full", async () => {
  const child = spawn(process.execPath, [path], {
    env: {},
    stdio: ["pipe", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (x) => {
    output += x;
  });
  const done = once(child, "close");
  child.stdin.write('{"item":');
  await sleep(120);
  child.stdin.end('"🚚"}');
  assert.equal((await done)[0], 0);
  assert.deepEqual(JSON.parse(output), check('{"item":"🚚"}'));
});
