# How do I retry PDF generation without changing the file?

A report worker can finish writing a PDF and stop before it gets the receipt. The next attempt needs to recognize the same report. **A timestamp in the PDF can change the bytes even when the printed lines stay the same.**

Use one immutable snapshot, keep the page order fixed and leave automatic creation and modification dates out of the document. If the report needs a date, use the approved date from the snapshot.

## Run the interrupted worker

From the repository root, use Node 24.20 and npm. Installation downloads the locked dependencies. The example then runs locally without a browser, account, queue or network.

```sh
cd examples/statement-pdf &&
test -f ./jobs/statements.ts &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts --no-audit --no-fund &&
node demo.mjs
```

The [synthetic input](fixture.mjs) contains 50 sites for one account. The [job](jobs/statements.ts) generates **one PDF with 50 pages**. To inspect it, run `node demo.mjs --save`. It writes `statements.pdf` to the current directory and refuses to overwrite an existing path.

On Node 24.20.0 with pdf-lib 1.17.1 the file was 74,921 bytes. The [demo](demo.mjs) prints the SHA-256, one commit, `recovered: true` and `changedReport: "rejected"`. When upgrading fonts or packages, compare both the rendered pages and the bytes.

## What happens at the failure boundary?

1. A worker thread stages the file. Its parent keeps the bytes and ends the thread before replying to the commit.
2. After a 1.1-second pause, a fresh worker generates the same file. The parent compares every byte before returning the original receipt. The result points to the new attempt’s staged file.
3. A separate check changes one quantity. The resulting PDF conflicts with the saved file. The original remains intact.

This is a local simulation. The receipt lives in the parent’s memory and disappears if that process stops. It covers the gap between a write and its acknowledgement. A production application needs durable storage and a unique operation key that binds the account, report revision and input. Before serving a download, check the viewer’s current access to every page. Keep separate recipients in separate documents. Email delivery needs its own receipt.

## Why can the same report have a different digest?

[PDFDocument.create](https://pdf-lib.js.org/docs/api/interfaces/createoptions) accepts `updateMetadata: false`. In a one-page control rendered in two different seconds, the default settings produced two files of the same size with different SHA-256 values. Turning off automatic metadata produced matching bytes. Other sources of variation include data ordering, random IDs, locale formatting, font changes and library versions.

The sample uses a fixed ASCII subset, built-in PDF fonts and integer cents with illustrative rates. It rejects duplicate site codes and counts outside the supported range. It does not render HTML, fetch images, calculate tax or authorize payments.

## Check the TypeScript job before deployment

If you already have [primitivectl](https://primitivesystems.dev/docs/install), run this in the same directory. It only checks the build.

```sh
primitivectl validate jobs/statements.ts --json
```

The default Node entry point of pdf-lib 1.17.1 imports JSON font tables. Primitive CLI 0.2.0 rejects those imports. The package also ships `pdf-lib/dist/pdf-lib.esm.js` with the tables bundled. That entry passed the same validation. The [declaration](jobs/pdf-lib.d.ts) supplies its TypeScript types. The [manifest](jobs/statements.json) bounds the snapshot and allows two attempts.

A PDF this size exceeds the [64 KiB inline result limit](https://primitivesystems.dev/limits). The job writes an `application/octet-stream` artifact and returns a small JSON reference. The file receipt applies within one run. Preserve the same submission key across an uncertain reply. A new run can produce a second receipt.

Keep a working local pool when it meets the deadline and your app already handles recovery. For layouts that need Chromium or external assets during rendering, keep that rendering environment. For a queue that already uses PostgreSQL, [test the write and redelivery boundary](../../queue-bridge/RECOVERY.md) separately.
