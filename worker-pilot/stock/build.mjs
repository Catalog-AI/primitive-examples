// Bundle a single file that can also run from a local disk.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");
const imports = 'import { simulate, evaluate } from "./demand.mjs";\nimport { drawDemand } from "./chart.mjs";\n';
const view = read("viewer.mjs");
if (!view.startsWith(imports)) throw new Error("Check the viewer imports.");

const lib = file => read(file).replace(/^export /gm, "");
const script = lib("demand.mjs") + "\n" + lib("chart.mjs") + view.slice(imports.length);
const css = read("stock.css");
if (/<\/script/i.test(script) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");

const page = read("index.template.html")
  .replace("SCRIPT_HASH", () => hash(script))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => script);
process.stdout.write(page);
