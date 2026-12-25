// Build a self-contained stdio server and a separate sandboxed chart. No CDN.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const read = file => readFile(new URL(file, import.meta.url), "utf8");
const hash = text => createHash("sha256").update(text).digest("base64");
const files = new Map();
const dependencies = new Set();

async function compile(entry, platform) {
  const node = platform === "node";
  const result = await build({
    absWorkingDir: import.meta.dirname, entryPoints: [entry], bundle: true,
    platform, target: node ? "node22" : "es2022", format: node ? "esm" : "iife",
    banner: node ? { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } : {},
    // The view SDK logs incoming tool arguments at debug level by default.
    drop: node ? [] : ["console"],
    metafile: true, write: false, minify: true, legalComments: "inline",
    charset: "utf8", logLevel: "error",
  });
  if (result.outputFiles.length !== 1) throw new Error("Expected one bundle.");
  for (const path of Object.keys(result.metafile.inputs)) {
    const pkg = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (pkg) dependencies.add(pkg[1]);
  }
  return result.outputFiles[0].text;
}

const script = await compile("app.mjs", "browser");
const css = (await read("view.css")).replaceAll("\r\n", "\n");
if (/<\/script/i.test(script) || /<\/style/i.test(css)) throw new Error("Unexpected closing tag.");
const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'sha256-${hash(css)}'; script-src 'sha256-${hash(script)}'`;
const html = (await read("view.html"))
  .replace("<!-- STYLES -->", () => `<meta http-equiv="Content-Security-Policy" content="${policy}">\n  <style>${css}</style>`)
  .replace("<!-- SCRIPT -->", () => `<script>${script}</script>`);
files.set("comparison.html", html);
files.set("server.mjs", await compile("server.mjs", "node"));
files.set("manifest.json", await read("manifest.json"));
files.set("LICENSE", await read("../../LICENSE"));

// Carry the copyright notices of all packages used by either bundle.
const licenses = [];
for (const folder of [...dependencies].sort()) {
  const { name, version } = JSON.parse(await read(`./${folder}/package.json`));
  const entries = await readdir(new URL(`./${folder}/`, import.meta.url));
  const file = entries.find(entry => /^licen[sc]e(?:\.md|\.txt)?$/i.test(entry));
  if (!file) throw new Error(`Missing license for ${name}.`);
  const license = await read(`./${folder}/${file}`);
  licenses.push(`${name} ${version}\n\n${license.trim()}`);
}
files.set("THIRD-PARTY-NOTICES.txt", licenses.join("\n\n") + "\n");

const dest = new URL("./dist/", import.meta.url);
await mkdir(dest, { recursive: true });
for (const [name, data] of files) {
  await writeFile(new URL(name, dest), data);
  console.log(`${name} (${Buffer.byteLength(data)} bytes)`);
}
