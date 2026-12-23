import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const route = "src/routes/first-worker";
const files = ["+page.svelte", "+page.server.js", "invoice.server.js"];

export default {
  id: "first-worker",
  name: "First local worker",
  shortDescription: "Save and reopen a synthetic invoice report in SvelteKit dev.",
  options: {},
  setup({ cwd, isKit, directory, unsupported }) {
    if (!isKit || resolve(cwd, directory.kitRoutes) !== resolve(cwd, "src/routes")) {
      unsupported("Use a fresh SvelteKit app with src/routes.");
    }
  },
  run({ cwd, cancel, dependencyVersion, sv }) {
    const stat = file => lstatSync(resolve(cwd, file), { throwIfNoEntry: false });
    if (!stat("src")?.isDirectory() || !stat("src/routes")?.isDirectory() || stat(route)) {
      return cancel("Keep your existing files. This needs an unused src/routes/first-worker.");
    }
    const worker = "../invoice-worker/first-job";
    if (!stat("../invoice-worker")?.isDirectory() || !stat(worker)?.isDirectory() ||
        !stat(`${worker}/client.mjs`)?.isFile() || !stat(`${worker}/job.json`)?.isFile() ||
        JSON.parse(readFileSync(resolve(cwd, worker, "job.json"), "utf8")).spec !== "./report.mts#buildReport") {
      return cancel("Create the sibling invoice-worker with first-worker --init --example and review it first.");
    }
    if (!dependencyVersion("@types/node")) sv.devDependency("@types/node", "^24.0.0");
    for (const name of files) {
      const text = readFileSync(new URL(`./files/${name}`, import.meta.url), "utf8");
      sv.file(`${route}/${name}`, current => current ? false : text);
    }
  },
  nextSteps: () => [
    "Start the dev app on localhost. Visit /first-worker and save the request.",
    "From the app directory run node ../invoice-worker/first-job/worker.mjs work-next --id svelte-demo-1",
    "Reopen /first-worker and check the result."
  ]
};
