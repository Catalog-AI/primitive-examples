# Run a bundle size report after Fastify exits

Which files grew in the last build? [sizes.json](sizes.json) maps each file
to its size in bytes before and after the build. [The report](src/report.ts)
adds up the change and lists the five largest increases. This tiny calculation
can run inline. Use the worker pattern when the real calculation should
finish after the HTTP request ends.

## Try it in a fresh app

Use Node 24.20+ on 24.x and npm. From `examples/fastify-report` in this
checkout, run these commands in a macOS or Linux shell. Setup downloads
packages and creates a disposable Fastify 5 TypeScript app. The checks run
the source directly with Node and `fastify.inject`, without a listening port,
account or separate database service. Stop if a setup step fails.

```sh
recipe="$PWD"
demo=$(mktemp -d) && cd "$demo"
npm exec --ignore-scripts --yes --package=fastify-cli@8.0.4 -- fastify generate report-api --lang=ts --esm
cd report-api
npm install --omit=dev --ignore-scripts --no-fund --no-audit
cp "$recipe/src/report.ts" src/
cp "$recipe/src/routes/bundles.ts" src/routes/
cp "$recipe/check.mjs" "$recipe/sizes.json" "$recipe/../own-function/result.mts" .
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.4.0 --init --from './src/report.ts#compareBuilds'
cp "$recipe/../check-job-input.d.mts" first-job/
```

Use native Node TypeScript for this exercise. The generated Fastify 5 app
can hit TS5011 under TypeScript 6 when compiling to JavaScript. These
commands run the source directly. Keep the sample unchanged for [the check](check.mjs). In the same app, run
each command separately. The first process saves the request and exits.
The worker finds the pending job without a second upload.

```sh
node check.mjs save
node first-job/worker.mjs work-next
node check.mjs download
node first-job/worker.mjs work-next
```

Expect `202 pending`, a `succeeded` receipt, a report showing **800 bytes
of net growth**, then `{"status":"idle"}`. A fresh Fastify instance checks
the [verified JSON attachment](../own-function/result.mts) before replaying
the upload. The check also tries a different owner and one extra space.

## Upload a CSV from a form

If your build tool exports CSV, add [the optional POST route](src/routes/uploads.ts)
to the same Fastify app. Finish the JSON exercise first so the worker is idle.
In the same setup shell, from `report-api`, run

```sh
npm install --omit=dev --ignore-scripts --no-fund --no-audit --save-exact csv-parse@7.0.3
cp "$recipe/src/routes/uploads.ts" src/routes/
node check.mjs save --csv
node first-job/worker.mjs work-next
node check.mjs download --csv
node first-job/worker.mjs work-next
```

[The check](check.mjs) creates a synthetic file in memory with Node's
`FormData`. It sends the form through Fastify without opening a port. A
duplicate asset in the last row gets 400. The valid file gets 202. The app
exits, then the worker compares the builds. A new app downloads the same
report showing 800 bytes of growth. It uploads the same bytes as `renamed.csv`.
Expect the same report and an idle queue.

For your own form, authorize the session and check the user's permission to
upload before reading the body. Use the same server-side `reportOwner` on
upload and download. After approval, POST `multipart/form-data` to
`/bundle-reports` with one file field named `sizes` and no other fields.
Use the exact header `file,before,after`, one unique asset per row and
one to ten digits per byte count. The UTF-8 CSV and converted JSON must
each fit within 64 KiB.
The entire form is limited to 72 KiB. The asset limits below also apply.

Keep the returned `Location` and GET it to collect the report. SQLite keeps
the asset names and sizes. The upload filename is ignored. Retry a lost reply
with the same file bytes. The file digest in the URL stays the same across
multipart boundaries. Changing even a line ending creates a different request.

## Connect your app

- Set `request.reportOwner` in an earlier authentication hook from a stable,
  authorized account ID. The [route](src/routes/bundles.ts) returns 401
  without it. Only the test supplies a synthetic owner.
- `PUT /bundle-reports/<digest>` with `Content-Type: application/json`.
  Use the lowercase SHA-256 of the original file bytes as `digest`. Keep
  those bytes for retries. Even one extra space under the same key gets 409.
  A confirmed PUT returns 202 while pending or 200 after completion.
- GET the returned `Location` under the same account. Expect 202 until
  the worker finishes, then 200 with the file. A missing or unreadable
  receipt returns 503. If a save is uncertain, retry the same PUT with the
  same bytes. Limit retries and investigate persistent failures.

Keep files non-sensitive. The digest appears in the URL. The route accepts
up to 64 KiB and 250 assets, names up to 128 UTF-16 code units and integer
sizes from 0 to 1,000,000,000. Keep the app and worker on the same machine
with a private, persistent `first-job/` directory. Each `work-next` handles
at most one job. Keep calculations free of side effects so a crash can be
retried safely.
