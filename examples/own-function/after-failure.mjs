// For one approved request use node first-job/worker.mjs work-next --id good-2.
// For several, copy this file beside first-job/ and stop all workers on that queue.
// Use Node 24.20+ on 24.x with a trusted, quiet function you can safely repeat.
//
//   node after-failure.mjs bad-1
//   node after-failure.mjs bad-1 --run good-2 good-4
//
// Confirm the failed ID from the original error. A pending ID alone cannot show
// why it is waiting or who approved it. Review each selected ID in your app.
// Only select independent work that can finish out of order. The first ID stays
// pending. Restarting serve will try it again.
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const valid = id => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id);

// Use the generated CLI, one child at a time. Only accept its compact JSON line.
// Each 30-second limit covers startup and kills only that direct child.
function call(...args) {
  const child = spawnSync(process.execPath, ["first-job/worker.mjs", ...args], {
    cwd: import.meta.dirname, env: {}, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 8192,
  });
  if (child.error || child.status !== 0) return null;
  try {
    const value = JSON.parse(child.stdout);
    return child.stdout === JSON.stringify(value) + "\n" ? value : null;
  } catch {
    return null;
  }
}

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

function main([blocked, flag, ...selected]) {
  if (process.cwd() !== import.meta.dirname || !valid(blocked) ||
      (flag !== undefined && (flag !== "--run" || !selected.length || selected.length > 19))) {
    return stop("From the app root use node after-failure.mjs FIRST_ID [--run ID ...]");
  }

  // The first page includes the blocker and at most 19 later requests.
  const page = call("pending");
  if (!Array.isArray(page?.ids) || page.ids.length > 20 || !page.ids.every(valid) ||
      typeof page.more !== "boolean" || page.ids[0] !== blocked) {
    return stop("Could not confirm the first pending ID. Nothing ran.");
  }
  const waiting = page.ids.slice(1);
  if (!flag) {
    console.log(JSON.stringify({ blocked, waiting, more: page.more }));
    return;
  }

  // Check every approval before running any. New arrivals never extend this list.
  if (!isDeepStrictEqual(selected, waiting.filter(id => selected.includes(id)))) {
    return stop("Select distinct waiting IDs in the order shown. Review the list again. Nothing ran.");
  }
  for (const id of selected) {
    const reply = call("work-next", "--id", id);
    if (reply?.id !== id || reply.status !== "succeeded" || !isDeepStrictEqual(reply, call("status", id))) {
      return stop(`Stopped at ${id}. Check node first-job/worker.mjs status ${id} before retrying.`);
    }
    console.log(`verified ${id}`);
  }
}

if (import.meta.main) main(process.argv.slice(2));
