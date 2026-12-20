import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";

// Only for these local examples. The caller owns a fresh private directory.
export function startPostgres(root) {
  assert(
    process.getuid?.() > 0 && ["linux", "darwin"].includes(process.platform),
  );
  assert(/^\/tmp\/inventory-proof-[a-zA-Z0-9]{6}$/.test(root));
  const dir = lstatSync(root);
  assert(
    dir.isDirectory() &&
      dir.uid === process.getuid() &&
      (dir.mode & 0o077) === 0,
  );
  const db = join(root, "pg");
  const log = join(root, "postgres.log");
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: root,
      env: { PATH: process.env.PATH, LC_ALL: "C", HOME: root },
      timeout: 120000,
      stdio: ["ignore", "pipe", "inherit"],
    });
  run("initdb", [
    "-D",
    db,
    "-U",
    "sample",
    "--no-locale",
    "--encoding=UTF8",
    "--auth-local=trust",
    "--auth-host=reject",
  ]);
  try {
    run("pg_ctl", [
      "-D",
      db,
      "-l",
      log,
      "-o",
      `-p 5432 -k ${root} -c listen_addresses= -c max_connections=16 -c shared_buffers=16MB`,
      "-w",
      "start",
    ]);
  } catch (error) {
    console.error(readFileSync(log, "utf8"));
    throw error;
  }
  return () => run("pg_ctl", ["-D", db, "-m", "immediate", "-w", "stop"]);
}
