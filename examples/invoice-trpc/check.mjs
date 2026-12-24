import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Use a new queue on every run. A child directory can resolve the project's packages.
const root = import.meta.dirname;
const cwd = mkdtempSync(join(root, ".invoice-"));
const tool = name => fileURLToPath(import.meta.resolve(name));
try {
  for (const file of ["router.mts", "router.test.mts"]) copyFileSync(join(root, file), join(cwd, file));
  execFileSync(process.execPath, [
    tool("@primitivesystemsdev/first-worker/examples/first-worker.mjs"), "--init", "--example",
  ], { cwd, stdio: ["ignore", "ignore", "inherit"] });
  execFileSync(process.execPath, [
    tool("typescript/bin/tsc"), "--strict", "--noEmit", "--allowImportingTsExtensions",
    "--module", "NodeNext", "--target", "ES2023", "--skipLibCheck", "router.mts", "router.test.mts",
  ], { cwd, stdio: "inherit" });
  execFileSync(process.execPath, ["--test", "router.test.mts"], { cwd, stdio: "inherit" });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
