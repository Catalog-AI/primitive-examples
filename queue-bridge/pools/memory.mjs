import { closeSync, openSync, readFileSync } from "node:fs";

function bytes(text, field) {
  const match = text.match(new RegExp("^" + field + ":[ \\t]+(\\d+)[ \\t]+kB$", "m"));
  return match ? Number(match[1]) * 1024 : null;
}

function sample(pid, text) {
  const clean = bytes(text, "Private_Clean");
  const dirty = bytes(text, "Private_Dirty");
  return {
    pid,
    rssBytes: bytes(text, "Rss") ?? (pid === process.pid ? process.memoryUsage.rss() : null),
    pssBytes: bytes(text, "Pss"),
    privateBytes: clean === null || dirty === null ? null : clean + dirty,
  };
}

function checkChild(pid) {
  // Only children forked by this process's main thread are eligible.
  const children = readFileSync("/proc/self/task/" + process.pid + "/children", "ascii");
  if (!children.trim().split(/\s+/).includes(String(pid))) {
    throw Error("Expected a live direct child of the main thread");
  }
}

function rollup(pid) {
  const self = pid === process.pid;
  if (!self) checkChild(pid);
  let fd;
  try {
    fd = openSync("/proc/" + (self ? "self" : pid) + "/smaps_rollup", "r");
    // Recheck after pinning the file so PID reuse cannot redirect the read.
    if (!self) checkChild(pid);
    return readFileSync(fd, "ascii");
  } catch (error) {
    if (!["EACCES", "EPERM", "ENOENT", "ESRCH"].includes(error.code)) throw error;
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (!self) checkChild(pid);
  }
}

/**
 * Synchronous Linux snapshot of this Node process and one optional known
 * direct child. Omit childPid for threads, which already share process RSS.
 * Returns { parent, child }, each { pid, rssBytes, pssBytes, privateBytes },
 * or child: null when omitted. Missing metrics are null. Private means clean
 * plus dirty pages. Summed RSS double-counts shared pages. Sample outside
 * timed work with a stable child. An invalid or unverifiable PID throws.
 */
export function snapshot(childPid = null) {
  if (childPid !== null &&
      (!Number.isSafeInteger(childPid) || childPid <= 0 || childPid === process.pid)) {
    throw TypeError("Expected a positive child PID distinct from this process");
  }
  return {
    parent: sample(process.pid, rollup(process.pid)),
    child: childPid === null ? null : sample(childPid, rollup(childPid)),
  };
}
