# Save a report in SvelteKit and run it after the app stops

A [local Svelte CLI add-on](https://svelte.dev/docs/cli/community#Development)
adds a development page at `/first-worker`. The first button saves three
synthetic invoices. The second reads the same request after a separate Node
process has finished it. Keep a sum this small inline in a real app.

## Try the queue without installing Svelte

From the repository root with Node 24.20+ on 24.x, run

```sh
node --test examples/own-function/sv/addon.test.mjs
```

This calls the add-on with a temporary file writer and runs the generated
server helper and worker in separate processes. It leaves your app alone.
It doesn't run the Svelte CLI or render the page.

## Start a fresh app

Use Node 24.20+ on 24.x, npm 11 and Bash or Zsh. Start at the root of this checkout. Stop if
any step fails. The commands download packages from npm and create two
sibling directories inside a new private folder. This page uses SvelteKit 3.
The add-on adds the Node 24 type definitions for the server helper if
your app doesn't already declare them.

```sh
addon="$PWD/examples/own-function/sv" &&
mkdir -m 700 "$HOME/kit-worker-trial" &&
cd "$HOME/kit-worker-trial" &&
npx --ignore-scripts @primitivesystemsdev/first-worker@0.7.0 --init --example
```

Review `invoice-worker/report.mts`, `invoice-worker/first-job/job.json`,
[the add-on](index.mjs) and [its three files](files). In the same shell,
check the local path at the CLI prompt before accepting.

```sh
npx --ignore-scripts sv@1.12.1 create app --template minimal --types ts --package-manager npm --no-install --add "file:$addon" &&
cd app &&
test -f src/routes/first-worker/+page.server.js &&
npm install --ignore-scripts &&
npm run check &&
npm run dev -- --host 127.0.0.1
```

Already created `app/` next to `invoice-worker/`? Instead of creating it again,
run `npx --ignore-scripts sv@1.12.1 add "file:$addon" --no-install --package-manager npm`
from `app/`. The add-on needs a free `src/routes/first-worker` directory.
The CLI may run your project's formatter.

## Stop and resume

1. Open `/first-worker` on the local URL Vite prints. Choose **Save request**.
   Wait for **Saved**. Stop Vite with Ctrl+C.
2. From `app/` run `node ../invoice-worker/first-job/worker.mjs work-next --id svelte-demo-1`.
3. Restart `npm run dev -- --host 127.0.0.1`, open `/first-worker` and choose
   **Check result**. Expect **3 invoices total 250 cents.**

If the save reply was lost, repeat **Save request** with the same bytes
and ID. Checking alone never saves work. Keep the worker and its SQLite
file together outside the app. This page shares one synthetic ID and has
no sign-in. Keep it on localhost. For real reports, [scope each ID to a
verified owner](../README.md#serve-a-report-from-a-node-app) and use a new
ID for changed input. This setup needs one machine and persistent local
storage. Avoid it on edge runtimes, ephemeral disks or separate replicas.
