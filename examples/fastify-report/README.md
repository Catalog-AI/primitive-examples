# Run a bundle size report after Fastify exits

Which files grew in the last build? [sizes.json](sizes.json) maps each file
to its size in bytes before and after the build. [The report](src/report.ts)
adds up the change and lists the five largest increases. This tiny calculation
can run inline. Use the worker pattern when the real calculation should
finish after the HTTP request ends.

## Try it in a fresh app

Use macOS or Linux with Bash or Zsh, npm 11 and Node 24.24+ on 24.x or
26.15.1+ on 26.x. You don't need an account or a separate database service.
The checks use `fastify.inject`, so no port is opened.

### 1. Set up

Run this from `examples/fastify-report` in this checkout. It downloads
packages and creates a Fastify 5 TypeScript app in `~/fastify-report-demo`.

```sh
recipe=$(pwd -P) &&
mkdir -m 700 "$HOME/fastify-report-demo" &&
(
  cd "$HOME/fastify-report-demo" &&
  npm exec --ignore-scripts --yes --package=fastify-cli@8.0.4 -- fastify generate report-api --lang=ts --esm &&
  cd report-api &&
  npm install --omit=dev --ignore-scripts --no-fund --no-audit &&
  cp "$recipe/src/report.ts" src/ &&
  cp "$recipe/src/routes/bundles.ts" src/routes/ &&
  cp "$recipe/check.mjs" "$recipe/sizes.json" "$recipe/../own-function/result.mts" . &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.21.0 --init --from './src/report.ts#compareBuilds' &&
  cp "$recipe/../check-job-input.d.mts" first-job/ &&
  pwd -P
)
```

Setup is complete when it prints the path to `report-api`. If the directory
already exists, setup stops without changing it. If you saved a report there,
[inspect it](#3-inspect-or-recover). To start over after a failed setup,
replace `fastify-report-demo` with an unused name in every command on this page.

Node runs the TypeScript source directly. Compiling the generated app to
JavaScript with TypeScript 6 can fail with TS5011.

### 2. Save

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs save
```

Expect `202 pending`. The app has exited and the request is in the SQLite
queue under `first-job/`. Keep `sizes.json` and `src/report.ts` unchanged
until you've downloaded the report.

### 3. Inspect or recover

You can close the terminal now. In a new one, look up the saved request.
Start here too if you lost the shell or missed the output from `save`.

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs inspect
```

This compares the request ID, input bytes and job definition with the queue.
It doesn't upload the file or run the report.

- **`pending`** means the request is saved without an answer. Make sure no
  earlier worker is still running, then go to step 4.
- **`succeeded`** means the answer is saved. Skip to step 5.
- **Conflict** means the saved input or job definition differs. **Request not
  confirmed** can mean a missing ID, a different upload or an unreadable queue.
  On any error, stop. Check the original app, files and disk before continuing.
  Don't save the request again.

### 4. Work

Review `src/report.ts` and `first-job/job.json` first. The worker runs that
code with your permissions.

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs work
```

Expect a `succeeded` receipt. The helper calls `work-checked` with the
original ID and input and a 30-second limit. Other requests stay pending.
If the answer is already there, the helper returns its receipt immediately.
After a timeout or lost reply, [inspect the same request](#3-inspect-or-recover).

### 5. Download

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs download
```

Expect a report showing **800 bytes of net growth**.
A new Fastify instance reads the [verified JSON attachment](../own-function/result.mts)
and stops if it's missing or different. Only then does [the check](check.mjs)
try one extra space and repeat the original upload, to test that the route
rejects the first and returns the saved status for the second. It also checks
that a different owner can't read the report.

## Upload a CSV from a form

If your build tool exports CSV, add [the optional POST route](src/routes/uploads.ts)
to the same app. Finish the JSON exercise first so the worker is idle. Run
this from `examples/fastify-report` in the checkout.

```sh
app="$HOME/fastify-report-demo/report-api" &&
(cd "$app" && npm install --omit=dev --ignore-scripts --no-fund --no-audit --save-exact csv-parse@7.0.3) &&
cp src/routes/uploads.ts "$app/src/routes/" &&
cd "$app" &&
node check.mjs save --csv
```

In a new shell, inspect the request. Use the [same recovery steps](#3-inspect-or-recover).
The ID uses the original CSV bytes. The check compares the converted JSON
with the saved worker input.

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs inspect --csv
```

For `pending` with no worker running, finish just that report. If it already
succeeded, run only the download from the same directory.

```sh
cd "$HOME/fastify-report-demo/report-api" &&
node check.mjs work --csv &&
node check.mjs download --csv
```

[The check](check.mjs) creates a synthetic file in memory with Node's
`FormData`. It sends the form through Fastify without opening a port. A
duplicate asset in the last row gets 400. The valid file gets 202. The app
exits, then the worker compares the builds. A new app downloads the same
report showing 800 bytes of growth. It uploads the same bytes as `renamed.csv`.
Expect the same report.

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
with a private, persistent `first-job/` directory. The demo selects one request.
For automatic pickup, each `work-next` takes the oldest pending job. Keep
calculations free of side effects so a crash can be retried safely.
