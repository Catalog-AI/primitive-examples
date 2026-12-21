import { createHash } from "node:crypto";
import {
  accessSync,
  constants,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [dir, flag, ...extra] = process.argv.slice(2);
if (!dir || (flag && flag !== "--hosted") || extra.length) {
  throw new Error("Usage: node apply.mjs PATH/TO/template/app [--hosted]");
}
const root = resolve(dir);
if (!lstatSync(root).isDirectory()) throw new Error("Expected a real app directory.");
const source = fileURLToPath(new URL(".", import.meta.url));
const destination = join(root, "src/forecast");
const read = (file) => readFileSync(join(source, file), "utf8");
const pinned = (file, expected) => {
  const path = join(root, file);
  if (!lstatSync(path).isFile()) throw new Error(`Expected a regular file: ${file}`);
  const text = readFileSync(path, "utf8");
  if (createHash("sha256").update(text).digest("hex") !== expected) {
    throw new Error(`Unexpected ${file}. Apply to a clean wasp-v0.26-template checkout.`);
  }
  return text;
};
const spec = pinned(
  "main.wasp.ts",
  "40aee5ff62a93bb00631b6f6a480aea49a48f9c59301287044580e4790f67777",
);
const schema = pinned(
  "schema.prisma",
  "b5b19980a9cc44446782b45a34b4c9cced194fe73bfb0e4d87af6f24eec1151e",
);
const manifest = pinned(
  "package.json",
  "bc2d3ede5330deaf25aeeba4502f37dc23315db16ff9af5f45d2676fef0ab651",
);
if (
  !lstatSync(join(root, "src")).isDirectory() ||
  lstatSync(destination, { throwIfNoEntry: false })
) {
  throw new Error("Expected a clean src directory without src/forecast.");
}
const files = new Map([
  ["jobs/model.ts", read("jobs/model.ts")],
  ["local.ts", read("local.ts")],
  ["hosted.ts", read(flag ? "hosted.ts" : "wasp/disabled.ts")],
  ...["ForecastPage.tsx", "forecast.wasp.ts", "operations.ts", "store.ts"].map((file) => [
    file,
    read("wasp/" + file),
  ]),
]);

const edits = new Map([
  [
    "main.wasp.ts",
    'import { forecastSpec } from "./src/forecast/forecast.wasp";\n' +
      spec.replace("    analyticsSpec,", "    analyticsSpec,\n    forecastSpec,"),
  ],
  [
    "schema.prisma",
    schema.replace("model User {", "model User {\n  forecasts                 ForecastTicket[]") +
      "\n" +
      read("wasp/model.prisma"),
  ],
]);
if (flag) {
  edits.set(
    "package.json",
    manifest.replace(
      '"dependencies": {',
      '"dependencies": {\n    "@primitivesystemsdev/sdk": "0.2.0",',
    ),
  );
}

// Stage all bytes first. Replacing files preserves any separately linked copies.
// Keep the originals until the last rename so ordinary write failures can roll back.
const stage = mkdtempSync(join(root, ".forecast-stage-"));
const installed = [];
let keepOriginals = false;
try {
  const stagedSource = join(stage, "forecast");
  mkdirSync(join(stagedSource, "jobs"), { recursive: true });
  for (const [file, text] of files) {
    writeFileSync(join(stagedSource, file), text, { flag: "wx" });
  }
  for (const [file, text] of edits) {
    const old = join(root, file);
    accessSync(old, constants.W_OK);
    linkSync(old, join(stage, file + ".original"));
    writeFileSync(join(stage, file), text, { flag: "wx", mode: lstatSync(old).mode & 0o777 });
  }
  for (const file of edits.keys()) {
    renameSync(join(stage, file), join(root, file));
    installed.push(file);
  }
  renameSync(stagedSource, destination);
} catch (error) {
  const failures = [];
  for (const file of installed.reverse()) {
    try {
      renameSync(join(stage, file + ".original"), join(root, file));
    } catch (failure) {
      failures.push(failure);
    }
  }
  if (failures.length) {
    keepOriginals = true;
    throw new AggregateError([error, ...failures], `Restore remaining originals from ${stage}`);
  }
  throw error;
} finally {
  if (!keepOriginals) rmSync(stage, { recursive: true, force: true });
}
console.log("Added /admin/forecast. Review the diff, install and migrate before starting Wasp.");
