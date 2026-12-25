// Run beside first-job/ or first-job-NAME/. Each call owns one direct child.
// Only run trusted, pure functions that do not start other processes.
// --init --from also copies this file to _serve.mjs for worker.mjs serve.
import { spawn } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

// Match the exact stdout of the generated work-next command, including its one
// newline. Extra output might be private. Do not print it or retry the call.
const receipt = /^\{"id":"[A-Za-z0-9][A-Za-z0-9._-]{0,63}","status":"succeeded","bytes":([1-9]\d{0,5}),"sha256":"[0-9a-f]{64}"\}\n$/;
export function classify(reply) {
  if (reply === '{"status":"idle"}\n') return "idle";
  const match = receipt.exec(reply);
  return match && Number(match[1]) <= 262_144 ? "succeeded" : "malformed";
}

function runWorker(root, directory, timeoutMs, args = ["work-next"], read = classify, input) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(root, directory, "worker.mjs"), ...args], {
      cwd: root,
      env: {},
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
      // Ctrl-C goes to the foreground loop. Keep the child referenced and
      // wait for close, even on timeout or a failed attempt to stop it.
      detached: true,
    });
    let reply = "";
    let failed = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.stdout?.destroy();
      if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
        try { child.kill("SIGKILL"); } catch { /* Still wait for close. */ }
      }
    }, timeoutMs);
    child.on("error", () => {
      failed = true;
      if (child.pid === undefined) {
        clearTimeout(timer);
        child.stdout?.destroy();
        resolve("failed"); // No child started.
      }
    });
    if (child.stdin) {
      child.stdin.on("error", () => { failed = true; });
      child.stdin.end(input);
    }
    child.stdout?.on("error", () => { failed = true; });
    child.stdout?.setEncoding("utf8").on("data", chunk => {
      // Drain the pipe. Even the largest valid receipt fits in 256 characters.
      if (reply.length < 256) reply = (reply + chunk).slice(0, 256);
    });
    child.once("close", code => {
      clearTimeout(timer);
      if (timedOut) resolve("timeout");
      else resolve(failed || code !== 0 ? "failed" : read(reply));
    });
  }).catch(() => "failed"); // A synchronous spawn error can contain private paths.
}

// Both limits are optional. They only apply between calls, never during one,
// and a requested stop takes precedence.
export async function poll({
  signal, next, wait, onCompleted,
  maxJobs = Infinity, idleTimeoutMs = Infinity, now = () => performance.now(),
}) {
  let completed = 0;
  let delay = 1_000;
  let idleDeadline = Infinity; // Set by the first idle reply after a start or success.
  while (!signal.aborted) {
    if (now() >= idleDeadline) return { outcome: "idle-limit", completed };
    const outcome = await next();
    if (outcome === "idle") {
      const time = now();
      if (idleDeadline === Infinity) idleDeadline = time + idleTimeoutMs;
      const remaining = idleDeadline - time;
      if (remaining > 0) await wait(Math.min(delay, remaining));
      delay = Math.min(delay * 2, 10_000);
    } else if (outcome === "succeeded") {
      delay = 1_000;
      idleDeadline = Infinity;
      await onCompleted(++completed);
      if (completed >= maxJobs && !signal.aborted) return { outcome: "job-limit", completed };
    } else {
      return { outcome, completed };
    }
  }
  return { outcome: "stopped", completed };
}

// An installed copy has a fixed directory, so --name is an unknown option there.
function readOptions(args, installed) {
  const { values } = parseArgs({ args, options: {
    ...(installed ? {} : { name: { type: "string", multiple: true, default: [] } }),
    "timeout-ms": { type: "string", multiple: true, default: [] },
    "max-jobs": { type: "string", multiple: true, default: [] },
    "idle-timeout-ms": { type: "string", multiple: true, default: [] },
  } });
  const names = values.name ?? [];
  const limits = values["timeout-ms"];
  if (names.length > 1 || limits.length > 1) return;
  if (names.length && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(names[0])) return;
  const ms = limits[0] ?? "30000";
  if (!/^[1-9]\d{0,6}$/.test(ms) || Number(ms) > 3_600_000) return;
  const directory = installed ?? (names.length ? `first-job-${names[0]}` : "first-job");
  const options = { directory, timeoutMs: Number(ms) };
  for (const [flag, key, max] of [
    ["max-jobs", "maxJobs", 1_000_000], ["idle-timeout-ms", "idleTimeoutMs", 3_600_000],
  ]) {
    const given = values[flag];
    if (!given.length) continue; // Leave it undefined, so poll applies no limit.
    if (given.length > 1 || !/^[1-9]\d{0,6}$/.test(given[0]) || Number(given[0]) > max) return;
    options[key] = Number(given[0]);
  }
  return options;
}

// Show the path relative to the app without printing a user-supplied path
// if someone has renamed the generated folder.
function command(directory) {
  return /^first-job(?:-[a-z0-9][a-z0-9-]{0,31})?$/.test(directory)
    ? `node ${directory}/worker.mjs`
    : "node worker.mjs";
}

// This file also runs on its own beside older queues, without the input checker.
export function supportsNode(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor, patch] = version.split(".").map(Number);
  return (major === 24 && minor >= 24) ||
    (major === 26 && (minor > 15 || (minor === 15 && patch >= 1)));
}

async function main(args, installed) {
  const root = installed ? dirname(import.meta.dirname) : import.meta.dirname;
  const stop = new AbortController();
  // A closed output pipe requests a stop, without abandoning a running child.
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => stop.abort());
  const say = (stream, text) => new Promise(resolve => {
    stream.write(`${text}\n`, error => {
      if (error) stop.abort();
      resolve();
    });
  }).catch(() => stop.abort());

  let options;
  try { options = readOptions(args, installed); } catch { /* Never echo invalid arguments. */ }
  if (!options || !["darwin", "linux"].includes(process.platform) || !supportsNode(process.versions.node)) {
    process.exitCode = 2;
    const limits = "[--timeout-ms 1-3600000] [--max-jobs 1-1000000] [--idle-timeout-ms 1-3600000]";
    const usage = installed
      ? `Usage: ${command(installed)} serve ${limits}`
      : `Usage: node serve.mjs [--name LABEL] ${limits}
Use the label from --init --from FILE#EXPORT --name LABEL.`;
    return say(process.stderr, `${usage}
Needs macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x.`);
  }
  const { directory, timeoutMs, maxJobs, idleTimeoutMs } = options;
  const { signal } = stop;
  for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    process.on(name, () => {
      if (signal.aborted) return;
      stop.abort();
      say(process.stdout, `Stopping. A running calculation keeps its ${timeoutMs} ms limit.`);
    });
  }

  await say(process.stdout, "Ready. Press Ctrl-C to stop.");
  const { outcome, completed } = await poll({
    signal,
    next: () => runWorker(root, directory, timeoutMs),
    // Timers drop fractions, so round up to avoid waking just before the idle limit.
    wait: ms => sleep(Math.ceil(ms), undefined, { signal }).catch(() => {}), // Aborted while idle.
    onCompleted: n => say(process.stdout, `Completed ${n}.`),
    maxJobs,
    idleTimeoutMs,
  });
  const prefix = {
    stopped: "",
    "job-limit": "Job limit reached. ",
    "idle-limit": "Idle limit reached. ",
  }[outcome];
  if (prefix !== undefined) return say(process.stdout, `${prefix}Stopped after ${completed} completed.`);

  process.exitCode = 1;
  const reason = {
    failed: "A work-next call failed.",
    malformed: "A work-next call printed an unexpected reply.",
    timeout: `A work-next call did not finish within ${timeoutMs} ms.`,
  }[outcome];
  await say(process.stderr, `${reason} A result might already be saved.
Check the pending IDs before restarting. The oldest one runs first.
Run this from ${command(directory) === "node worker.mjs" ? "the worker directory" : "the app directory"}.
${command(directory)} pending`);
}

// Only the generated worker.mjs calls this. It always runs the worker.mjs beside
// this copy, whatever the caller's working directory.
export const serveInstalled = args => main(args, basename(import.meta.dirname));

// Run one chosen ID once, without the loop or any output. Only the installed copy
// can do this. Anything except "succeeded" might still have saved a result.
export function runSelected(id, timeoutMs) {
  return runOne(id, timeoutMs);
}

// A distinct export prevents an older supervisor from silently ignoring the input.
export async function runSelectedChecked(id, timeoutMs, input) {
  if (typeof input !== "string" || Buffer.byteLength(input) > 262_144) return { outcome: "failed" };
  return runOne(id, timeoutMs, input);
}

async function runOne(id, timeoutMs, input) {
  if (basename(import.meta.filename) !== "_serve.mjs" || !["darwin", "linux"].includes(process.platform) ||
      typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3_600_000) return { outcome: "failed" };
  let saved;
  const read = reply => {
    if (classify(reply) !== "succeeded") return "malformed"; // A chosen ID is never idle.
    const parsed = JSON.parse(reply);
    if (parsed.id !== id) return "malformed";
    saved = parsed;
    return "succeeded";
  };
  // Outlive a stop signal so the child finishes or reaches its limit.
  const hold = () => {};
  const signals = ["SIGTERM", "SIGINT", "SIGHUP"];
  for (const name of signals) process.on(name, hold);
  try {
    const args = input === undefined ? ["work-next", "--id", id] : ["work-checked", id];
    const outcome = await runWorker(dirname(import.meta.dirname), basename(import.meta.dirname),
      timeoutMs, args, read, input);
    return outcome === "succeeded" ? { outcome, receipt: saved } : { outcome };
  } finally {
    for (const name of signals) process.off(name, hold);
  }
}

// The installed copy is import-only, so it offers no way to select a queue.
if (import.meta.main && basename(import.meta.filename) !== "_serve.mjs") await main(process.argv.slice(2));
