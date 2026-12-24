// Build a single offline HTML file with just the queue model and the guide.
// Run with node worker-pilot/guide/build.mjs and redirect to a new file.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");
const view = read("viewer.mjs");
const imports = 'import { parseTrace, replay } from "../replay.mjs";\nimport { demoTrace } from "../scenarios.mjs";\n';
if (!view.startsWith(imports)) throw new Error("Check the guide's local imports.");
const code = [
  read("../replay.mjs").replace(/^export function /gm, "function "),
  read("../scenarios.mjs").replace(/^export const /gm, "const "),
  view.slice(imports.length)
].join("\n");
const css = read("guide.css");
if (/<\/script/i.test(code) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");
const page = read("index.template.html")
  .replace("SCRIPT_HASH", () => hash(code))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => code);
process.stdout.write(page);
