import { fileURLToPath } from "node:url";

// Register Nitro imports only. Installing the module creates no routes or jobs.
export default function firstWorker(_options, nuxt) {
  nuxt.hook("nitro:config", config => {
    if (config.imports === false || config.imports?.autoImport === false) return;
    config.imports ??= {};
    const imports = config.imports.imports ??= [];
    const from = fileURLToPath(new URL("./server.js", import.meta.url));
    for (const name of ["requestFirstExport", "readFirstExport"]) {
      imports.push({ name, from });
    }
  });
}
