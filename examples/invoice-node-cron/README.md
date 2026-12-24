# Recover a saved job after node-cron loses the reply

A billing task asks a worker for October's invoice total. The scheduler
exits before the caller gets a receipt. Should you submit the request again?

Run this with Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11.
Run from `examples/invoice-node-cron/`. Installation fetches the two packages
used to reproduce the lost reply, node-cron 4.6.0 and first-worker 0.8.1. The test runs locally with synthetic
amounts and needs no account, server or credentials.

```sh
npm ci --ignore-scripts --no-audit --no-fund &&
npm test
```

Expect a pause of about five seconds, then two totals of 250 and no pending
jobs. The test removes its temporary directory when it finishes.

## What the test does

1. Two manual `execute()` calls run in one node-cron background process.
   Each calls `request` in a new Node process with a different month as its
   ID. SQLite saves both requests. The [test task](./submit.mjs.fixture)
   deliberately exits with code 42 before either reply gets back.
2. The [caller](./recover.test.mjs) checks `pending`, then retries with
   the same IDs and the same input. There are still just two jobs.
3. A fresh process runs `work-next --id` for each month. Another reads
   each saved `result`. One final pickup returns `idle`.

On node-cron 4.6.0 a missing reply can leave a caller waiting. The
`executeTimeout` here bounds that wait. An error or timeout doesn't tell
you whether a request was saved, and it won't cancel a saved job.

## Try one handoff by hand

From this directory, use a fresh private folder for the generated worker.

```sh
mkdir billing-demo && cd billing-demo &&
node ../node_modules/@primitivesystemsdev/first-worker/examples/first-worker.mjs --init --example &&
cd invoice-worker &&
node first-job/worker.mjs request october < sample.json
```

Continue only after `october` returns `pending`. Close the terminal. Open another in `billing-demo/invoice-worker` and retry.

```sh
node first-job/worker.mjs request october < sample.json &&
node first-job/worker.mjs pending &&
node first-job/worker.mjs work-next --id october &&
node first-job/worker.mjs result october &&
node first-job/worker.mjs work-next
```

The replay should show one pending ID. Expect a total of 250 and then
`idle`. Stop on any failed request. A result fetched by ID alone could
belong to older input.

Use one host with persistent private storage shared by the scheduler and
worker. In an app, scope each ID to an owner, year and month. Reuse it
only for the same input. Keep external side effects safe to repeat.
The forced exit is for this test only. Wall-clock scheduling and recovery
of a half-finished payment are outside this test.

For a quick sum, call the function directly. Use this handoff when the
caller needs to leave and another process will finish the work.
[Adapt the worker to your own function](../first-worker-package/README.md#run-a-function-from-your-app).
