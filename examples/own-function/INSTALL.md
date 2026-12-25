# Run your report worker

These files save a report request, run `buildReport` in a separate Node process
and return the result to its owner. Try the sample,
[connect your existing function](#connect-your-app) or
[serve a report already approved on the server](#serve-an-approved-report).

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. The sample runs offline with
synthetic data. No package install, server or account is needed.

Run the commands from the private folder **containing** `report-worker/`.
That's the app root below. If your terminal is inside `report-worker/` next
to `report-demo.mjs`, run `cd ..` once. Review the code and
`report-worker/first-job/job.json` before running the sample.

## Try the sample

Save the request once. If you lost the reply, [confirm the save](#if-a-step-fails).

```sh
node report-worker/report-demo.mjs request
```

You can close the terminal now. Run the report from the same app root.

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

If you lose the reply to `request`, do not repeat it. Open a terminal in the
same app root and check the original request without saving anything.

```sh
node report-worker/report-demo.mjs confirm
```

- If it is pending, run `work`. If it is finished, run `download`.
- On a nonzero exit, stop. Check that this is the original app, that
  `report-worker/first-job/` and its `requests.sqlite` were not moved or
  replaced, and that `sample.json` is unchanged. Then run `confirm` again.

A failed check does not prove that nothing was saved. Repeating `request` can
create a new job in a missing or replacement queue. Do so only if you have
ruled out an earlier save and still want to save the sample.

`work` and `download` make the same check first and stop if it fails.
If `work` fails after that check, inspect the function and input before
retrying. To see which job IDs are still waiting, run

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
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --from ./src/report.ts#buildReport
```

If `first-job/` belongs to another function, append `--name next` to create
`first-job-next/`. Use that directory in the binding and worker command.

Review the generated `job.json`. Use a trusted, pure function that runs in native
Node, with JSON input and output up to 256 KiB each. The entry file is pinned.
Keep its imports unchanged too. An interrupted calculation can run twice.

With a newly generated worker, review the entry and its imports. Get
permission to run their top-level code before checking the module.

```sh
node first-job/worker.mjs check-module
```

Require exit code 0 and `{"status":"loaded"}`. This checks the selected
export without calling it or opening the queue. Older workers may lack
this command. Keep their files intact for existing jobs.

Bind the queue once at startup. Supply a synchronous input check that returns
true only for values your function accepts. For example, if
`buildReport` accepts a nonempty array of integers, an existing Hono app
can mount the handler after its authentication middleware.

```ts
import { bindReportWorker } from "./report-worker/requests.mts";

const accepts = (value: unknown) =>
  Array.isArray(value) && value.length > 0 && value.every(Number.isSafeInteger);
const reports = await bindReportWorker("first-job", accepts);
app.on(["GET", "POST"], ["/reports/:id", "/reports/:id/confirm", "/reports/:id/result"], c =>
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
| `POST /reports/:id/confirm` | Check the original bytes without saving |
| `GET /reports/:id` | Read the status |
| `GET /reports/:id/result` | Download the finished report |

For the integer example, POST `[6,7,5]` as `application/json` to `/reports/test-1`.
Expect 202 on the first save. If the reply gets lost, POST the exact bytes
to `/reports/test-1/confirm` as the same user. Only 200 confirms the save.
Stop on 409 (conflict) or 503 (unknown). A worker older than 0.11.0 lacks
the check. Keep its queue intact. Repeating the save may create a missing job.

From the app root, run the worker separately. It handles at most one
request, oldest first, even if the web app has stopped.

```sh
node first-job/worker.mjs work-next
```

To pick up new requests automatically, use `node first-job/worker.mjs serve`
with a function worker generated by first-worker 0.5.0 or later. Keep one
worker running per queue. Stop it before running a request by hand. The
sample here also supports `node report-worker/first-job/worker.mjs serve`.

Reopen the app and GET `/reports/test-1/result` as the same user. Expect 202
while pending, then 200 with your function's JSON. A missing receipt or a
failed read returns 503. Use a new ID for different input.

Use native Node with the same private disk for the web app and worker.
Bundling or splitting them across machines can break the file paths.
Set request limits in your app.

## Serve an approved report

Use `report-route.mjs` when the approved input is already stored on your server.
The browser sends no input. First, check the installed files from the app root.

```sh
node report-worker/check-approved.mjs
```

This copies named files to a private temporary directory, then deletes it. It
drops a save reply, confirms the pending job, runs that job ID, refuses revoked
reads and prints the sample report. It does not open your app or its queues, or
test your session code. It fails once you change the sample or function.

To use an existing Hono app, register this route in server code. Supply your
own `getSession`, `validCsrf` and `findApprovedReport`. Check the signed-in
user, the requested revision and permission for the requested action on each lookup.

```js
import { createReportHandler } from "./report-worker/report-route.mjs";

app.on(["GET", "POST"], "/approved-reports/:id", c => {
  const handle = createReportHandler(async (_request, action) => {
    const session = await getSession(c);
    if (!session) return null;
    if (action === "save" && (await validCsrf(c, session)) !== true) return null;
    const report = await findApprovedReport(session.userId, c.req.param("id"), action);
    return report ? { key: report.jobKey, input: report.inputBytes } : null;
  });
  return handle(c.req.raw);
});
```

- Return `null` when access is denied. A finished report checks access again
  after reading the result. Query current data both times. The second action
  is always `read`, even on a POST.
- Send the form token in a header. Have `validCsrf` return true only after
  verifying it against the session.
- Store a globally unique `jobKey` for each owner and approved revision. Keep
  the exact UTF-8 JSON bytes as a `Uint8Array`. Don't parse and reserialize
  them. Assign a new key on each new revision.
- Preserve `Cache-Control: private, no-store` through your framework and proxy.

Send an empty POST once the customer approves the job. Send GET when they return.

| Response | Meaning |
| --- | --- |
| 202 | Saved and pending |
| 200 | Finished, with the report in `result` |
| 400 | Unexpected POST body |
| 404 | Refused by your lookup |
| 409 | The key already has different bytes |
| 503 | Unknown, including when no save is found |

If the reply gets lost, send GET. On 409, stop and check the revision. On 503,
check the original queue and retry GET. Never send a new POST to see whether
the earlier one worked. Run the approved job by its stored `jobKey`.

```sh
node report-worker/first-job/worker.mjs work-next --id YOUR_JOB_KEY
```

The handler uses the `first-job/` beside it and accepts only the sample's input
and report shapes. For your own function, copy `report-route.mjs` beside your
generated `first-job/`. Change the input check in `approve` and the output check
in `checkReport` to match. For another queue directory, change the client import
too. Then import your copy and run that queue's worker.

## Add a second job without replacing the first

Keep `/reports` on the original queue. Suppose you also want a 95th percentile
for the same kind of integer samples. Save this as `src/percentile.mts`.

```ts
export function percentile(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  return { p95: sorted[Math.ceil(sorted.length * 0.95) - 1] };
}
```

Review the function, create its own queue and check `first-job-p95/job.json`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --from ./src/percentile.mts#percentile --name p95
```

After reviewing the new code, with permission run
`node first-job-p95/worker.mjs check-module`. Continue only on exit code 0
and `{"status":"loaded"}`.

Add this next to the Hono routes above. The third argument sets the path for
both requests and the returned `Location`. Use distinct paths with lowercase
letters, digits and hyphens, without a trailing slash. Bind a separate queue
for each job. Changing only the URL would still share requests and results.

```ts
const percentiles = await bindReportWorker("first-job-p95", accepts, "/percentiles");
app.on(["GET", "POST"], ["/percentiles/:id", "/percentiles/:id/confirm", "/percentiles/:id/result"], c =>
  percentiles(c.req.raw, c.get("userId"))
);
```

POST `[6,7,5]` to `/percentiles/test-1` as JSON. Expect 202 with
`Location: /percentiles/test-1`. On a lost reply, POST the same bytes to
`/percentiles/test-1/confirm` as the same user and require 200.
Run `node first-job-p95/worker.mjs work-next` from the app root.
GET `/percentiles/test-1/result` as that user for `{"p95":7}`.
This leaves `/reports/test-1` alone, even though both use the ID `test-1`.

## Keep your work

Keep each queue’s `requests.sqlite` and sidecar files private, including
those in `first-job/`, `first-job-p95/` and `report-worker/first-job/`.
The included Git rules ignore them. Check that `git status` excludes your data
before committing any code. Replacing or deleting the directory can lose
saved jobs. Start with a new directory for a fresh install.
