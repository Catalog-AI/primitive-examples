// Compare the two saved response bodies. This runs after the API stops.
import { hash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

const sample = {
  month: "2026-11",
  rows: 100_000,
  bytes: 2_377_880,
  sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
};

function check([receiptPath, csvPath, ...extra]) {
  if (!receiptPath || !csvPath || extra.length) {
    return "Usage: node postman/verify.mjs RECEIPT.json EXPORT.csv";
  }

  const meta = lstatSync(receiptPath);
  if (!meta.isFile() || meta.size > 4096) return "Save only the JSON response body.";
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  if (receipt?.month !== sample.month) return "Check the original month, key and queue.";
  if (receipt.status === "pending") return "Still pending. Finish the saved request and check again.";
  if (receipt.status !== "succeeded" || receipt.bytes !== sample.bytes ||
      receipt.rows !== sample.rows || receipt.sha256 !== sample.sha256) {
    return "The receipt doesn't match the November demo. Check the original export.";
  }

  const file = lstatSync(csvPath);
  if (!file.isFile() || file.size !== receipt.bytes) return "The CSV size differs from the receipt.";
  const body = readFileSync(csvPath);
  if (body.length !== receipt.bytes || hash("sha256", body) !== receipt.sha256) {
    return "The CSV bytes differ from the receipt. Check the original download.";
  }
  console.log(JSON.stringify({ month: receipt.month, rows: receipt.rows, bytes: body.length, matches: true }));
}

try {
  const problem = check(process.argv.slice(2));
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
  }
} catch {
  console.error("Check the saved response paths and JSON. Use the original files.");
  process.exitCode = 1;
}
