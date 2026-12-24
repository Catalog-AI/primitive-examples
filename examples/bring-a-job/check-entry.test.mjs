import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const command = join(import.meta.dirname, "check-entry.mjs");
const spec = "./src/report.ts#report";
const canary = "private-text-never-print";
const marker = `process.stdout.write("${canary}"); throw Error("do not run");`;
const source = `// São Paulo 📦
import type { Count } from "./types.ts";
export type { Count } from "./types.ts";
const résumé = (n: Count) => n * 2;
export { résumé as report };
${marker}`;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "app root "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, "src/report.ts");
  mkdirSync(join(cwd, "src"));
  writeFileSync(file, source);
  const check = (status, args = [], flags = ["--experimental-vm-modules"]) => {
    const child = spawnSync(process.execPath, [...flags, command, ...args], {
      cwd, env: {}, input: "", encoding: "utf8", timeout: 10000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stderr);
    assert.ok(!(child.stderr + child.stdout).includes(canary));
    if (status) assert.equal(child.stdout, "");
    return status ? child.stderr : child.stdout;
  };
  return { cwd, file, check };
}

test("strip type-only declarations and link Unicode source without evaluating it", t => {
  const { cwd, file, check } = fixture(t);
  const output = check(0, [spec]);
  assert.ok(output.includes(hash("sha256", readFileSync(file))));
  assert.match(output, /Static ESM link passed/);
  assert.deepEqual(readdirSync(cwd), ["src"]);
  writeFileSync(file, 'export const report = () => import("./later.ts");');
  assert.match(check(0, [spec]), /dynamic import\(\), require\(\)/);
});

test("report runtime links without loading dependencies or echoing specifiers", t => {
  const { cwd, file, check } = fixture(t);
  writeFileSync(join(cwd, "src", canary + ".ts"), marker);
  for (const [edge, problem] of [
    [`import "./${canary}.ts";`, /relative file/],
    ['export { price } from "./価格.ts";', /relative file/],
    ['import { type T } from "./types.ts";', /relative file/],
    ['export { type T } from "./types.ts";', /relative file/],
    ['import "node:fs";', /Node built-in/],
    [`import "${canary}";`, /package or alias/],
    [`import "https://example.invalid/${canary}";`, /absolute path or URL/],
  ]) {
    writeFileSync(file, edge + "\nexport function report() {}");
    const message = check(1, [spec]);
    assert.match(message, problem);
    assert.match(message, /import type or export type/);
  }
});

test("catch a missing value export, a type-only export and an unsupported entry", t => {
  const { cwd, file, check } = fixture(t);
  assert.match(check(1, ["./src/report.ts#missing"]), /selected export/);
  writeFileSync(file, "export type report = number;");
  assert.match(check(1, [spec]), /selected export/);
  writeFileSync(file, `export enum report { ${canary} }`);
  assert.match(check(1, [spec]), /strip and parse/);
  writeFileSync(file, Buffer.from([255]));
  assert.match(check(1, [spec]), /UTF-8/);
  for (const [ext, problem] of [
    ["mjs", /one \.ts or \.mts file/], ["cts", /symbolic links/], ["d.mts", /symbolic links/],
  ]) {
    writeFileSync(join(cwd, "report." + ext), source);
    assert.match(check(1, [`./report.${ext}#report`]), problem);
  }
});

test("link a .mts entry in a CommonJS app without evaluating or changing it", t => {
  const { cwd, check } = fixture(t);
  const files = [["package.json", '{"type":"commonjs"}\n'], ["report.mts", source]];
  for (const [name, data] of files) writeFileSync(join(cwd, name), data);
  const output = check(0, ["./report.mts#report"]);
  assert.match(output, /Static ESM link passed/);
  assert.ok(output.includes(hash("sha256", source)));
  assert.match(check(1, ["./report.mts#missing"]), /selected export/);
  for (const [name, data] of files) assert.equal(readFileSync(join(cwd, name), "utf8"), data);
  assert.deepEqual(readdirSync(cwd).sort(), ["package.json", "report.mts", "src"]);
});

test("compare the saved entry bytes without a worker or queue", t => {
  const { cwd, file, check } = fixture(t);
  const job = join(cwd, "first-job");
  mkdirSync(job);
  writeFileSync(join(job, "job.json"), JSON.stringify({
    spec, sha256: hash("sha256", source), state: "separate", queue: "first-job",
  }));
  assert.match(check(0), /Static ESM link passed/);
  writeFileSync(file, source.replace("São Paulo", "Montréal"));
  assert.match(check(1), /differs/);
  assert.deepEqual(readdirSync(job), ["job.json"]);
  assert.equal(existsSync(join(job, "state")), false);
  writeFileSync(join(job, "job.json"), JSON.stringify({ spec }));
  assert.match(check(1), /job.json/);
});

test("keep optional VM support and file selection explicit", t => {
  const { cwd, file, check } = fixture(t);
  assert.match(check(0, ["--help"], []), /without running/);
  assert.match(check(2, [spec], []), /--experimental-vm-modules/);
  assert.match(check(2, [spec, spec]), /From the app root/);
  assert.match(check(1), /job.json/);
  assert.match(check(1, ["../report.ts#report"]), /symbolic links/);
  if (process.platform !== "win32") {
    symlinkSync(file, join(cwd, "copy.ts"));
    assert.match(check(1, ["./copy.ts#report"]), /symbolic links/);
  }
});
