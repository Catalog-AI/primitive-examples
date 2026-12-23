# Run your report worker

These files save a report request, run `buildReport` in a separate Node process
and return the result to its owner. Start with the included sample, then
replace the function with your own.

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

Keep the sample intact. Initialization pins the entry file. Editing
`report.mts` after setup will stop pending work from running. To adapt the
example, copy the source files into a new directory, leaving `first-job/`
behind. Change `report.mts` and the input check in `requests.mts` **before**
initializing that separate worker with npm 11. From the new directory, run

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.3.0 --init --from ./report.mts#buildReport
```

This step downloads the package. Check the new job configuration. Use a
trusted, pure function with JSON input and output up to 256 KiB each.
An interrupted calculation can run more than once.

Pass a standard `Request` to the handler from your route.

```ts
import { handleReportRequest } from "./report-worker/requests.mts";

const response = await handleReportRequest(request, session.userId);
```

Adjust the import path for your route file. Take the user ID from your
server-side session and never from the request. Another user asking for the
same report ID cannot read this result.

| Request | Purpose |
| --- | --- |
| `POST /reports/:id` | Save the JSON input |
| `GET /reports/:id` | Read the status |
| `GET /reports/:id/result` | Download the finished report |

Choose the report ID before the first POST. After a lost reply, send the same
bytes to the same path.

Your app does not start the worker. Run this command from a process you manage
on the same machine. Each run handles at most one request, oldest first.

```sh
node report-worker/first-job/worker.mjs work-next
```

Run the handler in a native Node process with access to the same private
directory. Bundling or splitting the app across machines can separate it
from the worker. Set request limits and authenticate users in your app.

## Keep your work

Keep `report-worker/first-job/requests.sqlite` and its sidecar files private.
The included Git rules ignore them. Check that `git status` excludes your data
before committing any code. Replacing or deleting the directory can lose
saved jobs. Start with a new directory for a fresh install.
