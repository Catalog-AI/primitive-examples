// Verify the public Postgres trace example with the installed, signed CLI.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = mkdtempSync(join(tmpdir(), "retry-proof-"));
const cli = fileURLToPath(
  new URL("../node_modules/.bin/primitivectl", import.meta.url),
);
const example = fileURLToPath(new URL("./postgres-retry.mjs", import.meta.url));
const options = {
  env: { PATH: process.env.PATH, HOME: folder },
  cwd: folder,
  timeout: 60000,
  encoding: "utf8",
  stdio: "pipe",
};
function verify(trace, verdict, count) {
  const path = join(folder, "trace.json");
  writeFileSync(path, JSON.stringify(trace), { mode: 0o600 });
  const result = spawnSync(cli, ["trace", "inspect", path, "--json"], options);
  assert.ifError(result.error);
  assert.equal(result.status, verdict === "unknown" ? 6 : 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.mode, "offline");
  assert.equal(report.verification.verdict, verdict);
  assert.equal(report.verification.observedCount, count);
}
try {
  for (const policy of ["stable", "changed"]) {
    const raw = execFileSync(
      process.execPath,
      [example, "--trace", policy],
      options,
    );
    assert.doesNotMatch(raw, /alice|2026-11|account,month|attempt-|0521686e/i);
    const trace = JSON.parse(raw);
    assert.equal(trace.coverage, "complete");
    assert.deepEqual(
      trace.attempts.map((a) => a.exitCode),
      [42, 0],
    );
    if (policy === "stable") {
      verify(trace, "one_confirmed", 1);
      const incomplete = {
        ...trace,
        coverage: "partial",
        missing: ["reconciliation"],
      };
      verify(incomplete, "unknown", 1);
    } else verify(trace, "duplicate", 2);
  }
  console.log(
    "Verified one confirmed write, a partial ledger and duplicate writes with the offline CLI.",
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
