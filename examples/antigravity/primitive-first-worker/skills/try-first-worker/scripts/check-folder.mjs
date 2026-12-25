// A local comparison for the generated invoice example. No writes, imports of
// project code or SQLite access. Run from the directory containing invoice-worker.
import { hash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

function stop(message) {
  console.error(message);
  process.exit(1);
}

const [mode, original, ...extra] = process.argv.slice(2);
if (extra.length || !(mode === "remember" && original === undefined ||
    ["empty", "saved"].includes(mode) && /^[a-f0-9]{64}$/.test(original))) {
  stop("Use remember before saving, then empty CODE or saved CODE with the original folder code.");
}

const dir = "invoice-worker";
const job = join(dir, "first-job");
const inspect = name => lstatSync(join(job, name), { throwIfNoEntry: false });

function read(path) {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > 262144) stop("Expected a regular generated file up to 256 KiB.");
  return readFileSync(path);
}

try {
  if (!lstatSync(dir).isDirectory()) stop("Expected the original invoice-worker directory.");
  const folder = lstatSync(job, { bigint: true });
  if (!folder.isDirectory() || inspect("state")) {
    stop("Use the original generated invoice directories without links or separate state.");
  }
  const sample = read(join(dir, "sample.json"));
  const report = read(join(dir, "report.mts"));
  const spec = read(join(job, "job.json"));
  const config = JSON.parse(spec);
  if (!sample.equals(Buffer.from("[50, 75, 125]\n")) ||
      config.spec !== "./report.mts#buildReport" || config.sha256 !== hash("sha256", report) ||
      config.state !== undefined || config.queue !== undefined) {
    stop("Check the original sample, report and job definition. Keep the saved queue.");
  }

  // Two worktrees can have identical files and job IDs. Include the actual
  // directory as well as the reviewed files, even before requests.sqlite exists.
  const files = [sample, report, spec, read(join(job, "worker.mjs")), read(join(job, "check-job-input.mjs"))];
  const code = hash("sha256", JSON.stringify([
    realpathSync(job), String(folder.dev), String(folder.ino),
    ...files.map(file => hash("sha256", file)),
  ]));
  if (mode !== "remember" && original !== code) {
    stop("Different folder or changed files. Return to the original conversation and workspace.");
  }

  if (["-journal", "-wal", "-shm"].some(suffix => inspect("requests.sqlite" + suffix))) {
    stop("The queue has SQLite side files. Stop and inspect the original worker. Keep all files.");
  }
  const queue = inspect("requests.sqlite");
  if (mode === "saved") {
    if (!queue?.isFile() || queue.nlink !== 1 || queue.size === 0) {
      stop("Expected a single regular saved queue file. Do not submit again.");
    }
  } else if (queue) {
    stop("A queue already exists. Keep it and check the original save.");
  }
  if (mode === "remember") console.log(code);
} catch {
  stop("Could not check the generated invoice. Return to the original folder and keep all files.");
}
