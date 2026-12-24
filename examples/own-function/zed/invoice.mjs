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

function worker(args, input, quiet = false) {
  const { status } = spawnSync(process.execPath, [join(job, "worker.mjs"), ...args], {
    cwd: dir, env: {}, input, stdio: ["pipe", quiet ? "ignore" : "inherit", "inherit"],
  });
  if (status === null) stop("The worker stopped. Check the saved ID before retrying.");
  if (status !== 0) process.exit(status);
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
  if (!queue && ["read-saved", "run-saved", "summary"].includes(action)) {
    stop("No queue here yet. Choose Save first.");
  }
  if (action === "read-saved") {
    worker(["result", id]);
  } else if (action === "summary") {
    worker(["summary"]);
  } else {
    const sample = join(dir, "sample.json");
    const info = lstatSync(sample);
    if (!info.isFile() || info.size > 262144) stop("Use a regular sample.json up to 256 KiB.");
    const input = readFileSync(sample);
    if (action === "preview") worker(["preview"], input);
    else if (action === "save") worker(["request", id], input);
    else if (action === "run-saved") {
      // Require a saved ID first. Replaying request checks the exact input and job definition.
      worker(["status", id], undefined, true);
      worker(["request", id], input, true);
      worker(["work-next", "--id", id]);
    } else stop("Choose preview, save, run-saved, read-saved or summary.");
  }
} catch {
  stop("Check the saved report, sample and generated first-job files in this invoice project.");
}
