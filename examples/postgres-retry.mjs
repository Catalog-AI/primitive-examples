// Reproduce the same 100,000-row export as worker-crash.mjs. This starts an
// isolated PostgreSQL cluster on a private Unix socket. No existing PG
// settings, database URL, password, psqlrc or TCP listener is used.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { retryTrace } from "./retry-trace.mjs";

if (process.platform === "win32" || process.getuid?.() === 0)
  throw Error("Run as an ordinary user on macOS or Linux");
const digest =
  "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";
const exportId = "alice/2026-11/report-1";
const user = "retry_fixture";
const run = (file, args, env, input) =>
  execFileSync(file, args, {
    input,
    env,
    encoding: "utf8",
    timeout: 45000,
    maxBuffer: 4000000,
    stdio: "pipe",
  });
const sql = (query, env) =>
  run(
    "psql",
    ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", "postgres"],
    env,
    query,
  ).trim();

// Inputs here come entirely from the synthetic fixture. In an application,
// bind parameters and include the authenticated owner in the unique key.
function save(env, attempt, key, bytes) {
  const expected = createHash("sha256").update(bytes).digest("hex");
  return sql(
    `BEGIN;
WITH inserted AS (
  INSERT INTO exports(id,csv) VALUES ('${key}', $csv$${bytes}$csv$)
  ON CONFLICT(id) DO NOTHING RETURNING id
)
INSERT INTO receipts(attempt, record_id, outcome)
SELECT ${attempt}, '${key}', CASE WHEN EXISTS(SELECT 1 FROM inserted)
  THEN 'committed' ELSE 'suppressed' END;
-- A suppressed write must point at the expected bytes. If it doesn't,
-- abort the transaction before acknowledging a successful retry.
DO $verify$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM exports WHERE id='${key}'
    AND encode(sha256(convert_to(csv,'UTF8')), 'hex')='${expected}') THEN
    RAISE EXCEPTION 'Different content for this export';
  END IF;
END
$verify$;
SELECT encode(sha256(convert_to(csv,'UTF8')), 'hex') FROM exports WHERE id='${key}';
COMMIT;`,
    env,
  );
}

if (process.argv[2] === "attempt") {
  // Only the parent supplies these, in a private child environment.
  const { PGHOST, PGUSER, PGPORT, PATH, HOME } = process.env;
  assert(
    /^\/tmp\/pg-retry-[A-Za-z0-9]{6}$/.test(PGHOST) &&
      PGHOST === HOME &&
      user === PGUSER &&
      PGPORT === "5417",
  );
  const env = { PGHOST, PGUSER, PGPORT, PATH, HOME };
  const attempt = Number(process.argv[3]);
  assert([1, 2].includes(attempt));
  const key = process.argv[4] === "stable" ? exportId : "attempt-" + attempt;
  // All SQL input is generated locally. Do not interpolate user-supplied values.
  const csv = ["account,month,row,total_cents"];
  for (let i = 0; i < 100000; i++)
    csv.push("alice,2026-11," + i + "," + ((17 * i) % 997));
  const bytes = csv.join("\n") + "\n";
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
  const actual = save(env, attempt, key, bytes);
  assert.equal(actual, digest);
  process.exit(attempt === 1 ? 42 : 0);
}
const selected = process.argv[2] === "--trace" ? process.argv[3] : undefined;
if (
  process.argv.length !== 2 &&
  !(process.argv.length === 4 && ["stable", "changed"].includes(selected))
)
  throw Error(
    "Usage: node examples/postgres-retry.mjs [--trace stable|changed]",
  );
const folder = mkdtempSync("/tmp/pg-retry-");
assert(/^\/tmp\/pg-retry-[A-Za-z0-9]{6}$/.test(folder));
const env = {
  PATH: process.env.PATH,
  HOME: folder,
  PGHOST: folder,
  PGPORT: "5417",
  PGUSER: user,
  LANG: "C",
};
const data = join(folder, "db");
let started = false;
try {
  run(
    "initdb",
    [
      "-D",
      data,
      "-U",
      user,
      "--no-locale",
      "--encoding=UTF8",
      "--auth-host=reject",
      "--auth-local=trust",
    ],
    env,
  );
  run(
    "pg_ctl",
    [
      "-D",
      data,
      "-l",
      join(folder, "log"),
      "-o",
      "-c listen_addresses='' -k " + folder + " -p 5417",
      "-w",
      "start",
    ],
    env,
  );
  started = true;
  sql(
    `CREATE TABLE exports(id text PRIMARY KEY, csv text NOT NULL);
    CREATE TABLE receipts(attempt integer PRIMARY KEY, record_id text NOT NULL REFERENCES exports(id),
      outcome text NOT NULL CHECK (outcome IN ('committed', 'suppressed')));`,
    env,
  );
  for (const policy of selected ? [selected] : ["stable", "changed"]) {
    sql("TRUNCATE receipts, exports;", env);
    const exits = [];
    for (const n of [1, 2]) {
      const r = spawnSync(
        process.execPath,
        [fileURLToPath(import.meta.url), "attempt", String(n), policy],
        { env, stdio: "pipe", timeout: 45000 },
      );
      exits.push(r.status);
      if (r.status !== (n === 1 ? 42 : 0))
        throw Error("Failed isolated worker attempt " + n);
    }
    if (policy === "stable") {
      // Probe a separate conflicting third submission. A rejected operation
      // must leave both the original record and its two receipts unchanged.
      assert.throws(
        () => save(env, 3, exportId, "different content"),
        (e) =>
          e.status === 3 &&
          e.stderr?.includes("Different content for this export"),
      );
      assert.equal(sql("SELECT count(*) FROM receipts", env), "2");
    }
    const records = sql(
      "SELECT octet_length(csv),encode(sha256(convert_to(csv,'UTF8')), 'hex') FROM exports;",
      env,
    ).split("\n");
    assert.equal(records.length, policy === "stable" ? 1 : 2);
    assert.ok(records.every((r) => r === "2377880|" + digest));
    // Read independently of both workers, after the crash and the retry.
    // This disposable database contains exactly one logical request.
    const rows = JSON.parse(
      sql(
        `SELECT json_build_object(
      'records', (SELECT json_agg(id ORDER BY id) FROM exports),
      'receipts', (SELECT json_agg(json_build_object('attempt',attempt,'recordId',record_id,'type',outcome)
        ORDER BY attempt) FROM receipts));`,
        env,
      ),
    );
    const trace = retryTrace({
      operation: exportId,
      attempts: exits.map((exitCode, i) => ({
        operation: exportId,
        id: String(i + 1),
        exitCode,
      })),
      records: rows.records.map((id) => ({ operation: exportId, id })),
      receipts: rows.receipts.map((row) => ({
        operation: exportId,
        id: String(row.attempt),
        attemptId: String(row.attempt),
        type: row.type,
        recordId: row.recordId,
      })),
      reconciled: true,
    });
    assert.equal(trace.coverage, "complete");
    assert.deepEqual(
      trace.events.map((e) => [e.type, e.recordId]),
      [
        ["committed", "r1"],
        policy === "stable" ? ["suppressed", "r1"] : ["committed", "r2"],
      ],
    );
    if (selected) {
      console.log(JSON.stringify(trace, null, 2));
      continue;
    }
    console.log(
      JSON.stringify({
        policy,
        exits,
        writes: records.length,
        bytes: 2377880,
        digest,
      }),
    );
  }
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"], env);
  rmSync(folder, { recursive: true, force: true });
}
