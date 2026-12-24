# Can my TypeScript job return the same invoice total?

Already running a web app on Render? [Try the private service example](render/README.md)
to keep the local queue on its own disk. Render charges for the service and disk.

Building a Node API? [Generate the HTTP handler](../../docs/first-worker.md#start-without-a-function)
and [check a lost save reply](../../docs/first-worker.md#recover-a-lost-http-reply)
without installing the SDK. The steps below compare a completed CLI job with the SDK job.

**Strict TypeScript server?** Look for `invoice-worker/route.d.mts` next to `route.mjs`.
If the import reports TS7016 on the unmodified 0.19.3 example and the declaration is missing,
copy [route.d.mts](route.d.mts) there. Leave the existing worker and queue in place.
Check the [import path](route.md#add-it-to-your-api) from both the source and compiled handler.

[Finish the local invoice example](../first-worker-package/README.md#run-your-first-typescript-job) first.
Keep `invoice-worker/` intact. From that directory, check that `demo-1` says `succeeded` and `bytes` is 23.

```sh
node first-job/worker.mjs status demo-1
```

Use Node 24.24+ on 24.x, npm 11 and Bash or Zsh on macOS or Linux. Start outside any npm workspace.
The steps below download three files from GitHub and the SDK from npm. After that the comparison runs locally.
It needs no account, API key or hosted run.

## Compare the saved result

Still in `invoice-worker/`, make a new sibling project and copy the original function byte for byte.
The CLI bundles local imports from `jobs/`. Only the report’s filename changes.
Stop if any command fails, including if `invoice-job/` already exists.

```sh
mkdir -m 700 ../invoice-job &&
cd ../invoice-job &&
mkdir jobs &&
cp ../invoice-worker/report.mts jobs/report.ts &&
printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
base=https://raw.githubusercontent.com/primitivesystemsdev/examples/c37bc6b2f5ae960aad99485d6eba234ea057b41d/examples/invoice-job &&
curl -qfsS "$base/jobs/invoice.ts" -o jobs/invoice.ts &&
curl -qfsS "$base/jobs/invoice.json" -o jobs/invoice.json &&
curl -qfsS "$base/compare.mjs" -o compare.mjs
```

Review the downloaded [job](jobs/invoice.ts), [manifest](jobs/invoice.json), [comparison](compare.mjs)
and copied report. The code runs with your permissions. Stay in `invoice-job/` for the comparison.

```sh
npm install --prefix . --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.2 &&
node compare.mjs
```

Look for `"matchesSavedResult":true` and `"bytes":23`. The comparison opens SQLite read-only,
checks the saved input and function, then runs the SDK job on `{"cents":[50,75,125]}`.
Its JSON must match `{"count":3,"total":250}` exactly, excluding the terminal newline.
You can repeat `node compare.mjs` without submitting or picking up another request.

The original function can sum 1,001 one-cent invoices. The job accepts only 1–1,000 amounts,
each a whole number from 0 to 100,000,000 cents. The comparison tests those limits and checks
that a cancelled run stops before the synchronous sum starts. Keep a sum this small inline in a real app.

## Check the bundle before considering hosting

If a longer calculation must finish while your machine is off, try an offline build.
[Install and verify the signed CLI 0.2.0](https://primitivesystems.dev/docs/install)
in a separate `tool/` project next to `invoice-job/`. Keep its SDK there.
Back in `invoice-job/`, download the builder with its platform binary and validate the job.

```sh
npm install --prefix . --ignore-scripts --include=optional --save-dev --save-exact esbuild@0.28.2 &&
../tool/node_modules/.bin/primitivectl validate jobs/invoice.ts --json
```

Expect `"mode":"offline"` and `"status":"preview"`. Look for `jobs/report.ts` in the listed inputs.
Stop at the preview and ignore the suggested deployment command. This builds locally and uploads nothing.
A [custom hosted run](https://primitivesystems.dev/docs) requires a separate deployment and uses workspace credit.
