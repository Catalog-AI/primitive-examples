// Build one local file. All controls work without a network connection.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { revision } from "./commands.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const hash = text => createHash("sha256").update(text).digest("base64");
const view = read("viewer.mjs");
const imports = 'import { choose, clients, guides, revision } from "./commands.mjs";\n';
if (!view.startsWith(imports)) throw new Error("Check the viewer imports.");
const model = read("commands.mjs").replace(/^export /gm, "");
const code = ['"use strict";', model, view.slice(imports.length)].join("\n");
const css = read("skills.css");
if (/<\/script/i.test(code) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Expected a full revision.");
const page = read("index.template.html")
  .replaceAll("RELEASE_REV", revision)
  .replaceAll("SHORT_REV", revision.slice(0, 8))
  .replace("SCRIPT_HASH", () => hash(code))
  .replace("STYLE_HASH", () => hash(css))
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => code);
process.stdout.write(page);
