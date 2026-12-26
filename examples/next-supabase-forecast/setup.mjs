// Node 24.24+. Read two local checkouts. No network, package manager or SQL.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [appPath, sdkPath] = process.argv.slice(2);
if (!appPath || !sdkPath) throw new Error("Usage: node setup.mjs APP_ROOT TYPESCRIPT_SDK_ROOT");
const app = realpathSync(appPath);
const sdk = realpathSync(sdkPath);
const source = dirname(fileURLToPath(import.meta.url));
const stat = path => lstatSync(path, { throwIfNoEntry: false });
if (!stat(join(app, "lib/supabase/server.ts"))?.isFile() || !stat(join(app, "app"))?.isDirectory())
  throw new Error("Expected the root of a with-supabase App Router project");

// Git blob IDs from primitivesystemsdev/typescript-sdk at fc89986f7a673adbba8b2076a2131806273d8d9f
const pins = {
  "LICENSE": "58b36954bb44092b35260d826773ebd8ffc0c284",
  "examples/forecast/jobs/demand.ts": "140efd965006f0914240bcb97d83179aa847926b",
  "examples/forecast/jobs/package.json": "e986b24bbae58b2e6d308a8186e3347e92314fe4",
  "examples/forecast/input.json": "a0d8b3cc9b51874f085ad8eaff9acfbd036f344f",
  "examples/forecast-next.mts": "ead133ba480cb29908aad9f2f87bdb40e39957d3",
  "examples/forecast-proposal.mts": "19dc09fe9be1d6ffd0d98f39db9938d3acc075d7",
  "examples/forecast-status.mts": "82f13d1ede7b28f340c5409a9b71e996c8d0a1d9",
  "examples/forecast-submit.mts": "0d77b52b131d777d06023bcd782aa7196145e296",
  "examples/forecast-store.mts": "c650181ef085af1a3c831de2cdbe5e025a6aee63",
  "examples/forecast-store.sql": "545210da4dd5a5b45f9c412fa004d02ede6a2b78"
};
const template = [
  "lib/primitive-forecast/routes.mts",
  "lib/primitive-forecast/server.ts",
  "app/api/forecasts/route.ts",
  "app/api/forecasts/[id]/approve/route.ts",
  "app/api/forecasts/[id]/route.ts",
  "app/forecasts/page.tsx",
  "app/forecasts/[id]/page.tsx",
  "lib/primitive-forecast/routes.test.mts"
];
const output = new Map();
for (const [relative, expected] of Object.entries(pins)) {
  const bytes = readFileSync(join(sdk, relative));
  const actual = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
  if (actual !== expected) throw new Error("Expected pinned SDK bytes for " + relative);
  output.set("lib/primitive-forecast/sdk/" + relative.replace(/^examples\//, ""), bytes);
}
for (const relative of template) {
  const file = relative.replace("/[id]/", "/by-id/");
  output.set(relative, readFileSync(join(source, "overlay", file)));
}

for (const parent of ["app", "app/api", "lib"]) {
  const info = stat(join(app, parent));
  if (info && !info.isDirectory()) throw new Error("Unexpected path or symlink " + parent);
}
for (const root of ["app/forecasts", "app/api/forecasts", "lib/primitive-forecast"]) {
  if (stat(join(app, root))) throw new Error("Refusing to overwrite " + root);
}
for (const [relative, bytes] of output) {
  const destination = join(app, relative);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes, { flag: "wx" });
}
console.log("Added", output.size, "files under app/forecasts, app/api/forecasts and lib/primitive-forecast.");
