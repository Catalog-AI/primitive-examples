# Start a TanStack app with a SQLite worker

Generate a blank TanStack Start app, request a CSV and close your terminal. A new process can finish the export without knowing the request ID. The generated app also includes a read-only page for the November sample.

## Create the app

Use Node 24.20+ on 24.x and npm 11 in a private directory outside existing projects. Choose an unused `csv-app` path. [Review the add-on](https://github.com/primitivesystemsdev/examples/blob/1a168f951850acfc4d636fe986e74ee38e345a72/examples/tanstack-worker/add-on.json) before running the command. TanStack CLI can process templates and add scripts.

```sh
TANSTACK_CLI_TELEMETRY_DISABLED=1 npx --workspaces=false --ignore-scripts --yes @tanstack/cli@0.73.4 \
  create csv-app --blank --package-manager npm --no-install --no-git --no-intent -y \
  --add-ons https://raw.githubusercontent.com/primitivesystemsdev/examples/1a168f951850acfc4d636fe986e74ee38e345a72/examples/tanstack-worker/add-on.json
```

This downloads the CLI and the pinned add-on. The generator can also look up framework versions. It skips the app install and Git initialization. Stop if creation fails. Keep existing files intact by choosing a new directory. For an existing app, [create just the worker](../../docs/first-worker.md#keep-a-worker-you-can-edit) in a separate directory.

## Finish the export after a restart

The following commands work offline before you install any app dependencies.

```sh
cd csv-app &&
node --run test:worker &&
node --run worker -- request november 2026-11
```

Wait for `pending`, then close that terminal. From the same `csv-app` directory in a new terminal, run

```sh
node --run worker -- work-next &&
node --run worker -- status november &&
node --run worker -- work november &&
node --run worker -- work-next
```

The first three commands show the same saved 100,000 rows and 2,377,880 bytes. With no other requests the final pickup prints `{"status":"idle"}`. The local worker uses `first-export/first-export.sqlite`. It runs once per command.

## Check the page

For the optional web view, follow [the generated worker guide](worker.md). After your normal app install, run `LOCAL_EXPORT_DEMO=1 npm run dev -- --host 127.0.0.1` from the app root in a POSIX shell. Open `/first-export` on the printed local URL. Reloading checks only the stage of this synthetic request. It never starts work or returns the CSV.

Keep this example local. Remove the demo route before deploying. For a server function that associates a background request with a session, see [recover a lost forecast receipt](../../tanstack-start/README.md).

## Update the add-on

The [custom add-on](https://github.com/TanStack/cli/blob/a46a8129ced35eb1ebd04bf2ce5b612dcfa7659c/docs/creating-add-ons.md#distribution) reuses the [worker](../first-export/worker.mjs) and its tests. From this directory, run `node build.mjs --check` to check the compiled file. After a source change, run `node build.mjs > add-on.json`, review the diff and test a fresh scaffold. Update the pinned URLs only after verifying the published file.
