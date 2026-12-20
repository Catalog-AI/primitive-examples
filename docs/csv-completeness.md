# Can a CSV have the right row count and still be missing records?

Yes. A new row inserted before the first page can move the page boundary. An export using `OFFSET` may then repeat a record from page one and leave out a record from page two. The number of rows and even the number of bytes can stay the same.

Use a trusted, ordered source to check the headings, values and number of occurrences of each row. This [local command](../examples/check-csv.mjs) and [JavaScript library](../examples/csv-receipt.mjs) work offline without a Primitive account. Keep the source, receipt and download private.

## Reproduce it in Node

Use Node 24.20+ on the 24.x line at the repository root. No install is required.

```sh
node examples/check-csv.mjs --demo
node --test examples/csv-receipt.test.mjs
```

Both sample exports have 2,000 rows. The second repeats invoice 1,000 and loses invoice 2,000. In the second result, `countMatches` is true, `matches` is false and `firstDifference` spans data rows 769–1,024. Those are the boundaries of the first affected group. Further groups may differ.

## Check a download before publishing it

1. Get an independent source CSV from an approved, stable snapshot. Use the same tenant, filters, column order, text formatting and unique sort order as the requested report. If you only have the download, you cannot establish which rows were supposed to be there.
2. Make a private receipt on a trusted machine. The command creates a new file and refuses to overwrite an existing one. Save it with the report request and source revision on your server. Never accept the expected receipt from the person submitting the download.
3. Check the complete staged download before releasing the same bytes to the authorized owner.

```sh
node examples/check-csv.mjs make trusted-source.csv expected.json
node examples/check-csv.mjs check expected.json download.csv
```

| Exit | Meaning | Response |
| --- | --- | --- |
| 0 | All selected checks passed | For `check`, verify file identity and current access before serving it. |
| 1 | The heading, count or ordered records differ | Hold the file. Check the snapshot, sort order and first affected range. |
| 2 | An input was unreadable, invalid or out of bounds | Treat the check as incomplete. Correct the input and start again. |

The result omits paths, cell values and digests. The private receipt contains dimensions, a SHA-256 for the heading and one SHA-256 per 256 ordered data rows, including the last partial group. Anyone with the receipt can compare guesses against these hashes. A receipt does not authenticate its creator. Protect it from edits and keep it out of public logs and prompts.

## Capture the expected rows without a second file

This example receives the approved rows separately from the export under test. It uses an explicit order and exact text. Supply each value as a string. Decide how dates, decimals and missing values should appear before taking the receipt.

```js
import { createReadStream } from "node:fs";
import { receiptFromRows, checkCsv } from "./examples/csv-receipt.mjs";

const approved = [["001", "10.00"], ["002", "20.00"]];
const receipt = await receiptFromRows(["id", "total"], approved);
const result = await checkCsv(
  JSON.stringify(receipt),
  createReadStream("download.csv"),
);
if (!result.matches) throw new Error("Hold the report for review");
```

The library accepts an async iterable of rows and an async iterable of CSV byte chunks. Handle a read or validation exception like exit 2. In an app, save the receipt from the approved source before starting the report. Use an immutable copy of the staged result for both the check and the eventual download. [Owner-only downloads](private-downloads.md) explains why the application must check membership again.

## Verify two PostgreSQL sessions

Follow the [SaaS starter setup](../saas-starter/README.md#run-the-proof-locally), then run `npm run test:csv` in `saas-starter`. The [example](../saas-starter/verify-csv.mjs) uses a disposable local database, a private Unix socket and synthetic invoices. It compares a cursor with two CSV pages while a second connection inserts an earlier record.

| Read strategy | Rows | Bytes | Matches the source |
| --- | ---: | ---: | --- |
| Read committed, two pages | 2,000 | 19,795 | No |
| Repeatable read, same two pages | 2,000 | 19,795 | Yes |

PostgreSQL [requires a unique order for predictable paging](https://www.postgresql.org/docs/17/queries-limit.html). Adding the primary key to a timestamp sort breaks ties. [Repeatable read](https://www.postgresql.org/docs/17/transaction-iso.html) keeps the snapshot stable between the queries in one transaction. For production exports, prefer a single ordered [COPY](https://www.postgresql.org/docs/17/sql-copy.html) or a short, bounded snapshot. Preserve an immutable source for longer jobs. Avoid holding the transaction open while waiting for a remote worker or browser.

## Format and limits

- Use comma-separated UTF-8 with one unique, nonempty header per column. A leading UTF-8 BOM is optional. LF and CRLF can delimit records. The last newline is optional. Double embedded quotes inside quoted fields.
- Comparisons preserve case, spaces, repeated rows, leading zeros, Unicode and line endings inside quoted values. Alternative valid CSV quoting and record separators can represent the same content. A blank physical record is invalid. Write `""` for one empty field.
- Each CSV can contain up to 128 MiB, 1,000,000 data rows, 256 fields per row and 16,384 UTF-16 code units of decoded cell text per record. A receipt is compact one-line JSON up to 256 KiB. Save it without reformatting.
- A complete comparison reads both datasets. The local cost grows with the input. [Hosted limits](https://primitivesystems.dev/limits) apply separately. A hosted Primitive worker cannot connect to your database. Capture the source and check the result in your application.

A byte-level [file check](https://primitivesystems.dev/tools/retry-inspector) can detect an edited download. [Commit receipts](retry-trace.md) can reveal duplicate writes. This comparison checks the ordered contents against your source. None of these can establish that the source query selected the right business records. Review the owner, scope and query separately.
