// Offline only. Turn a verified 200-row sample from the npm or Python client into JSON.
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { parseJobInput } from "./check-job-input.mjs";

function read(path, limit) {
  if (!lstatSync(path).isFile()) throw new Error();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) throw new Error();
    const bytes = Buffer.alloc(stat.size + 1);
    if (readSync(fd, bytes) !== stat.size) throw new Error();
    return bytes.subarray(0, stat.size);
  } finally {
    closeSync(fd);
  }
}

function checkReceipt(bytes, csv) {
  const r = parseJobInput(bytes);
  const timing = (ms, max = Number.MAX_SAFE_INTEGER) =>
    Number.isSafeInteger(ms) && ms >= 0 && ms <= max;
  if (![401, 403, 404, 410].includes(r.anonymousStatus) || !timing(r.elapsedMs))
    throw new Error();
  const expected = {
    rows: 200, attempts: [42, 0], replayMatched: true, writes: 1,
    bytes: csv.length, sha256: createHash("sha256").update(csv).digest("hex"),
    anonymousStatus: r.anonymousStatus, costMicroUsd: 0, elapsedMs: r.elapsedMs,
    deletionRequested: true, tokenRevoked: true,
  };
  if (r.backend === "fixture") expected.backend = "fixture";
  for (const key of ["queueMs", "executionMs"]) {
    if (timing(r[key], 1e9)) expected[key] = r[key];
  }
  if (!isDeepStrictEqual(r, expected)) throw new Error();
  return r.backend === "fixture" ? "fixture receipt matches" : "receipt fields match";
}

const args = process.argv.slice(2);
const [csvPath, receiptPath] = args;
let problem = "Usage: node sample-totals.mjs report.csv [receipt.json]";
try {
  if (!csvPath || args.length > 2 || args.some(s => !s || s.startsWith("-")))
    throw new Error();
  // As in hosted-export.mjs, check all the rows independently of the supplied digest.
  const totals = Array.from({ length: 200 }, (_, i) => (i + 1) * 10);
  const sample = Buffer.from("id,total\n" + totals.map((n, i) => (i + 1) + "," + n + "\n").join(""));
  problem = "Could not verify the original 200-row sample CSV.";
  const csv = read(csvPath, sample.length);
  if (!csv.equals(sample)) throw new Error();
  problem = "Could not verify the sample receipt against this CSV.";
  const status = receiptPath ? checkReceipt(read(receiptPath, 65536), csv) : "no receipt checked";
  console.error("200 sample rows match, " + csv.length + " bytes, " + status + ".");
  console.log(JSON.stringify(totals));
} catch {
  console.error(problem);
  process.exitCode = 1;
}
