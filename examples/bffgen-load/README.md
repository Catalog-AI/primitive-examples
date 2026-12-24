# Check both BFFGen sources before planning a load

A dispatch dashboard can show vehicle capacity while the order service is
down. A load planner needs both. A [BFFGen aggregate](https://github.com/RichGod93/bffgen/blob/b6abdce6d93007de1dc9270e75f6d1e8c9951cf1/docs/NODEJS_ROUTES.md#aggregates)
can answer 200 with `data.orders: null` and an error in `sources.orders`.
Treating that as zero parcels would give the wrong answer.

[The demo](demo.mjs) calls your generated Node aggregate twice with in-memory
sources. It refuses a partial 200, then saves the complete weights. A separate
worker finds the heaviest subset that fits without splitting any parcel.
Keep small plans inline. The search can take up to `parcel count × capacity in grams`
steps. It models weight only and takes no dispatch action.

## Try it in a private development copy

Use an existing trusted BFFGen Express or Fastify app with its dependencies
and `src/utils/upstream.js` exporting `aggregate` (runtime 4). The demo
loads the app’s runtime and logger. No server or credentials are needed.
Use Node 24.24+ on 24.x or 26.15.1+ on 26.x with npm 11.

From this example directory, set `app` to the app root. Review the two scripts.
The last command downloads the pinned worker. Keep the printed path.

```sh
app=/absolute/path/to/your/bff
trial=$(mktemp -d "$HOME/load-plan.XXXXXXXX") &&
  cp demo.mjs load.mjs "$trial/" &&
  (cd "$app" && node "$trial/demo.mjs") &&
  cd "$trial" &&
  pwd &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --from './load.mjs#bestLoad'
```

An upstream 404 warning is expected. Inspect `wave-7.json` and
`first-job/job.json`. Save one request, discarding its reply.

```sh
node first-job/worker.mjs check-module &&
  node first-job/worker.mjs request wave-7 < wave-7.json > /dev/null
```

In a fresh terminal, return to the printed directory. Check the original
bytes without resubmitting.

```sh
node first-job/worker.mjs confirm wave-7 < wave-7.json
```

On `pending`, run `node first-job/worker.mjs work-next --id wave-7` once.
After `succeeded`, run `node first-job/worker.mjs result wave-7`. Stop on
errors or `conflict`, even on exit code zero. Expect indexes `[1,2]`.
The 5,500 g and 4,500 g parcels fill 10,000 g exactly. Taking the heaviest
parcel first leaves 800 g unused.

## Use an approved snapshot

For an existing authenticated dashboard, these are example sources for an
aggregate at `/api/dispatch/:wave` with `requiresAuth: true` and backends
named `fleet` and `orders`.

```json
[
  { "backend": "fleet", "as": "vehicle", "path": "/vehicle/:wave", "required": true },
  { "backend": "orders", "as": "orders", "path": "/orders/:wave", "required": false }
]
```

Use [loadInput](load.mjs) on the trusted server reply after checking the
operator’s access to this immutable wave. Call `loadInput(approvedWave, status, body)`
with the HTTP status and parsed body. Both sources must name that wave. Vehicle supplies
`capacityGrams` and orders supplies an ordered `parcels` array of distinct
string IDs and whole-gram weights (`id`, `grams`). An empty array is valid.
Use at most 512 parcels and 1–1,000,000 g per weight or capacity.

Queue only the projected numbers on a private persistent host. Store the
owner, unique request ID, original bytes and ordered parcel IDs in your app
before submission. Recheck access on read. Map the zero-based indexes to
those saved IDs. The queue cannot distinguish two parcels of equal weight.
Never substitute a refreshed list or reuse a request ID for a revised wave.
