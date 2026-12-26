# Save a report in SvelteKit and run it after the app stops

A [Svelte CLI community add-on](https://svelte.dev/docs/cli/community)
adds a development page at `/first-worker`. The first button saves three
synthetic invoices. The second reads the same request after a separate Node
process has finished it. Keep a sum this small inline in a real app.
Then [use your own report](#use-your-own-report) in the same SvelteKit app.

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

Found First Worker in the **Add-ons** dock? Run the pinned command below
in an interactive terminal. Svelte CLI 1.12.1 asks you to confirm the
community download even with `--no-install`. If you saw
`No terminal is attached`, check for an existing route before trying again.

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

## Use your own report

Keep the invoice demo. This adds `/my-report` in the same app with a
separate worker outside Vite. It uses one reviewed input and one fixed ID.
Use synthetic data on a private machine. There is no sign-in.

Stop Vite. From `app/`, create two new folders. Stop if either exists.

```sh
mkdir -m 700 ../my-report &&
mkdir src/routes/my-report
```

- Copy [the form](my-report/+page.svelte) and [the server actions](my-report/+page.server.js)
  into `src/routes/my-report/` with their original filenames.
- Put a self-contained [report.ts](../src/report.ts) exporting `buildReport`
  and [sample.json](../sample.json) in `../my-report/`. Use the linked
  latency example or your own reviewed function and fixed JSON input.
  For your own output, change the field checks and summary in
  `+page.server.js` before saving anything. Return only fields you want to show.

Generate the worker once. This downloads the CLI from npm.

```sh
(cd ../my-report &&
  npx --workspaces=false --ignore-scripts @primitivesystemsdev/first-worker@0.29.0 --init --from './report.ts#buildReport')
```

Review the generated `../my-report/first-job/job.json` and worker. From
`app/` run `npm run check && npm run dev -- --host 127.0.0.1`.
Open `/my-report` on that address and choose **Save request** once.
**Check result** confirms the same input without creating a request.
If you lose the save reply, check first. If unconfirmed, stop and keep
the original files. Even a newline changes the input.

When the page says **Saved**, stop Vite. With no other worker running,
finish just that request from `app/`. This runs your code with your permissions.

```sh
node ../my-report/first-job/worker.mjs work-checked latency-1 --timeout-ms 60000 < ../my-report/sample.json
```

Restart Vite on the same host and choose **Check result**. The sample shows
**20 requests. p95 260 ms. 2 over budget.** For a different function, use
a fresh worker folder and update the server paths. Give new input a new ID
in both the server and the command. Keep the old queue and exact input.
