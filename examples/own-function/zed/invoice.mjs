// Install beside .zed/tasks.json. Only use with a trusted, generated invoice project.
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

const id = "zed-invoice";
const file = process.env.ZED_FILE ?? "";
const dir = dirname(file);
const root = dirname(import.meta.dirname);
const job = join(dir, "first-job");

function stop(message) {
  console.error(message);
  process.exit(1);
}

function worker(args, input) {
  const { status } = spawnSync(process.execPath, [join(job, "worker.mjs"), ...args], {
    cwd: dir, env: {}, input, stdio: ["pipe", "inherit", "inherit"],
  });
  if (status === null) stop("The worker stopped. Check the saved ID before retrying.");
  if (status !== 0) {
    if (args[0] === "confirm" || args[0].endsWith("-checked")) {
      console.error("Stopped. Check the folder above and the original sample.json. Keep this queue. Don't use Save to recover.");
    }
    process.exit(status);
  }
}

try {
  // Zed passes paths as environment variables. Never put a file name in a shell command.
  if (process.env.ZED_WORKTREE_ROOT !== root || !file.startsWith(root + sep) ||
      process.env.ZED_RELATIVE_DIR !== (relative(root, dir) || ".") ||
      basename(dir) !== "invoice-worker" || basename(file) !== "report.mts" ||
      realpathSync(file) !== file || !lstatSync(file).isFile()) {
    stop("Open invoice-worker/report.mts in this worktree and spawn a fresh task.");
  }
  const manifest = join(job, "job.json");
  const queue = lstatSync(join(job, "requests.sqlite"), { throwIfNoEntry: false });
  if (!lstatSync(job).isDirectory() || !lstatSync(join(job, "worker.mjs")).isFile() ||
      !lstatSync(manifest).isFile() || (queue && !queue.isFile()) ||
      JSON.parse(readFileSync(manifest, "utf8")).spec !== "./report.mts#buildReport") {
    stop("Check the generated first-job folder and its binding to report.mts#buildReport.");
  }
  console.error("Invoice folder", dir);
  const action = process.argv[2];
  if (!queue && ["confirm", "read-saved", "run-saved", "summary"].includes(action)) {
    stop("No queue in this folder. If you already saved, open report.mts in the original app and worktree. Don't use Save to recover.");
  }
  if (action === "summary") {
    worker(["summary"]);
  } else {
    const sample = join(dir, "sample.json");
    const info = lstatSync(sample);
    if (!info.isFile() || info.size > 262144) stop("Use a regular sample.json up to 256 KiB.");
    const input = readFileSync(sample);
    if (action === "preview") worker(["preview"], input);
    else if (action === "save") worker(["request", id], input);
    // These commands compare the ID, raw bytes and job definition. They never submit work.
    // Confirm only reads. A conflict is a finished comparison and exits with code 0.
    // Use stdin because older workers don't support --input-file.
    else if (action === "confirm") worker(["confirm", id], input);
    else if (action === "run-saved") worker(["work-checked", id], input);
    else if (action === "read-saved") worker(["result-checked", id], input);
    else stop("Choose preview, save, confirm, run-saved, read-saved or summary.");
  }
} catch {
  stop("Check the saved report, sample and generated first-job files in this invoice project.");
}
