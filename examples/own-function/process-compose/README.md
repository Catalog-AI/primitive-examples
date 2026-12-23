# Finish one report with Process Compose

Save a request, let its caller exit, then run a worker and a reader in order.
The [project](process-compose.yaml) exits after the reader prints the result.
It can resume an unfinished request without consuming other pending jobs.

Use macOS or Linux, [Process Compose 1.130.0](https://github.com/F1bonacc1/process-compose/releases/tag/v1.130.0),
Node 24.20+ on 24.x and npm 11. In a new private folder, put
[process-compose.yaml](process-compose.yaml) and optionally [serve.yaml](serve.yaml).
Run setup once there. It downloads and runs the generator. Stop on any error.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --example &&
cd invoice-worker
```

Review `report.mts`, `first-job/job.json` and the YAML before running.
The function runs with your permissions. It adds three synthetic invoice
amounts in cents. Keep sums this small inline in a real app.

## Save and resume

Run this from `invoice-worker`. The caller saves `demo-1`, prints a
`pending` receipt and exits.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Reopen the same directory and run this twice.

```sh
process-compose --no-server --disable-dotenv -t=false -f ../process-compose.yaml
```

`submit-report` retries the same ID and bytes. Once it exits successfully,
`report-worker` picks up only `demo-1`, then `show-report` prints
`{"count":3,"total":250}`. The second run starts with a `succeeded` receipt
and reuses the stored result. A different input under the same ID stops the
project before the reader runs. Keep the code, input and queue together on
persistent local disk. A crash before saving a result can repeat the calculation.

To try a new request, prefix the Process Compose command with
`INVOICE_REQUEST_ID=demo-3`. The three steps share that ID. Use the same
ID and input for a retry. Leave the variable unset for `demo-1`.

## Optional continuous worker

For recurring work, review `node first-job/worker.mjs pending` first. The
[continuous project](serve.yaml) processes **every pending ID**, oldest first.
Stop any other worker for this queue. Run it separately from the one-shot project.

```sh
process-compose --no-server --disable-dotenv -t=false -f ../serve.yaml
```

In a second terminal in `invoice-worker`, run
`node first-job/worker.mjs request demo-2 < sample.json`.
Idle pickup can take ten seconds. With no earlier requests pending,
wait for `Completed 1.`, press Ctrl-C, then run
`node first-job/worker.mjs result demo-2`.
The readiness probe checks queue access. Process Compose allows 40 seconds
to stop, longer than the worker's 30-second calculation limit. A failure stops
the project. Check the saved status and pending IDs before restarting.
