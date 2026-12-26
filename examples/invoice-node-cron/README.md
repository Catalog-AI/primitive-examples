# Recover two invoices after node-cron loses the replies

Both `execute()` calls rejected. Is it safe to send the invoices again?
Check each ID with the original input first. The scheduler can die after
SQLite has already saved both requests.

## Run the check

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. From
`examples/invoice-node-cron/`, install node-cron 4.6.2 and first-worker
0.19.2, then run the local test with synthetic amounts. No account,
server or credentials required.

```sh
npm ci --ignore-scripts --no-audit --no-fund &&
npm test
```

Expect both calls to reject on daemon exit 42. The test confirms each
request, finishes both jobs and checks for two totals of 250. It removes
its temporary directory.

## Recover the two invoices yourself

In terminal 1, run the same [handoff](./handoff.mjs) and stop before
either calculation runs. The [demo task](./submit.mjs.fixture) deliberately
exits after saving October and November. Only the two manual calls submit
work. Keep the forced exit out of your real task.

```sh
npm run handoff &&
cd billing-demo/invoice-worker && pwd -P
```

Copy the printed path and close terminal 1. The demo refuses to reuse
an existing `billing-demo` folder. To resume, return to your original
worker instead of submitting again.

In terminal 2, substitute that path. Both invoices use the same sample
amounts. Each `confirm` checks a different ID without saving or running it.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node first-job/worker.mjs confirm october < sample.json &&
node first-job/worker.mjs confirm november < sample.json
```

**Read each status before continuing.**

- `pending` means this exact input is saved. Continue for this ID.
- `succeeded` means the job already finished. Run only the `result` command.
- `conflict` means the saved input or job definition differs. Stop here,
  even though the command exits with code 0. Check the original request
  before choosing a new ID for a separate job.
- If the command fails, the save is still unknown. Leave `request` and
  `work-next` alone. Restore the original queue if it's missing, then
  confirm again. Check that queue before deciding to submit again.

After `pending` for October, finish just that invoice.

```sh
node first-job/worker.mjs work-next --id october &&
node first-job/worker.mjs result october &&
node first-job/worker.mjs summary
```

Expect `{"count":3,"total":250}`. November is still pending. If its
input also matched, finish it separately.

```sh
node first-job/worker.mjs work-next --id november &&
node first-job/worker.mjs result november &&
node first-job/worker.mjs summary
```

The summary now shows two completed jobs and none pending. You can
reopen either result after closing the terminal. The local demo keeps
the queue under `billing-demo` until you remove that folder.

## What changed in node-cron

[node-cron 4.6.2](https://github.com/node-cron/node-cron/releases/tag/v4.6.2)
includes [the fix for outstanding calls](https://github.com/node-cron/node-cron/pull/654).
Both callers now get the daemon error. The five-second `executeTimeout`
remains a fallback. The [test](./recover.test.mjs) fails if either call
hits that timeout. It also changes one amount and checks for a conflict.

To reproduce the previous behavior, run the install and test in the
[4.6.1 example pinned before the fix shipped](https://github.com/primitivesystemsdev/examples/tree/8a39bad837d649c8550605461152f8693b97733f/examples/invoice-node-cron).
One call can wait until the timeout. Neither rejection nor timeout
cancels an invoice already on disk.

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
repeat it after an interruption. This checks manual calls only. Handle
real scheduling and payment recovery separately.

For a quick sum, call the function directly. Use this handoff when the
caller needs to leave and another process will finish the work.
[Adapt the worker to your own function](../first-worker-package/README.md#run-a-function-from-your-app).
