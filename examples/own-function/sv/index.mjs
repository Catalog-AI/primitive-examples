import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { workerState } from "./files/invoice.server.js";

const route = "src/routes/first-worker";
const files = ["+page.svelte", "+page.server.js", "invoice.server.js"];

export default {
  id: "first-worker",
  name: "First local worker",
  shortDescription: "Save and reopen a synthetic invoice report in SvelteKit dev.",
  options: {},
  setup({ cwd, isKit, directory, dependencyVersion, unsupported }) {
    if (!isKit || !dependencyVersion("@sveltejs/kit")?.startsWith("3.") ||
        resolve(cwd, directory.kitRoutes) !== resolve(cwd, "src/routes")) {
      unsupported("Use a fresh SvelteKit 3 app with src/routes.");
    }
  },
  run({ cwd, cancel, dependencyVersion, sv }) {
    const stat = file => lstatSync(resolve(cwd, file), { throwIfNoEntry: false });
    if (!stat("src")?.isDirectory() || !stat("src/routes")?.isDirectory() || stat(route)) {
      return cancel("Keep your existing files. This needs an unused src/routes/first-worker.");
    }
    if (workerState(cwd) === "incompatible") {
      return cancel("Keep the existing invoice-worker. Try a fresh app in its own private folder.");
    }
    if (!dependencyVersion("@types/node")) sv.devDependency("@types/node", "^24.0.0");
    for (const name of files) {
      const text = readFileSync(new URL(`./files/${name}`, import.meta.url), "utf8");
      sv.file(`${route}/${name}`, current => current ? false : text);
    }
  },
  nextSteps: () => [
    "Use Node 24.24+ on 24.x. Start the dev app on localhost and open /first-worker.",
    "Follow the setup on that page, review the sample and save one request.",
    "From the app directory run node ../invoice-worker/first-job/worker.mjs work-next --id svelte-demo-1",
    "Reopen /first-worker and check the result."
  ]
};
