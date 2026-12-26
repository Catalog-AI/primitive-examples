# Start a TanStack app with a SQLite worker

Generate a blank TanStack Start app, request a CSV and close your terminal. Finish that export from a new terminal, even if someone queued another one first. The app can check the saved CSV without sending its contents to the browser.

## Create the app

Use Node 24.24+ on 24.x and npm 11 in a private directory outside existing projects. Choose an unused `csv-app` path. [Review the add-on](https://github.com/primitivesystemsdev/examples/blob/9e5b7812d46d878c9d2cd9e518e807b25ec561d5/examples/tanstack-worker/add-on.json) before running the command. TanStack CLI can process templates and add scripts.

```sh
TANSTACK_CLI_TELEMETRY_DISABLED=1 npx --workspaces=false --ignore-scripts --yes @tanstack/cli@0.73.4 \
  create csv-app --blank --package-manager npm --no-install --no-git --no-intent -y \
  --add-ons https://raw.githubusercontent.com/primitivesystemsdev/examples/9e5b7812d46d878c9d2cd9e518e807b25ec561d5/examples/tanstack-worker/add-on.json
```

This downloads the CLI and the pinned add-on. The generator can also look up framework versions. It skips the app install and Git initialization. The `--no-intent` flag skips agent skill setup. You can run the worker on its own. Stop if creation fails. Keep existing files intact by choosing a new directory. Already using TanStack Start? [Copy the export into your app](#use-the-export-in-an-existing-app) before running any worker commands.

## Finish the export after a restart

The following commands work offline before you install any app dependencies.

```sh
cd csv-app &&
node --run test:worker &&
node --run worker -- request november 2026-11
```

Wait for `pending`, then close that terminal. From the same `csv-app` directory in a new terminal, run

```sh
node --run worker -- status november &&
node --run worker -- work november &&
node --run worker -- status november
```

The first check shows `pending`. The next two commands return the same receipt for 100,000 rows and 2,377,880 bytes. If you lost the reply, check `status november` again from the same app root. The local database is `first-export/first-export.sqlite`.

To save the CSV on macOS or Linux, choose an unused filename on a local disk with hard link support.

```sh
node --run save:csv -- november 2026-11 november.csv
```

This checks the month, size and digest again and creates `first-export/november.csv`. If you missed the reply, check for the file before requesting another copy. The [save command](../first-export/save-csv.mjs) leaves the queue and any existing file intact.

The worker runs once per command. To [pick up the oldest request without knowing its ID](worker.md#pick-up-work-without-an-id), try `work-next` in a separate project where you control every request.

## Check the page

For the optional web view, follow [the generated worker guide](worker.md). After your normal app install, run `LOCAL_EXPORT_DEMO=1 npm run dev -- --host 127.0.0.1` from the app root in a POSIX shell. Open `/first-export` on the printed local URL. The server checks the November CSV against its expected size and digest. Reloading the page starts no work and returns no CSV. If the saved bytes changed, the page can flag that even when the receipt says `succeeded`.

Keep this example local. Remove the demo route before deploying. For a server function that associates a background request with a session, see [recover a lost forecast receipt](../../tanstack-start/README.md).

Using an agent with TanStack Intent? [Read the stock forecast guide](https://tanstack.com/intent/registry/%40primitivesystemsdev%2Ffirst-worker/primitive-local-forecast) for a separate example that recovers a lost HTTP response.

## Use the export in an existing app

For a local TanStack Start app using React and Node, generate `csv-app` separately as above. Use a fresh scaffold so you leave any existing requests and CSVs in place. Stop if a destination, script name or route is already in use.

1. Copy `csv-app/first-export/` to your app root, including its `.gitignore`.
2. Copy just the `worker`, `test:worker` and `save:csv` entries from `csv-app/package.json` into your app's `scripts`. Keep your dependencies and TanStack configuration.
3. For the optional local status page with file routing, copy `csv-app/src/routes/first-export.tsx` to `src/routes/first-export.tsx`. Remove this demo route before deploying.

From your app root, run `node --run test:worker`, then follow `first-export/README.md`. Use a private, persistent local disk. For a [standalone worker](../../docs/first-worker.md#keep-a-worker-you-can-edit), you can skip TanStack setup.

## Update the add-on

The [custom add-on](https://github.com/TanStack/cli/blob/a46a8129ced35eb1ebd04bf2ce5b612dcfa7659c/docs/creating-add-ons.md#distribution) reuses the [worker](../first-export/worker.mjs) and its tests. From this directory, run `node build.mjs --check` to check the compiled file. After a source change, run `node build.mjs > add-on.json`, review the diff and test a fresh scaffold. Update the pinned URLs only after verifying the published file.
