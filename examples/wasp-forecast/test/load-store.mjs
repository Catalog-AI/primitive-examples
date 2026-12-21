import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Load the exact files installed by apply.mjs. The app's bundler resolves
// these relative imports to .ts. Node 24 needs the extension during this test.
export async function loadStore(app) {
  const root = pathToFileURL(join(app, "src/forecast") + "/");
  const resolveForecast = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.startsWith(root.href) &&
          ["./local", "./hosted", "./jobs/model", "./jobs/model.js"].includes(specifier)) {
        specifier = specifier.replace(/\.js$/, "") + ".ts";
      }
      return next(specifier, context);
    },
  });
  try {
    return await import(new URL("store.ts", root));
  } finally {
    resolveForecast.deregister();
  }
}
