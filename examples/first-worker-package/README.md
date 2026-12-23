# Your first Node.js CSV worker

What happens if a worker saves an export and stops before it can acknowledge
the request? Try the same retry twice, once with a stable ID and once with a
new ID. Then create a small SQLite worker you can edit.

Use Node 24.20 or later on the 24.x line and npm 11. npm downloads
the package on first use. The local exercise runs offline without an account,
an API key or the SDK.

```sh
npm exec --ignore-scripts --package=@primitivesystemsdev/first-worker@0.1.1 -- primitive-first-worker --json
```

Check that the command exits successfully. Both retries produce the same
100,000-row CSV. A stable request ID leaves one database record. Changing the
ID leaves two. This check uses a temporary directory.

## Will my job input keep the same values?

Pipe the original JSON into the offline checker before a parser can round
numbers or merge fields. Use synthetic data. To reuse the pinned package,
run these commands in a Bash or Zsh terminal.

```sh
printf '%s' '{"orderId":9007199254740993}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.1.1 -- primitive-first-worker --check-input
printf '%s' '{"orderId":"9007199254740993"}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.1.1 -- primitive-first-worker --check-input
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
npm exec --workspaces=false --ignore-scripts --package=@primitivesystemsdev/first-worker@0.1.1 -- primitive-first-worker --init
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
