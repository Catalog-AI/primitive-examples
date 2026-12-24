# Recover a saved job after node-cron loses the reply

A billing task asks a worker for October's invoice total. The scheduler
exits before the caller gets a receipt. Was the request saved? Check with
`confirm` and the original input before you do anything else.

Run this with Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11.
Run from `examples/invoice-node-cron/`. Installation fetches node-cron 4.6.1
and first-worker 0.19.2. The test runs locally with synthetic amounts and
needs no account, server or credentials.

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
2. The [caller](./recover.test.mjs) lists both pending IDs, then runs
   `confirm` for each month with the original bytes. Both return `pending`.
   Confirming saves nothing and runs no calculation.
3. One more `confirm` changes an October amount and returns `conflict`.
   The original bytes still match the saved request.
4. A fresh process runs `work-next --id` for each month. Another reads
   each saved `result`. The final `summary` shows two completed jobs and
   none pending.

We reproduced the missing rejection in node-cron and [sent a fix](https://github.com/node-cron/node-cron/pull/654),
merged as [`206c655`](https://github.com/node-cron/node-cron/commit/206c655d1f59c3329915332e8ed6bad7efa0d468).
It rejects outstanding calls when the background process exits unexpectedly.
node-cron 4.6.1 predates that commit, so a missing reply can still leave a
caller waiting. The `executeTimeout` here bounds the wait at five seconds.
An error or timeout doesn't tell you whether a request was saved, and it
won't cancel a saved job.

## Try one handoff by hand

In terminal 1, start from this directory and create a fresh private folder.
If setup fails, stop.

```sh
mkdir billing-demo && cd billing-demo &&
node ../node_modules/@primitivesystemsdev/first-worker/examples/first-worker.mjs --init --example &&
cd invoice-worker && pwd -P
```

Copy the printed path. Save October once. Then close terminal 1 and pretend you never saw the reply.

```sh
node first-job/worker.mjs request october < sample.json
```

Open terminal 2. Substitute the printed path and confirm the same file.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node first-job/worker.mjs confirm october < sample.json
```

**Read `status` before the next command.**

- `pending` means this exact input is saved. Continue below.
- `succeeded` means the job already finished. Run only the `result` command.
- `conflict` means the saved input or job definition differs. Stop here,
  even though the command exits with code 0. Check the original request
  before choosing a new ID for a separate job.
- If the command fails, the save is still unknown. Leave `request` and
  `work-next` alone. Restore the original queue if it's missing, then
  confirm again. Check that queue before deciding to submit again.

After `pending`, pick up October by name.

```sh
node first-job/worker.mjs work-next --id october &&
node first-job/worker.mjs result october
```

Expect `{"count":3,"total":250}`.

## Use it with your node-cron task

Before calling `request`, save the job ID and exact input bytes privately. Scope
each ID to an account, year and month, such as `acct42-2026-10`. If a call
rejects or times out, pass those stored bytes to `confirm`. Rebuilding the
JSON can change its whitespace and cause a conflict.

Use one host with persistent private storage shared by the scheduler and
worker. Workers generated before 0.11.0 lack `confirm`, and updating the
package leaves them unchanged. Finish their pending jobs with the original
worker and generate a new one for new requests.

Keep external side effects out of the calculation because a worker can
repeat it after an interruption. The forced exit is for this test only.
Wall-clock scheduling and recovery of a half-finished payment are outside
this test.

For a quick sum, call the function directly. Use this handoff when the
caller needs to leave and another process will finish the work.
[Adapt the worker to your own function](../first-worker-package/README.md#run-a-function-from-your-app).
