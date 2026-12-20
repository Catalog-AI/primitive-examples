// One local price comparison. No account, dependency install or network.
import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  openSync,
  readSync,
  fstatSync,
  mkdirSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
  lstatSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { join } from "node:path";
import {
  AuditError,
  currencies,
  maxFileBytes,
  preparePriceJob,
  pricesCsv,
  reviewCsv,
} from "../jobs/lib/price-audit.ts";

const usage = `Compare base prices by exact SKU in two local snapshots.

  node examples/price-audit.mjs --demo
  node examples/price-audit.mjs --catalog catalog.csv --feed offers.tsv --currency USD [--out NEW_DIRECTORY] [--strict]

CSV or TSV with sku and price_cents or price. Also accepts Variant SKU
and Variant Price, or flat JSONL with sku and price_cents. Unlabeled
prices use --currency (${currencies.join(", ")}). One market per check.
At most 16 MiB and 100,000 rows per file. Output is a JSON summary.
No files are written unless you request a new private directory with --out.
--strict exits 3 for review items or 1 for differences. Input errors exit 2.
--write-job-input with --out saves only matched SKUs, prices in cents and currency.
It requires full coverage and at most 262,144 bytes of JSON.
--plan-batch previews the number and size of prepared-prices runs instead.
It requires full coverage. No part files, uploads or job launches.`;

const example = {
  catalog:
    "Variant SKU,Variant Price\nMUG-01,14.00\nMUG-02,18.95\nMUG-03,21.50\n",
  feed: "sku\tprice\nMUG-02\t19.95 USD\nMUG-01\t14.00 USD\nMUG-03\t21.50 USD\n",
  currency: "USD",
};

function read(path, side) {
  let fd;
  try {
    if (!lstatSync(path).isFile())
      throw new AuditError("file", "Use a regular file.", side);
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile())
      throw new AuditError("file", "Use a regular file.", side);
    if (stat.size > maxFileBytes)
      throw new AuditError("size", "Keep each file at or below 16 MiB.", side);
    const data = Buffer.alloc(Number(stat.size) + 1);
    let n = 0;
    for (; n < data.length;) {
      const count = readSync(fd, data, n, data.length - n, null);
      if (!count) break;
      n += count;
    }
    const after = fstatSync(fd, { bigint: true });
    if (
      BigInt(n) !== stat.size ||
      stat.mtimeNs !== after.mtimeNs ||
      stat.ctimeNs !== after.ctimeNs
    )
      throw new AuditError(
        "changed",
        "The file changed. Use a stable copy and rerun.",
        side,
      );
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        data.subarray(0, n),
      );
    } catch {
      throw new AuditError("encoding", "Use a UTF-8 file.", side);
    }
  } catch (e) {
    if (e instanceof AuditError) throw e;
    throw new AuditError(
      "file",
      "Could not read a regular local file. Check permissions.",
      side,
    );
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function save(directory, files) {
  try {
    mkdirSync(directory, { mode: 0o700 });
  } catch {
    throw new AuditError(
      "directory",
      "Choose a new output directory inside a writable folder.",
    );
  }
  const saved = [];
  try {
    for (const [name, data] of Object.entries(files)) {
      const file = join(directory, name);
      const fd = openSync(file, "wx", 0o600);
      saved.push(file);
      try {
        writeFileSync(fd, data);
      } finally {
        closeSync(fd);
      }
    }
  } catch {
    // Only the files we created in the fresh private directory are in scope.
    try {
      for (const path of saved) unlinkSync(path);
      rmdirSync(directory);
    } catch {
      throw new AuditError(
        "partial",
        "Write interrupted. Inspect the private directory for partial files.",
      );
    }
    throw new AuditError(
      "write",
      "Could not write the report. Check free space and permissions.",
    );
  }
}

async function main() {
  let args;
  try {
    const options = Object.fromEntries(
      ["catalog", "feed", "currency", "out"].map((k) => [
        k,
        { type: "string" },
      ]),
    );
    for (const k of ["demo", "strict", "write-job-input", "plan-batch", "help"])
      options[k] = { type: "boolean" };
    const { values, tokens } = parseArgs({ options, tokens: true });
    if (new Set(tokens.map((t) => t.name)).size !== tokens.length)
      throw Error();
    args = values;
  } catch {
    throw new AuditError(
      "usage",
      "Check the arguments with --help. Use each option once.",
    );
  }
  if (args.help) {
    console.log(usage);
    return;
  }
  const {
    demo,
    catalog,
    feed,
    currency,
    out,
    strict,
    "write-job-input": write,
    "plan-batch": batch,
  } = args;
  if (
    (demo
      ? [catalog, feed, currency].some((x) => x !== undefined)
      : !catalog || !feed || !currencies.includes(currency)) ||
    out === "" ||
    (write && (!out || batch))
  )
    throw new AuditError(
      "usage",
      "Use --demo or specify both files and a supported --currency. See --help.",
    );
  const input = demo
    ? example
    : { catalog: read(catalog, "catalog"), feed: read(feed, "feed"), currency };
  const { summary, changes, review, job, inputJson } = preparePriceJob(input);
  const report = pricesCsv(changes);
  const sha256 = createHash("sha256").update(report).digest("hex");
  const result = {
    ...summary,
    reportBytes: Buffer.byteLength(report),
    reportSha256: sha256,
    job,
  };
  if (batch) {
    const { planPrices } = await import("./price-batch.mjs");
    result.batch = planPrices(input).review;
  }
  if (write && inputJson === null)
    throw new AuditError(
      "job_input",
      "Keep this comparison local. Resolve review items and check JSON size without --write-job-input.",
    );
  const json = JSON.stringify(result, null, 2) + "\n";
  if (out)
    save(out, {
      "feed-audit.csv": report,
      "review.csv": reviewCsv(review),
      ...(write ? { "input.json": inputJson } : {}),
      "summary.json": json,
    });
  process.stdout.write(json);
  if (strict) process.exitCode = review.length ? 3 : changes.length ? 1 : 0;
}
try {
  await main();
} catch (e) {
  const err =
    e instanceof AuditError
      ? e
      : new AuditError("unknown", "Check the files, runtime and free space.");
  console.error(
    JSON.stringify({
      status: "error",
      code: err.code,
      message: err.message,
      side: err.side,
      record: err.record,
    }),
  );
  process.exitCode = 2;
}
