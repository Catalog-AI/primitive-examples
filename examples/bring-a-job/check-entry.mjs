// Optional check for the single-file copy made by stage.mjs. Link, never evaluate.
// No worker process, queue, app package settings or imported files are needed.
import { isUtf8 } from "node:buffer";
import { hash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { isBuiltin, stripTypeScriptTypes } from "node:module";
import * as vm from "node:vm";
import { workerRuntimeError } from "../check-job-input.mjs";
import { describeJob } from "../function-worker.mjs";

const usage = `From the app root with Node 24.24+ on 24.x or 26.15.1+ on 26.x:
  node --experimental-vm-modules /path/to/check-entry.mjs [./src/report.ts#buildReport]

Omit the argument to check the entry recorded in first-job/job.json.
Use the experimental flag for this optional check only. For a CommonJS app,
try the .ts calculation in a separate, private ESM project.
This links the selected export as ESM without running it or resolving imports.
It cannot check dynamic import(), require(), runtime behavior or whether the export is callable.`;

function kind({ specifier }) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) return "relative file";
  if (isBuiltin(specifier)) return "Node built-in";
  if (specifier.startsWith("/") || specifier.includes(":")) return "absolute path or URL";
  return "package or alias";
}

function check(spec) {
  let message = "Check the original first-job/job.json or pass ./file.ts#exportName explicitly.";
  try {
    let binding;
    if (spec === undefined) {
      if (!lstatSync("first-job").isDirectory() || !lstatSync("first-job/job.json").isFile()) throw Error();
      binding = JSON.parse(readFileSync("first-job/job.json", "utf8"));
      if (typeof binding?.spec !== "string" || typeof binding.sha256 !== "string") throw Error();
      spec = binding.spec;
    }

    message = "Use the original ./path/to/file.ts#exportName in this app. Avoid symbolic links.";
    const { sha256 } = describeJob(process.cwd(), spec);
    const [file, name] = spec.split("#");
    message = "Staging copies one .ts file. For .mts or .mjs, keep the worker local or try a separate ESM project.";
    if (!file.endsWith(".ts")) throw Error();
    message = "The entry differs from first-job/job.json. Keep the original queue and check a new trial separately.";
    const bytes = readFileSync(file);
    if ((binding && binding.sha256 !== sha256) || hash("sha256", bytes) !== sha256) throw Error();

    message = "Use valid UTF-8 and TypeScript that Node can strip and parse as ESM.";
    if (!isUtf8(bytes)) throw Error();
    const entry = new vm.SourceTextModule(stripTypeScriptTypes(bytes.toString("utf8")));
    if (entry.moduleRequests.length) {
      const kinds = [...new Set(entry.moduleRequests.map(kind))];
      message = "Runtime import or re-export (" + kinds.join(", ") + "). The trial expects a self-contained entry. " +
        "Use import type or export type for types alone. For runtime code, isolate the calculation in one file.";
      throw Error();
    }

    // Match the generated adapter. describeJob checked the export identifier.
    message = "The selected export could not link. Check the spelling and choose an exported value.";
    const adapter = new vm.SourceTextModule(`import { ${name} as calculate } from "./calculation.ts";`);
    entry.linkRequests([]);
    adapter.linkRequests([entry]);
    adapter.instantiate();
    console.log("Static ESM link passed. Source SHA-256 " + sha256);
    console.log("Confirm the export is callable. Review dynamic import(), require() and side effects before running anything.");
  } catch {
    console.error(message);
    process.exitCode = 1;
  }
}

const args = process.argv.slice(2);
const runtimeError = workerRuntimeError();
if (args.length === 1 && args[0] === "--help") {
  console.log(usage);
} else if (args.length > 1 || args[0]?.startsWith("-") || args[0] === "") {
  console.error(usage);
  process.exitCode = 2;
} else if (runtimeError || typeof vm.SourceTextModule !== "function") {
  console.error(runtimeError ?? "Add --experimental-vm-modules before the check-entry.mjs path.");
  process.exitCode = 2;
} else {
  check(args[0]);
}
