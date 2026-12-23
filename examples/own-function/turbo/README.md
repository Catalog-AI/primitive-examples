# Start a TypeScript worker alongside one Turborepo app

Run the web app and its report worker in one terminal when you choose `dev:reports`. Ordinary `dev` stays as it is. The worker picks up requests from a local SQLite file. Stopping both tasks leaves the queue on disk.

This uses an existing trusted npm workspace named `web` in `apps/web`. Its `dev` task is already persistent and uncached. Use macOS or Linux, Node 24.20+ on 24.x, npm 11 and a local Turborepo install. Tested with Turbo 2.11.17. Stop any previous copy of these tasks first.

## Prepare the report

From `apps/web`, use a fresh `invoice-worker/`. The [npm command](../../first-worker-package/README.md) downloads the example on first use and refuses an existing folder.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --example
```

Review `invoice-worker/report.mts` and `invoice-worker/first-job/job.json`. The function runs with your local permissions. From `apps/web/invoice-worker`, preview the three synthetic amounts and save one request.

```sh
node first-job/worker.mjs preview < sample.json
node first-job/worker.mjs request demo-1 < sample.json
```

Expect `{"count":3,"total":250}` in cents, then a `pending` receipt. Keep a sum this small inline in a real app.

## Add one opt-in task

Add this entry to `scripts` in `apps/web/package.json`. Check that the name is unused and no wildcard script will start it automatically.

```json
{
  "dev:reports": "cd invoice-worker && node first-job/worker.mjs serve --timeout-ms 30000"
}
```

Copy [turbo.json](turbo.json) to `apps/web/turbo.json`. If that file exists, merge only the `dev:reports` task into `tasks`, preserving the existing settings. Keep the root configuration unchanged.

Turbo's [`with`](https://turborepo.dev/docs/reference/configuration#with) starts `dev` alongside this task. Using `dependsOn` would ask Turbo to wait for a persistent server to finish. Running `npm run dev:reports` directly starts just the worker.

## Stop and resume

From the repository root, run

```sh
./node_modules/.bin/turbo run dev:reports --filter=web --ui=stream --concurrency=3 --cache=local:rw
```

Wait for `Completed 1.` and press Ctrl+C once. After Turbo exits, run these commands from `apps/web/invoice-worker`.

```sh
node first-job/worker.mjs result demo-1
node first-job/worker.mjs request demo-2 < sample.json
```

The first result should match the preview. The second request should be pending. Repeat the Turbo command. After `Completed 1.`, check `node first-job/worker.mjs result demo-2` in the same report directory. Stop Turbo when done.

The tasks start together without a readiness guarantee. A worker failure can stop the app. After an interruption, check `node first-job/worker.mjs status demo-2` and `node first-job/worker.mjs pending` **inside `apps/web/invoice-worker`**. A different directory can point to another queue. Restore the reviewed code before resuming pending work. Use one worker per queue and keep `first-job/requests.sqlite` private.

For [your own pure function](../../first-job.md), point the script at its generated worker and keep inputs and results within 256 KiB each. The app must save requests explicitly and check the owner on every read. A calculation can repeat after interruption.
