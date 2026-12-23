import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const root = import.meta.dirname;
export const nitro = join(root, "node_modules/.bin/nitro");

export function create(folder) {
  // Only work inside a fresh child of this example. Refuse an existing app.
  mkdirSync(folder, { mode: 0o700 });
  const run = (file, args, cwd) => execFileSync(process.execPath, [file, ...args], {
    cwd, timeout: 15_000, stdio: ["ignore", "pipe", "inherit"],
  });
  run(nitro, ["create", folder, "--template", "runtime", "--packageManager", "npm",
    "--no-install", "--no-gitInit"], root);
  copyFileSync(join(root, "nitro.config.ts"), join(folder, "nitro.config.ts"));
  cpSync(join(root, "server"), join(folder, "server"), { recursive: true });
  copyFileSync(join(root, "../own-function/src/report.ts"), join(folder, "report.ts"));
  run(join(root, "node_modules/.bin/primitive-first-worker"),
    ["--init", "--from", "./report.ts#buildReport"], folder);
}

if (import.meta.main) {
  try {
    create(join(root, "demo"));
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error("demo/ already exists. Use that app or choose a fresh checkout.");
    process.exit(1);
  }
  console.log("Created demo/. Review report.ts, server/ and first-job/ before running it.");
}
