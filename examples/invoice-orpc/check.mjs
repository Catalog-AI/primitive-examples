import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A child directory resolves the installed packages but has its own disposable queue.
const root = import.meta.dirname;
const cwd = mkdtempSync(join(root, ".invoice-"));
const tool = name => fileURLToPath(import.meta.resolve(name));
const files = ["router.mts", "client.mts", "invoice.test.mts"];
try {
  for (const file of files) copyFileSync(join(root, file), join(cwd, file));
  execFileSync(process.execPath, [
    tool("@primitivesystemsdev/first-worker/examples/first-worker.mjs"), "--init", "--example",
  ], { cwd, stdio: ["ignore", "ignore", "inherit"] });
  execFileSync(process.execPath, [
    tool("typescript/bin/tsc"), "--strict", "--noEmit", "--allowImportingTsExtensions",
    "--module", "NodeNext", "--target", "ES2023", "--skipLibCheck", ...files,
  ], { cwd, stdio: "inherit" });
  execFileSync(process.execPath, ["--test", "invoice.test.mts"], { cwd, stdio: "inherit" });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
