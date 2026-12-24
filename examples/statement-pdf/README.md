# How do I retry PDF generation without changing the file?

A report worker can finish writing a PDF and stop before it gets the receipt. The next attempt needs to recognize the same report. **A timestamp in the PDF can change the bytes even when the printed lines stay the same.**

Use one immutable snapshot, keep the page order fixed and leave automatic creation and modification dates out of the document. If the report needs a date, use the approved date from the snapshot.

## Get just the statement example

Already have this checkout? Skip to [the local demo](#run-the-interrupted-worker). Otherwise, start in an empty folder or beside your app. Use Bash or Zsh and Git with sparse checkout support (tested with Git 2.50.1 and 2.54.0). This downloads [one reviewed revision](https://github.com/primitivesystemsdev/examples/tree/dbf803471e25886af01fd79d1c69627af1eeb479/examples/statement-pdf) into a new private folder and verifies each file without running the project.

```sh
(
  set -o pipefail
  umask 077
  pin=dbf803471e25886af01fd79d1c69627af1eeb479
  mkdir statement-demo &&
  cd ./statement-demo &&
  git init -q &&
  git remote add origin https://github.com/primitivesystemsdev/examples.git &&
  git fetch --depth=1 --no-tags --filter=blob:none origin "$pin" &&
  git sparse-checkout set --no-cone '/LICENSE' '/examples/statement-pdf/' &&
  git -c core.autocrlf=false checkout --detach "$pin" &&
  test -f examples/statement-pdf/local.mts &&
  test -f examples/statement-pdf/check-hosted.mjs &&
  git ls-tree -r "$pin" -- LICENSE examples/statement-pdf |
  while read -r mode kind oid file; do
    test "$(git hash-object --no-filters "$file")" = "$oid" || exit 1
  done
) && cd ./statement-demo
```

On success you're at the new repository root. Review the source before installing anything. If a step fails, stop and inspect the directory. Retry in a fresh location. After the demo, [run the worker across restarts](#return-the-pdf-after-the-app-exits).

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

## Return the PDF after the app exits

If a buyer can wait for one render, call `render` directly. To let them close the page and come back later, save the approved snapshot in a private SQLite queue. This adds process startup and disk I/O.

For [Next.js App Router](next/README.md), use a fresh checkout of this repository. The route and worker share a private disk on one persistent host. The smaller download above covers the original demo and omits the Next.js route and generator.

Use Node 24.20+ on 24.x. After the locked install above, review [the worker entry](local.mts) and its imports. They run with your normal Node permissions. Start in a fresh copy of `examples/statement-pdf`. The first command downloads the pinned CLI if needed. Stop if the installer fails.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.1 --init --from './local.mts#renderStatement' --name statements &&
node visit.mjs request &&
node visit.mjs download
```

[Each visit](visit.mjs) exits. Both return `202` on a fresh queue. In a new terminal in the same directory, run

```sh
node first-job-statements/worker.mjs work-next &&
node visit.mjs download --save
```

The worker saves the PDF as a base64 JSON string. Its receipt covers the **99,898 JSON bytes**. The download verifies that receipt, decodes the PDF and reports `200` and **74,921 PDF bytes** for this fixture. Compare its SHA-256 with `node demo.mjs`. Omit `--save` if `statements.pdf` already exists. The demo refuses to overwrite it.

### Use an existing Node app

In a private folder in an ESM package with `pdf-lib@1.17.1`, keep [local.mts](local.mts), [jobs/statements.ts](jobs/statements.ts) and [jobs/pdf-lib.d.ts](jobs/pdf-lib.d.ts) in the same layout and run the installer above. Import `statementResponse` from `./local.mts` in your authenticated statement route. The app supplies the loader.

```ts
return statementResponse(request.method, () => loadApprovedStatement(viewer, revision));
```

- Load the same immutable snapshot from your server on each call. Return `null` unless the viewer can access the account and every site. The route checks again before releasing bytes. An invalid snapshot returns `409`. Keep your normal POST authorization and CSRF checks.
- POST after approval. If the reply is lost, repeat with the same snapshot. Its exact JSON bytes, including account, month and field order, determine the job ID. Changed bytes select different work.
- GET only reads. A pending result returns `202`, a finished one returns a private PDF and denied access returns `404`. A `503` means the receipt or result couldn't be confirmed. Check the same queue before retrying.

Reserve the generated queue for these statements. Keep it on private, persistent local disk shared by the app and worker on one host. Keep the renderer and dependencies fixed while jobs wait. Use this only for repeatable work with results under 256 KiB **after** JSON encoding. Larger documents need file storage and a separate receipt.

### Send the result through Express 5

`statementResponse` returns a Web `Response`. Passing it to `res.send()` can turn both a pending reply and a PDF into `200` with `{}`. In an existing Express app, use the setup above and mount this route after authentication and POST protection. Here the app puts the viewer in `res.locals.viewer`. The loader must recheck access on every call.

```ts
import { statementResponse } from "./local.mts";

app.all("/statements/:revision", async (req, res) => {
  const reply = await statementResponse(req.method, () =>
    loadApprovedStatement(res.locals.viewer, req.params.revision),
  );
  const body = Buffer.from(await reply.arrayBuffer());
  res.status(reply.status).set(Object.fromEntries(reply.headers)).end(body);
});
```

POST once, then GET the same revision. Expect `202` until the separate worker finishes, then `200` with `application/pdf` and `Cache-Control: private, no-store`. Buffering here relies on the worker's 256 KiB JSON limit.

### Load an approved statement from SQLite

An index can change the order of a [query without `ORDER BY`](https://www.sqlite.org/lang_select.html#orderby). That can change the request ID even when the rows are identical. A later GET can miss the saved PDF.

If your app uses `node:sqlite`, adapt the [loader](sqlite-loader.mjs) to its tables. The [test](sqlite-loader.test.mjs) shows the schema. At approval, freeze the revision, its page count and the page numbers starting at 1. Keep earlier revisions readable in their original order.

```js
import { statementResponse } from "./local.mts";
import { sqliteStatementLoader } from "./sqlite-loader.mjs";

// Inside the authenticated route. Use the app's database and session.
const load = sqliteStatementLoader(db, { viewerId: viewer.id, account, revision });
return statementResponse(request.method, load);
```

Use string IDs. Let each call read current permissions. A transaction spanning both reads could hide a revocation. The loader returns no statement if any page is missing or off limits. Two authorized viewers can share one render of the same snapshot. Run `node --test sqlite-loader.test.mjs` for an in-memory check of ordering and access revocation.

## Why can the same report have a different digest?

[PDFDocument.create](https://pdf-lib.js.org/docs/api/interfaces/createoptions) accepts `updateMetadata: false`. In a one-page control rendered in two different seconds, the default settings produced two files of the same size with different SHA-256 values. Turning off automatic metadata produced matching bytes. Other sources of variation include data ordering, random IDs, locale formatting, font changes and library versions.

The sample uses a fixed ASCII subset, built-in PDF fonts and integer cents with illustrative rates. It rejects duplicate site codes and counts outside the supported range. It does not render HTML, fetch images, calculate tax or authorize payments.

## Check the TypeScript job before deployment

If your app can't keep a worker running, [check the hosted path offline](hosted.md). Lose a submission reply, reopen the app and compare the returned file with the approved 50-page PDF. Choose a revision containing `check-hosted.mjs`.

If you already have [primitivectl](https://primitivesystems.dev/docs/install), run this in the same directory. It only checks the build.

```sh
primitivectl validate jobs/statements.ts --json
```

The default Node entry point of pdf-lib 1.17.1 imports JSON font tables. Primitive CLI 0.2.0 rejects those imports. The package also ships `pdf-lib/dist/pdf-lib.esm.js` with the tables bundled. That entry passed the same validation. The [declaration](jobs/pdf-lib.d.ts) supplies its TypeScript types. The [manifest](jobs/statements.json) bounds the snapshot and allows two attempts.

A PDF this size exceeds the [64 KiB inline result limit](https://primitivesystems.dev/limits). The job writes an `application/octet-stream` artifact and returns a small JSON reference. The file receipt applies within one run. Preserve the same submission key across an uncertain reply. A new run can produce a second receipt.

Keep a working local pool when it meets the deadline and your app already handles recovery. For layouts that need Chromium or external assets during rendering, keep that rendering environment. For a queue that already uses PostgreSQL, [test the write and redelivery boundary](../../queue-bridge/RECOVERY.md) separately.
