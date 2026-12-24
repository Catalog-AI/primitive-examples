# Does this forecast need a longer timeout?

The warehouse starts each year with 100 units in reserve. Ten units arrive every morning. Each day customers ask for between zero and 20. How often does the warehouse run short at least once during the year?

A hundred million simulated years means 36.5 billion days. The first version took **14 minutes 53 seconds** on one Mac. That's close to the [15-minute ceiling for a Netlify Background Function](https://docs.netlify.com/build/functions/background-functions/). Before moving it, we changed the arithmetic.

## What changed

The [original job](../jobs/stock-year.ts) uses a 64-bit integer to generate a repeatable series of daily orders. The [local version](forecast.ts) keeps two 32-bit words and passes the carry from the low word to the high one. It generates the same orders. Both reset the stock at the start of each year and keep the demand sequence going.

| Local run | Elapsed | Years with a stockout |
| --- | ---: | ---: |
| Original calculation with `BigInt` | 892.85 s | 37,055,202 |
| Two 32-bit words | 208.53 s | 37,055,202 |
| Saved request in a separate Node worker | 214.12 s | 37,055,202 |

One completed run per row on an arm64 Mac with Node 24.24.0, reserve 100, seed 41 and 100,000,000 years. We stopped an earlier attempt when the machine reported memory pressure and excluded it. The first two timings cover the calculation. The last includes starting the worker and saving the result to SQLite, with the request already queued. A separate check tracked peak cumulative demand above replenishment using unsigned 64-bit arithmetic and got the same count.

These are local timings for one synthetic input. Measure startup, storage and variation on your target host. If the shorter calculation fits a Background Function with room to spare, keep it there. If the job needs to survive a request on a single server with persistent storage, try the worker below. For a longer self-contained TypeScript job on a host with temporary storage, [check the saved receipt design](../README.md#connect-an-existing-netlify-app). That example still uses the original job. Replacing a deployed calculation needs its own version and approval.

## Try a small job first

From the examples repository with Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11, review [the calculation](forecast.ts), [the tests](forecast.test.mjs) and [the CLI](../../first-worker-package/README.md). In Bash or Zsh, use a private directory on a local disk. npm downloads the CLI. The calculation runs on your machine.

```sh
trial=$(mktemp -d "${TMPDIR:-/tmp}/stock-check.XXXXXXXX") &&
cp examples/netlify-forecast/local/forecast{.ts,.test.mjs} "$trial/" &&
cd "$trial" &&
node --test forecast.test.mjs &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init --from ./forecast.ts#forecast &&
pwd
```

Stop on error. Save the printed path. The tests compare both approaches on a range of inputs, including the reserve needed to prevent a stockout and the boundary between batches. They also check cancellation. Now save two requests.

```sh
printf '%s\n' '{"seed":41,"reserve":100,"years":1000}' > small.json &&
printf '%s\n' '{"seed":41,"reserve":100,"years":100000}' > batch.json &&
node first-job/worker.mjs request sample-1 < small.json &&
node first-job/worker.mjs request warehouse-1 < batch.json
```

Both should be pending. Close the terminal if you like. In the same directory, check the saved input and work on just the second request.

```sh
node first-job/worker.mjs confirm warehouse-1 < batch.json
```

Continue only for `pending`. On `succeeded`, skip to reading the result. On a conflict or error, stop and check the original ID, directory and input.

```sh
time node first-job/worker.mjs work-next --id warehouse-1
```

```sh
node first-job/worker.mjs result warehouse-1 &&
node first-job/worker.mjs confirm sample-1 < small.json &&
node first-job/worker.mjs summary
```

Expect **37,144** years with a stockout. The older request is still pending. The summary shows one pending and one completed. The worker can repeat a calculation if it stops before the result commits. Keep the calculation free of external effects.

To time just the faster calculation on the same input, run it directly from this directory. This leaves the saved requests alone.

```sh
node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import { forecast } from "./forecast.ts";
const input = JSON.parse(readFileSync("batch.json", "utf8"));
const signal = AbortSignal.timeout(1800000);
const start = performance.now();
const result = await forecast(input, signal);
console.log({ ...result, elapsedMs: Math.ceil(performance.now() - start) });
JS
```

## Reproduce the large run

This can occupy one CPU core for several minutes. In a new private directory, repeat the setup and change only the `years` value for `batch.json` to `100000000` **before** saving either request. The 1,000-year sample stays the same. Reusing a request ID with different input in the original queue returns a conflict.

For the original calculation, follow [the direct timing example](../README.md#measure-your-calculation-first) in a separate copy with the SDK installed. Change `years` to `100000000` and `AbortSignal.timeout(60000)` to `AbortSignal.timeout(1800000)`. Allow up to 30 minutes. No Netlify deployment or Primitive account is involved.
