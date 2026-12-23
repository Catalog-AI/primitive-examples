#!/usr/bin/env node
// Only this setup step can fetch files. It never runs the downloaded code.
import { hash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const commit = "fceeddb6c15e53de990fce3a7b160f672c4f025e";
const root = `https://raw.githubusercontent.com/rodrigozr/ProjectForecaster/${commit}/`;
const sources = {
  "LICENSE": "3f83609f57f72b7de7d59b1c575a72e2c01535b2c4893c0d73b2095fe1ef56ac",
  "src/lib/monteCarlo.ts": "06d309be8ed077637a88ad1daab2e1368822f408318cf54952124352076cc1e0",
  "src/lib/projectData.ts": "5039a3bb1ee58be30897dd0ec956a3744fdcb2e4cd2837356205e25302bb0ff0",
};

async function download(path) {
  const response = await fetch(root + path, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw Error(`Could not fetch ${path} (HTTP ${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

const [from, ...extra] = process.argv.slice(2);
if (!from || extra.length) throw Error("Use node prepare.mjs --fetch or node prepare.mjs PATH_TO_CHECKOUT");
const copies = new Map();
for (const [path, expected] of Object.entries(sources)) {
  const bytes = from === "--fetch" ? await download(path) : await readFile(join(from, path));
  if (hash("sha256", bytes) !== expected) throw Error(`Expected ${path} at ${commit}`);
  copies.set(path.split("/").at(-1), bytes);
}
// Keep the original notice in the optional bundle even when comments are stripped.
copies.set("notice.ts", `export const license = ${JSON.stringify(copies.get("LICENSE").toString())};\n`);

const engine = new URL("./jobs/engine/", import.meta.url);
await mkdir(engine, { recursive: true });
for (const [name, bytes] of copies) {
  const file = new URL(name, engine);
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST" || !(await readFile(file)).equals(Buffer.from(bytes))) throw error;
  }
}
console.log("Verified ProjectForecaster", commit);
