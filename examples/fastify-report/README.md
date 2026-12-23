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
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.3.0 --init --from './src/report.ts#compareBuilds'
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
