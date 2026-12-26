# Save a report in SvelteKit and run it after the app stops

A [Svelte CLI community add-on](https://svelte.dev/docs/cli/community)
adds a development page at `/first-worker`. The first button saves three
synthetic invoices. The second reads the same request after a separate Node
process has finished it. Keep a sum this small inline in a real app.

## Try the queue without installing Svelte

From the repository root with Node 24.24.0+ on 24.x, run

```sh
node --test examples/own-function/sv/addon.test.mjs
```

This calls the add-on with a temporary file writer and runs the generated
server helper and worker in separate processes. It leaves your app alone.
It doesn't run the Svelte CLI or render the page.

## Start a fresh app

Use Node 24.24.0+ on 24.x, npm 11 and Bash or Zsh. Start in a new private
directory with room for two folders, `app` and `invoice-worker`. The add-on
works with SvelteKit 3 and the default `src/routes` directory.

The commands download packages from npm. Review [the add-on](index.mjs)
and [its three files](files) before accepting the community prompt. Check
that it names `@primitivesystemsdev/first-worker` at `0.29.0`. Stop if any
step fails.

```sh
npx --ignore-scripts sv@1.12.1 create app --template minimal --types ts --package-manager npm --no-install --add @primitivesystemsdev/first-worker@0.29.0 &&
cd app &&
test -f src/routes/first-worker/+page.server.js &&
npm install --ignore-scripts &&
npm run check &&
npm run dev -- --host 127.0.0.1
```

Open `/first-worker` on the local URL Vite prints. For a new trial, run the
setup command shown on the page in a second terminal from `app/`. It uses
the 0.28.0 generator to create `../invoice-worker` without starting a worker
or saving a request. Review `../invoice-worker/report.mts` and
`../invoice-worker/first-job/job.json`, then reload and [try the form](#stop-and-resume).
If you've already saved work, restore the original directory and queue.

You can also find the add-on from the interactive `sv create` menu. Choose
**[community]**, search for `worker` and check the full package name. The
menu follows npm updates. The command above pins the version.

To use a local checkout, replace the package after `--add` with
`"file:/absolute/path/to/examples/own-function/sv"`. The CLI puts that path
in `app/README.md`. Remove it before sharing the app.

## Add the page to an existing trial

Use a trusted SvelteKit 3 trial with an unused `src/routes/first-worker`.
Check that the sibling `invoice-worker` is yours or that the path is empty.
The form loads code from that folder when you save or check the report.
The CLI may run the project's formatter. From the app directory, run

```sh
npx --ignore-scripts sv@1.12.1 add @primitivesystemsdev/first-worker@0.29.0 --no-install --package-manager npm
```

Run the install, check and dev commands above. If you already have the
sibling sample worker, skip setup and keep its queue in place.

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
