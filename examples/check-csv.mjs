import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import {
  checkCsv,
  CsvError,
  receiptFromCsv,
  receiptFromRows,
  receiptLimits,
} from "./csv-receipt.mjs";

const usage = `Run a local comparison with Node 24.20 or later on 24.x.
  node examples/check-csv.mjs --demo
  node examples/check-csv.mjs make trusted-source.csv expected.json
  node examples/check-csv.mjs check expected.json download.csv

Use an independent, trusted source with the same scope and unique sort order.
Keep the receipt private. It contains counts and hashes. Existing files are never replaced.
Exit 0 on success, 1 for a difference and 2 for invalid input or an incomplete check.`;

async function withFile(path, limit, run) {
  const info = () => lstat(path, { bigint: true });
  const first = await info();
  if (!first.isFile())
    throw new CsvError(
      "file",
      "Choose a regular file, without a symbolic link.",
    );
  if (first.size > limit)
    throw new CsvError("size", "The file exceeds the size limit.");
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    function verify(value) {
      if (
        !value.isFile() ||
        ["dev", "ino", "size", "mtimeNs", "ctimeNs"].some(
          (k) => value[k] !== first[k],
        )
      )
        throw new CsvError(
          "changed",
          "A file changed during the check. Use a stable copy.",
        );
    }
    verify(await handle.stat({ bigint: true }));
    // Read at most one extra byte even if another process grows the file.
    const stream = handle.createReadStream({
      end: Number(first.size),
      autoClose: false,
    });
    const output = await run(stream);
    verify(await handle.stat({ bigint: true }));
    verify(await info());
    if (BigInt(stream.bytesRead) !== first.size)
      throw new CsvError("changed", "The complete file could not be read.");
    return output;
  } finally {
    await handle.close();
  }
}

async function demo() {
  const rows = Array.from({ length: 2000 }, (_, i) => [
    String(i + 1),
    String((i + 1) * 10),
  ]);
  const expected = JSON.stringify(await receiptFromRows(["id", "total"], rows));
  const encode = (list) => [
    Buffer.from("id,total\n" + list.map((r) => r.join(",") + "\n").join("")),
  ];
  const correct = await checkCsv(expected, encode(rows));
  // A new, earlier row appeared between two 1,000-row OFFSET pages.
  const shifted = [...rows.slice(0, 1000), ...rows.slice(999, 1999)];
  const incomplete = await checkCsv(expected, encode(shifted));
  console.log(JSON.stringify({ correct, incomplete }, null, 2));
  return correct.matches && !incomplete.matches && incomplete.countMatches
    ? 0
    : 2;
}

async function main(args) {
  const [command, source, destination] = args;
  if (args.length === 1 && command === "--help") {
    console.log(usage);
    return 0;
  }
  if (args.length === 1 && command === "--demo") return demo();
  if (args.length !== 3 || !["make", "check"].includes(command)) {
    console.error(usage);
    return 2;
  }
  if (command === "make") {
    const receipt = await withFile(source, receiptLimits.bytes, receiptFromCsv);
    const encoded = JSON.stringify(receipt) + "\n";
    const output = await open(destination, "wx", 0o600);
    try {
      await output.writeFile(encoded);
      await output.sync();
    } finally {
      await output.close();
    }
    console.log(
      JSON.stringify({
        saved: true,
        rows: receipt.rows,
        columns: receipt.columns,
      }),
    );
    return 0;
  }
  const expected = await withFile(
    source,
    receiptLimits.receiptBytes,
    async (stream) => {
      const bytes = [];
      for await (const chunk of stream) bytes.push(chunk);
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        Buffer.concat(bytes),
      );
    },
  );
  const result = await withFile(destination, receiptLimits.bytes, (stream) =>
    checkCsv(expected, stream),
  );
  console.log(JSON.stringify(result));
  return result.matches ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    const result =
      error instanceof CsvError
        ? { error: error.code, message: error.message, record: error.record }
        : error.code === "EEXIST"
          ? { error: "exists", message: "Choose an unused receipt path." }
          : {
              error: "incomplete",
              message:
                "Check the local files, permissions and receipt format. No result was verified.",
            };
    console.error(JSON.stringify(result));
    process.exitCode = 2;
  }
}
