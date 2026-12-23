# Run your TypeScript function after the caller exits

The [app](app.mjs) calls [buildReport](src/report.ts) to find the 95th percentile
of 20 request durations. The slowest request took 2,140 ms. The 19th sorted
value gives a nearest-rank p95 of **260 ms**, and two requests exceeded 200 ms.
Keep the direct call for this small input. Try the worker to see how a slower
report could finish after the caller exits.

Use Node 24.20 or later on the 24.x line. From `examples/own-function` in this
checkout, run the app and test a temporary copy. No install or account is needed.

```sh
node app.mjs < sample.json
node --test worker.test.mjs
```

## Keep a local worker

Start in the same directory with no `first-job/`. Initialization creates that
directory without running your function or editing the caller. This example
uses an ESM export and TypeScript syntax Node can strip. Review the generated
worker and use only trusted code. It runs with your local permissions.

```sh
node ../first-worker.mjs --init --from ./src/report.ts#buildReport
node first-job/worker.mjs request sample-1 < sample.json
```

The request prints a `pending` receipt and exits. Open a new terminal in
the same directory. Start a worker to pick up one request without its ID.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs status sample-1
node first-job/worker.mjs result sample-1
```

Expect `succeeded` and the same JSON as the direct call.

```json
{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}
```

The receipt covers 64 UTF-8 bytes. Its SHA-256 excludes the final newline
printed by `result`. The test computes both from the direct call.

```sh
node first-job/worker.mjs request sample-1 < sample.json
node first-job/worker.mjs work-next
```

The same ID and identical input bytes return the saved receipt. Expect `idle`
on the last line. The test also checks that changing the budget under the
same ID fails and leaves the original result intact.

Keep `first-job/requests.sqlite` private and use non-sensitive JSON within
256 KiB each way. A crash or a competing worker can cause a calculation to
run again. Use a pure function and keep the code unchanged while work is pending.

## Compare the same report with the TypeScript SDK

This optional check uses the [SDK job](src/latency.ts) and the original
[src/report.ts](src/report.ts). From a fresh `examples/own-function`,
install the public SDK in this directory only. The install needs npm registry
access. The tests run offline without an account or a key.

```sh
npm install --prefix . --ignore-scripts --no-save --package-lock=false @primitivesystemsdev/sdk@0.2.1
node --test compare-job.mjs
```

Expect the direct call, the saved local worker and the SDK job to agree on all
64 bytes. [The comparison](compare-job.mjs) also checks the input limits and
cancellation before the calculation starts. The job accepts 1 to 1,000 durations
between 0 and 3,600,000 ms. The same range applies to the budget.
The job also rejects a region containing only whitespace, which the manifest
length limits alone would accept.

## Validate the bundle offline

The CLI requires `jobs/latency.ts` and a matching [manifest](src/latency.json).
Its local source imports must stay inside `jobs/`. Copy the three adjacent
files together so `./report.ts` resolves without changing the calculation.

In a separate tools project, follow the [signed CLI install guide](https://primitivesystems.dev/docs/install)
and verify the 0.2.0 release. In that project's root set
`cli="$PWD/node_modules/.bin/primitivectl"`. Return to `examples/own-function`
in the same shell. The temporary project below keeps the npm SDK and its builder
separate from the tools install. Mark it as an ES module project so strict
NodeNext TypeScript checks also recognize the imports.

```sh
stage=$(mktemp -d "${TMPDIR:-/tmp}/latency.XXXXXX") &&
printf '%s\n' '{"private":true,"type":"module"}' > "$stage/package.json" &&
mkdir "$stage/jobs" &&
cp src/report.ts src/latency.ts src/latency.json "$stage/jobs/" &&
npm install --prefix "$stage" --ignore-scripts --include=optional --no-save --package-lock=false @primitivesystemsdev/sdk@0.2.1 esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/latency.ts --json)
```

After the npm download, `validate` builds locally without uploading anything.
Expect `mode` to be `offline` and `status` to be `preview`. Check the files
listed in the output, including `jobs/report.ts`. Ignore the local plan ID and
the suggested deployment command. You can discard `$stage` after review.

For a [hosted job](https://primitivesystems.dev/docs), review a fresh
deployment preview against the intended project and environment. Custom runs
use workspace credit. Once the run finishes, compare the returned JSON with
the direct call above. Keep the small example local if it already fits the
request.
