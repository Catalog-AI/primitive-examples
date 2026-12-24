import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [target, option, ...extra] = process.argv.slice(2);
if (!target || target.startsWith("-") || (option !== undefined && option !== "--with-submit") || extra.length) {
  throw Error("Usage: node stage.mjs <new-function-directory> [--with-submit]");
}

// Preserve the handler's relative imports without touching a project's shared files.
const files = [
  "examples/edge-inventory/report.mjs",
  "examples/assemble-forecast.mjs",
  "jobs/inventory-batch.json",
].map(path => [path, readFileSync(new URL("../../" + path, import.meta.url))]);

mkdirSync(target, { mode: 0o700 }); // Never merge into an existing function.
for (const [path, bytes] of files) {
  const file = join(target, path);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
}

const submit = option === "--with-submit" ? 'Deno.env.get("INVENTORY_JOBS_SUBMIT")' : "undefined";
writeFileSync(join(target, "index.ts"), `import { withSupabase } from "npm:@supabase/server@1";
import { createInventoryHandler } from "./examples/edge-inventory/report.mjs";

export default {
  fetch: createInventoryHandler(withSupabase, {
    send: fetch,
    readToken: Deno.env.get("INVENTORY_JOBS_READ"),
    submitToken: ${submit},
  }),
};
`, { flag: "wx", mode: 0o600 });
