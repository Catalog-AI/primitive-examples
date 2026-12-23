# Run your report worker

These files save a report request, run `buildReport` in a separate Node process
and return the result to its owner. Try the sample or
[connect your existing function](#connect-your-app).

Use Node 24.20+ on 24.x. From the app root, review the installed code and
`report-worker/first-job/job.json` before running anything. The worker and
client are included. The example runs on one machine, offline, with
synthetic input. No server or account is required.

## Try the sample

Save the request.

```sh
node report-worker/report-demo.mjs request
```

Run that report.

```sh
node report-worker/report-demo.mjs work
```

Download the result.

```sh
node report-worker/report-demo.mjs download
```

The last command prints this 64-byte report. The p95 is 260 ms.

```json
{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}
```

The demo calls the request handler directly, so there is no server to start.
`work` passes one exact job ID to the worker and leaves other pending requests
alone. It stops after 30 seconds and passes no environment variables to
your function.

## If a step fails

If `request` cannot confirm the save, run it again
with the same `sample.json`. An ID that was already saved with different input
keeps its original request. Use a new report ID for new input.

If `work` fails, inspect the function and input before retrying. To see which job IDs are still waiting, run

```sh
node report-worker/first-job/worker.mjs pending
```

`download` accepts only the report shown above. It will fail once you change
the sample or the function, so use your own route from then on.

## Connect your app

Keep `report-worker/` intact. Use your app's own queue alongside it. If
`first-job/` already points to your reviewed function, skip initialization.
Otherwise, from the app root, adapt this path and export name. This downloads
the generator with npm 11 and creates `first-job/` without running your code.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.4.0 --init --from ./src/report.ts#buildReport
```

If `first-job/` belongs to another function, append `--name next` to create
`first-job-next/`. Use that directory in the binding and worker command.

Review the generated `job.json`. Use a trusted, pure function that runs in native
Node, with JSON input and output up to 256 KiB each. The entry file is pinned.
Keep its imports unchanged too. An interrupted calculation can run twice.

Bind the queue once at startup. Supply a synchronous input check that returns
true only for values your function accepts. For example, if
`buildReport` accepts a nonempty array of integers, an existing Hono app
can mount the handler after its authentication middleware.

```ts
import { bindReportWorker } from "./report-worker/requests.mts";

const reports = await bindReportWorker("first-job", value =>
  Array.isArray(value) && value.length > 0 && value.every(Number.isSafeInteger)
);
app.on(["GET", "POST"], ["/reports/:id", "/reports/:id/result"], c =>
  reports(c.req.raw, c.get("userId"))
);
```

Choose the queue in server code. Other Node frameworks can
call `reports(request, session.userId)` with a Web `Request`. Always use a
stable ID from a verified server session. A different user can reuse the same
report ID without seeing the first user's result.

| Request | Purpose |
| --- | --- |
| `POST /reports/:id` | Save the JSON input |
| `GET /reports/:id` | Read the status |
| `GET /reports/:id/result` | Download the finished report |

For the integer example, POST `[6,7,5]` as `application/json` to `/reports/test-1`.
Expect 202 on the first save. If the reply gets lost, retry the same path and
bytes. From the app root, run the worker separately. It handles at most one
request, oldest first, even if the web app has stopped.

```sh
node first-job/worker.mjs work-next
```

Reopen the app and GET `/reports/test-1/result` as the same user. Expect 202
while pending, then 200 with your function's JSON. A missing receipt or a
failed read returns 503. Use a new ID for different input.

Use native Node with the same private disk for the web app and worker.
Bundling or splitting them across machines can break the file paths.
Set request limits in your app.

## Keep your work

Keep `first-job/requests.sqlite`, the sample's separate database under
`report-worker/first-job/` and their sidecar files private.
The included Git rules ignore them. Check that `git status` excludes your data
before committing any code. Replacing or deleting the directory can lose
saved jobs. Start with a new directory for a fresh install.
