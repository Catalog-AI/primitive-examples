// Build one self-contained HTML document on stdout, including the inline content hashes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");
const view = read("viewer.mjs");
const imports = 'import { exportCsv, replayCrash } from "./retry.mjs";\n';
if (!view.startsWith(imports)) throw new Error("Check the viewer imports.");
const model = read("retry.mjs").replace(/^export function /gm, "function ");
const code = ['"use strict";', model, view.slice(imports.length)].join("\n");
const css = read("retry.css");
if (/<\/script/i.test(code) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");
// Keep the raw bytes. The download and its digest must match the source file exactly.
const python = readFileSync(new URL("../../python/free_export.py", import.meta.url));
const template = read("index.template.html");
for (const name of ["SCRIPT_HASH", "STYLE_HASH", "/* STYLES */", "/* SCRIPT */", "PYTHON_BASE64", "PYTHON_SHA256"]) {
  if (template.split(name).length !== 2) throw new Error(`Expected exactly one ${name} placeholder.`);
}
// When updating the client, review the pinned source and update its digest together.
const pythonHash = createHash("sha256").update(python).digest("hex");
if (pythonHash !== "5d74b1c4026f327b0dde9dd799dba72bad411e997b5c01ee29d6204d938fe61e") {
  throw new Error("Update the Python review link and checksum for this download.");
}
const pins = template.match(/\/blob\/[0-9a-f]{40}\/python\/free_export\.py"/g);
if (pins?.length !== 1) throw new Error("Expected exactly one pinned Python source link.");
const page = template
  .replace("PYTHON_BASE64", () => python.toString("base64"))
  .replace("PYTHON_SHA256", () => pythonHash)
  .replace("SCRIPT_HASH", () => hash(code))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => code);
process.stdout.write(page);
