# Keep two Nitro reports separate across a restart

A team wants latency reports for its East and West sites. Calling the same
[Nitro task](https://nitro.build/docs/tasks#concurrency) twice while it is
running can give both callers the East result. Nitro shares an in-flight
task by name, even when the payloads differ.

Save each request in SQLite before replying. Let a [task with no input](server/tasks/pickup.ts)
take one pending request. Each caller reads its own [report URL](server/api/reports/%5Bsite%5D.ts).
If the pickups overlap, West can still be pending. It needs another pickup.

## Run the check

Use Node 24.20+ on the 24.x line and npm 11 on macOS or Linux. From
`examples/nitro-reports` in this checkout, run

```sh
npm ci --ignore-scripts
npm test
```

Installation downloads the dependencies. The [test](reports.test.mjs)
uses the pinned Nitro 3 release candidate and its experimental runtime
starter and tasks. It generates a temporary app and copies the
[TypeScript report](../own-function/src/report.ts) unchanged.
Each `nitro fetch --no-dev` starts a new process on loopback and exits
after one response. No account or deployment is needed.

The test calls an echo task with East and West in the same process and
gets East twice. It then checks two saved requests, overlapping pickups,
a missing report module, recovery and an idle worker. The [test routes](fixtures/)
that force overlap stay out of the app below.

## Keep a local app

Start with no `demo/`. [Create the app](create.mjs) and review
`demo/report.ts`, `demo/server/` and `demo/first-job/` before running it.

```sh
npm run create
```

Save two fixed, synthetic reports. Each PUT returns HTTP 202 and a Location.

```sh
npm run fetch -- /api/reports/east -X PUT -i
npm run fetch -- /api/reports/west -X PUT -i
```

Close the terminal. From the same directory in a fresh terminal, run the
same pickup command as the Nitro task and check each report.

```sh
node demo/first-job/worker.mjs work-next
npm run fetch -- /api/reports/east -i
npm run fetch -- /api/reports/west -i
node demo/first-job/worker.mjs work-next
npm run fetch -- /api/reports/west -i
node demo/first-job/worker.mjs work-next
```

Expect East to return HTTP 200 with `p95Ms` 230 and West to return 202.
After the second pickup, West returns 200 with `p95Ms` 175. The last
pickup reports `idle`. Repeat either PUT to retrieve the saved result.

If East fails, inspect the queue with `node demo/first-job/worker.mjs pending`.
To finish West first, run `node demo/first-job/worker.mjs work-next --id west`.
That leaves East available to retry after you fix the calculation.

Keep this single-user app and its SQLite file private. The sites stand
for two immutable snapshots. For a new batch, use fresh stable IDs,
authorize each read and write, and validate the inputs before saving.
Keep calculations pure. A failed pickup leaves its request pending.
The next untargeted pickup will try that request again. There is no scheduler here. For these tiny
inputs a direct call is usually enough.
