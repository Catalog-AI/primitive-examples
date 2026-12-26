// Build an offline page with the exact decision function the MCP tool uses.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");
const view = read("viewer.mjs");
const imports = 'import { choose } from "../../examples/worker-planner/placement.mjs";\n';
if (!view.startsWith(imports)) throw new Error("Check the viewer imports.");
const model = read("../../examples/worker-planner/placement.mjs").replace(/^export function /gm, "function ");
const code = [model, view.slice(imports.length)].join("\n");
const css = read("chooser.css");
if (/<\/script/i.test(code) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");
const page = read("index.template.html")
  .replace("SCRIPT_HASH", () => hash(code))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => code);
process.stdout.write(page);
