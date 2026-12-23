# Keep a report worker running with PM2

Use this if your web app already runs under PM2 on a Linux VPS. Run the app and
one worker as the same unprivileged user. Keep the app directory and
`first-job/requests.sqlite` on private local disk that survives deployments.
The web process can exit after saving a request.

Use PM2 7.1.4 with Node 24.20+ on the 24.x line. The Node executable path
must be stable and contain no spaces. If `first-job/worker.mjs` already
supports `serve`, copy [ecosystem.config.cjs](ecosystem.config.cjs)
into `pm2/` in the app root. Skip the demo and check your own request ID.

## Queue a test report

From a fresh copy of [examples/own-function](../), review the
[calculation](../src/report.ts), then create the queue and save one request.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.5.0 --init --from ./src/report.ts#buildReport &&
node first-job/worker.mjs request pm2-1 < sample.json
```

Expect `pending`. Use a trusted, quiet function that starts no processes.
It can run again after a crash, so keep it free of side effects.

## Start one worker

From the app root, run `pm2 list` first. If `latency-report-worker` is taken,
choose an unused `name` in the config and use it in the commands below.
Stop any other loop for this queue, including a [systemd service](../systemd/).

```sh
pm2 start pm2/ecosystem.config.cjs
pm2 logs latency-report-worker --lines 12 --nostream
```

Repeat the logs command if needed. After `Completed 1.`, check the saved result.

```sh
node first-job/worker.mjs status pm2-1
node first-job/worker.mjs result pm2-1
```

Expect `succeeded` and a report with `p95Ms` of `260`. The worker waits for
more requests. The `.cjs` config also works inside an ESM app. It sets the
app root from its own location and runs the PM2 CLI's Node binary directly.
[PM2's Node wrapper](https://github.com/Unitech/pm2/blob/0ee4aa2955066f704cf76eba284affe35e61f508/lib/ProcessContainerFork.js)
imports `.mjs` files, which skips this worker's [main entry point](https://nodejs.org/api/esm.html#importmetamain).

## Stop and recover

- `pm2 stop latency-report-worker` signals the loop alone with the default
  SIGINT. `treekill: false` lets it wait for an active job. Keep PM2's
  [kill timeout](https://pm2.keymetrics.io/docs/usage/signals-clean-restart/)
  (45 seconds) above the per-call limit (30 seconds, including startup).
- A failure, timeout or unexpected stdout stops the loop. Automatic restarts
  and file watching are off. Check the logs, `node first-job/worker.mjs pending`
  and the original ID's status. A result might already be saved. Resolve any
  blocked input before `pm2 restart latency-report-worker` tries the oldest
  pending job. Keep the original ID and bytes for retries.
- Boot recovery is separate. Review [PM2 startup](https://pm2.keymetrics.io/docs/usage/startup/)
  and your process list before saving it. Restoring that list can start the
  worker again. Recheck the Node path after a runtime upgrade.

## Check the handoff

In a Linux test with Node 24.20.0 and PM2 7.1.4, stopping the worker during
the first calculation let it finish. A second request stayed pending.
After a manual restart, that request failed validation and the worker stopped
without dropping the input.

From `examples/own-function` in a checkout, `node --test pm2/worker.test.mjs`
runs the configured command in a temporary ESM project without starting PM2.
