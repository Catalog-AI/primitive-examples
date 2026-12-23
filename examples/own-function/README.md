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
