// Produce a single file. No browser connections or external scripts are needed.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");

const view = read("viewer.mjs");
const imports = 'import { timeline } from "./timing.mjs";\n';
if (!view.startsWith(imports)) throw new Error("Check the viewer imports.");
const model = read("timing.mjs").replace(/^export /gm, "");
const script = model + view.slice(imports.length);
const css = read("accepted.css");
if (/<\/script/i.test(script) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");

const page = read("index.template.html")
  .replace("SCRIPT_HASH", () => hash(script))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => script);
process.stdout.write(page);
