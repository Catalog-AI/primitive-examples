// Run with Node 24.24+ on the 24.x line: node --test report-demo.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const root = realpathSync(mkdtempSync(join(tmpdir(), "report-demo-")));
after(() => rmSync(root, { recursive: true, force: true }));

// Allow only plain names between slashes. This refuses absolute paths, "..", backslashes and drives.
function inside(base, path) {
  assert.ok(path.split("/").every((part) => /^(?!\.{1,2}$)[\w.-]+$/.test(part)), `Unsafe path: ${path}`);
  return join(base, path);
}

// Copy the registry item as shadcn would, with ~ as the temporary app root.
function install() {
  const { items } = JSON.parse(readFileSync(join(checkout, "registry.json"), "utf8"));
  const matches = items.filter(({ name }) => name === "report-worker");
  assert.equal(matches.length, 1);
  for (const { path, target } of matches[0].files) {
    assert.ok(target.startsWith("~/report-worker/"), `Unexpected target: ${target}`);
    const from = inside(checkout, path);
    const to = inside(root, target.slice(2));
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    copyFileSync(from, to, constants.COPYFILE_EXCL); // Refuse duplicate targets.
  }
}

function demo(command) {
  return spawnSync(process.execPath, ["report-worker/report-demo.mjs", command], {
    cwd: root,
    env: {},
    killSignal: "SIGKILL",
    timeout: 45_000, // Longer than the demo's own 30-second worker limit.
  });
}

function succeeds(command) {
  const child = demo(command);
  assert.equal(child.status, 0, child.error?.message ?? `${command}: ${child.stderr}`);
  return child;
}

// Compare rows, not database bytes, because a WAL checkpoint can change the file without changing data.
function readRows(file) {
  const db = new DatabaseSync(join(root, file), { readOnly: true, readBigInts: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all();
    return tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]);
  } finally {
    db.close();
  }
}

// List every file too, so that a newly created database counts as a change.
function savedState() {
  const files = readdirSync(root, { recursive: true }).filter((file) => !/-(?:shm|wal)$/.test(file)).sort();
  return files.map((file) => [file, file.endsWith(".sqlite") ? readRows(file) : null]);
}

function confirms(status) {
  const before = savedState();
  const { stdout, stderr } = succeeds("confirm");
  assert.match(`${stdout}${stderr}`, status);
  assert.deepEqual(savedState(), before);
}

function refusesAll() {
  const before = savedState();
  for (const command of ["confirm", "work", "download"]) {
    const child = demo(command);
    // Exit 1 is a refusal. An unknown command exits 2 and a timeout has no exit code.
    assert.equal(child.status, 1, child.error?.message ?? `${command}: ${child.stderr}`);
    assert.equal(child.stdout.toString(), "", command);
    assert.deepEqual(savedState(), before, command);
  }
}

test("the installed demo confirms a lost save and refuses changed input", () => {
  install();
  const database = join(root, "report-worker/first-job/requests.sqlite");
  const sample = join(root, "report-worker/sample.json");
  const original = readFileSync(sample);
  const changed = Buffer.concat([original, Buffer.from("\n")]); // Same JSON, different bytes.

  assert.equal(existsSync(database), false);
  refusesAll();
  assert.equal(existsSync(database), false);

  succeeds("request"); // Drop the reply. Only confirm tells the caller what was saved.
  assert.equal(existsSync(database), true);
  confirms(/pending/i);

  writeFileSync(sample, changed);
  refusesAll();

  writeFileSync(sample, original);
  confirms(/pending/i);
  succeeds("work");
  confirms(/finished|succeeded/i);

  // A pending download fails anyway, so check the changed bytes against a finished report too.
  writeFileSync(sample, changed);
  refusesAll();

  writeFileSync(sample, original);
  const expected = Buffer.from('{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}', "utf8");
  assert.deepEqual(succeeds("download").stdout, expected);
});
