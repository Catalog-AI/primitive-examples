# A background worker for a Node.js function

What happens if a worker saves an export and stops before it can acknowledge
the request? Try the same retry twice, once with a stable ID and once with a
new ID. Then create a small SQLite worker you can edit.

Use Node 24.20 or later on the 24.x line and npm 11. npm downloads
the package on first use. The local exercise runs offline without an account,
an API key or the SDK.

```sh
npm exec --ignore-scripts --package=@primitivesystemsdev/first-worker@0.2.1 -- primitive-first-worker --json
```

Check that the command exits successfully. Both retries produce the same
100,000-row CSV. A stable request ID leaves one database record. Changing the
ID leaves two. This check uses a temporary directory.

## Run a function from your app

Suppose `./src/report.ts` exports a pure function called `buildReport`.
It takes one JSON value and returns a plain JSON value or a promise for one.
Use a trusted ESM project with Node-compatible TypeScript or an `.mjs` entry.
Run from the package that owns the file. Before saving a request, verify
that plain Node can import your trusted module. Node ignores `tsconfig.json`
paths and bundler aliases. Include the actual extension in relative imports
such as `./lib/rows.ts`. The [module check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request)
runs top-level code. Review the module and its dependencies first.

Choose a small synthetic `sample.json` that your calculation understands.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.2.1 --init --from ./src/report.ts#buildReport
node first-job/worker.mjs request report-1 < sample.json
```

Open another terminal in the same directory. The worker needs no request ID.
Review `first-job/job.json` and your code before starting it. Of the worker
commands, only `work-next` imports your function. Your module and its
dependencies run with your normal permissions. The worker can repeat a
calculation after interruption, so leave email, payments and other external
effects out of the function.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs status report-1
node first-job/worker.mjs result report-1
```

Repeat the first request with identical bytes. You should get the saved
receipt. A further `work-next` reports `idle` if no other request is waiting.
Keep inputs and results within 256 KiB each. Keep the SQLite directory
private. This local starter provides no accounts, scheduling or isolation.

### If a report keeps failing

A request can contain valid JSON and still have the wrong fields. Use
`node first-job/worker.mjs pending` to list up to 20 waiting IDs in order.
To process a specific later report, use its ID.

```sh
node first-job/worker.mjs work-next --id report-2
```

The earlier request keeps its place. Plain `work-next` tries the oldest
pending request. A finished ID returns its receipt without running again.
Keep request IDs free of personal data. These commands are for function
workers created with version 0.2.1. Installing a newer CLI leaves an
existing worker unchanged.

## Will my job input keep the same values?

Pipe the original JSON into the offline checker before a parser can round
numbers or merge fields. Use synthetic data. To reuse the pinned package,
run these commands in a Bash or Zsh terminal.

```sh
printf '%s' '{"orderId":9007199254740993}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.2.1 -- primitive-first-worker --check-input
printf '%s' '{"orderId":"9007199254740993"}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.2.1 -- primitive-first-worker --check-input
```

The first exits 1 with a `number` error. The second exits 0 with byte
counts. Use strings for exact IDs when your job schema accepts them. For
money, consider integer cents within JavaScript's safe range. This check
also rejects unsafe integers that happen to round-trip, duplicate keys
and decimals that change during JSON serialization.

Supply one UTF-8 JSON value. Both the original and reserialized input must
fit in 262144 bytes. The command prints no sample values, accepts no file
path and never saves or submits the data. Check your job schema separately.

## Keep a worker

From the directory where you want to create a new `first-export` folder, run

```sh
npm exec --workspaces=false --ignore-scripts --package=@primitivesystemsdev/first-worker@0.2.1 -- primitive-first-worker --init
cd first-export
node --test worker.test.mjs
node worker.mjs request november 2026-11
node worker.mjs work-next
node worker.mjs status november
```

The starter refuses to replace an existing directory. Each worker invocation
handles at most one request. The result stays in `first-export.sqlite` after
the process exits. Keep that database private. An email or a charge would need
its own duplicate protection.

The generated README includes an optional TypeScript comparison with the
Primitive SDK. Only the explicit `--run-free-sample` flag sends a job to
Primitive from this CLI. It uses 200 synthetic rows and shared trial capacity.
Get approval before using that flag.

[How to choose a worker](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md)
