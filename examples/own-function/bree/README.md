# Pick up one saved job per Bree tick

Already scheduling work with [Bree](https://github.com/breejs/bree)?
Use its worker thread to run the generated `work-next` command directly.
The SQLite queue keeps requests across restarts. Bree only supplies the
schedule. Run a single scheduler on the machine that owns the queue.

Use a new private npm project with Node 24.20+ on 24.x and npm 11. Save
[invoices.mjs](invoices.mjs) beside its `package.json`. From that folder,
install Bree and generate a synthetic invoice report. Stop on any error.

```sh
npm install --workspaces=false --ignore-scripts --save-exact bree@9.2.9
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --example
```

Review `invoice-worker/report.mts` and `invoice-worker/first-job/job.json`.
Run only trusted, repeatable functions. The worker gets an empty environment
but still runs with your permissions. From the folder containing `invoices.mjs`,
save the first request.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 < invoice-worker/sample.json
```

The caller exits. In a new terminal in that same folder, start the scheduler.

```sh
node invoices.mjs
```

Bree starts one pickup immediately and checks every five seconds.
The worker prints `idle` when the queue is empty.
Wait for a `succeeded` receipt and press Ctrl-C. Read the result from disk.

```sh
node invoice-worker/first-job/worker.mjs result demo-1
```

Expect `{"count":3,"total":250}` in cents. If you missed the request reply,
repeat the same request with the original ID and bytes. A completed request
returns its saved receipt.

Each pickup takes the oldest pending request. Don't run `serve` alongside
Bree. A failed pickup or a 30-second worker timeout stops the schedule.
Check `node invoice-worker/first-job/worker.mjs pending` and the saved status
before restarting. Stopping during a calculation can leave it pending.
Keep logs private since receipts contain request IDs.
