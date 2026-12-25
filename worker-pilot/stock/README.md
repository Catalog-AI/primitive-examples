# Forecast stock with a background worker

How much stock will last 30 days? The [live demo](https://primitivesystemsdev.github.io/examples/stock/) tests your answer against 100,000 simulated months.

## Browser or worker?

Stay in the browser for a sample this small. Use a worker when a larger forecast must finish after the tab closes. Save the request first, and the caller can retry with the same key to recover a lost reply.

## Run the job

Download the [13,192-byte zip](https://github.com/primitivesystemsdev/epic-stack-with-primitive/releases/download/restock-worker-1f20cf6b/restock-worker-1f20cf6b.zip) and compare the SHA-256 below before unzipping. The [release notes](https://github.com/primitivesystemsdev/epic-stack-with-primitive/releases/tag/restock-worker-1f20cf6b) also explain how to check the file on Linux.

```sh
shasum -a 256 restock-worker-1f20cf6b.zip
# 2e223ad5d7618dbdf2f54f1e3c82cf6fbed18e86de9a9310dffa9e366b39f8aa
```

Unzip it and open a terminal in `restock-worker`. With Node 22.24.0 or 24.24.0, everything runs offline without installing packages.

```sh
node --experimental-strip-types --input-type=module -e 'import {forecast} from "./jobs/inventory.ts"; console.log(JSON.stringify(forecast({stock:354})))'
```

Expected output

```json
{"trials":100000,"stockouts":4965,"totalShortfall":71602}
```

## Check the numbers

Each month starts with the same stock. The job uses seed 41 and draws daily demand from the integers 0 to 20 for 30 days. Demand has to **exceed** starting stock to count as a stockout. Real shops need a model fitted to their own demand.

| Stock | Stockouts | Total shortfall | Months covered |
| ---: | ---: | ---: | ---: |
| 353 | 5,287 | 76,889 | 94.713% |
| 354 | 4,965 | 71,602 | 95.035% |

Adding one unit removes one missing unit from every month that ran short.

```text
totalShortfall(s) - totalShortfall(s + 1) = stockouts(s)
76,889 - 71,602 = 5,287
```

## Test a lost reply

From `restock-worker`, run

```sh
node --experimental-strip-types --test tests/mocks/inventory-job.test.mjs
node --experimental-strip-types tests/mocks/check-restart.mjs
```

The first command runs 13 checks. In the second, the caller loses its first reply. A worker finishes the forecast for 300 units and the caller recovers that result. Its local mock uses a temporary SQLite database and cleans up afterwards.

## Rebuild the demo

Use Node 22.24.0 or 24.24.0 in a POSIX shell at the examples repository root. No dependencies to install.

```sh
node --test worker-pilot/stock/*.test.mjs
demo_dir="$(mktemp -d "$HOME/stock-demo.XXXXXXXX")" &&
  node worker-pilot/stock/build.mjs > "$demo_dir/stock.html" &&
  echo "$demo_dir/stock.html"
```

Open the printed path in your browser. Change the starting stock and the target. The page shows a command to queue that quantity in a separate process. The npm CLI’s built-in `--init --forecast` example uses a smaller sample of 10,000 months and starts with 350 units.

## Next steps

- Set `stock`, `seed` and `trials` in the related [TypeScript job](../../jobs/inventory.ts), described in the [inventory guide](../../docs/inventory.md).
- Run the calculation in a separate process with `first-worker` and the [Epic Stack guide](https://github.com/primitivesystemsdev/epic-stack-with-primitive/blob/1f20cf6b0897892623cc7aa2791b94a9e1c6dd5f/README.md#run-the-forecast-with-a-local-worker).
