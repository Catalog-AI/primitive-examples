// Build a fresh project from the same --init that ships on npm.
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const template = args.length === 1 && args[0] === "--template";
if (args.length && !template) {
  console.error("Usage: node create.mjs [--template]");
  process.exit(2);
}

const dir = "first-worker";
try {
  mkdirSync(dir, { mode: 0o700 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.error("first-worker already exists. Choose a new directory.");
  process.exit(1);
}

function copy(source, destination) {
  copyFileSync(new URL(source, import.meta.url), dir + "/" + destination, constants.COPYFILE_EXCL);
}

mkdirSync(dir + "/.devcontainer", { mode: 0o700 });
copy("devcontainer.json", ".devcontainer/devcontainer.json");
copy("README.md", "FIRST-WORKER.md");
const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
execFileSync(process.execPath, [cli, "--init"], { cwd: dir, env: {}, timeout: 30_000 });

// Only a complete, freshly generated project can become a collection entry.
if (template) copy("template.json", "devcontainer-template.json");
console.log("Open first-worker as the project root. Start with FIRST-WORKER.md.");
