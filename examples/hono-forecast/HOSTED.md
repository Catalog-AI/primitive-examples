# Did the hosted forecast match the local answer?

A shop gets a 6.23% stockout risk on a laptop. It wants to try the same calculation away from its web server. After the server restarts, the shop should be able to check that one run without paying to repeat it.

[hosted.mts](hosted.mts) adds a read-only Hono route for a **previously saved trial**. The route checks the run and its evidence against the original local answer. You can try the whole comparison without an account.

## Try the comparison without an account

From the root of this checkout, use Node 24.24+ on 24.x, npm 11 and Bash or Zsh. Read [the route tests](hosted.test.mts) and [the comparison](compare.test.mts). The command creates a private temporary project and downloads Hono and the Primitive SDK from npm. After installation, the tests use synthetic sessions, an in-memory database row and simulated API responses. They open no port and start no hosted job.

```sh
(
  umask 077
  demo=$(mktemp -d "${TMPDIR:-/tmp}/hono-forecast.XXXXXXXX") || exit 1
  printf 'Test folder %s\n' "$demo"
  mkdir -p "$demo/examples/hono-forecast" "$demo/examples/bring-a-job" &&
  cp examples/check-job-input.mjs "$demo/examples/" &&
  cp examples/bring-a-job/forecast-route.ts examples/bring-a-job/hosted.mjs "$demo/examples/bring-a-job/" &&
  cp examples/hono-forecast/hosted.mts examples/hono-forecast/hosted.test.mts examples/hono-forecast/compare.test.mts "$demo/examples/hono-forecast/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --prefix . --workspaces=false --ignore-scripts --no-save --package-lock=false hono@5.0.5 @primitivesystemsdev/sdk@0.2.3 &&
  node --test examples/hono-forecast/hosted.test.mts examples/hono-forecast/compare.test.mts
)
```

Look for **one request goes from 202 pending to 200 matched**. The test checks the same request twice. Both reads leave the saved row unchanged. If the service reports 624 stockouts instead of 623, the client gets 409 and no result. If access changes during a read, it gets 404.

## Check a saved run in your app

[Compare the local calculation first](SERVERLESS.md). A live trial needs a separately approved upload and budget. If a run already exists, keep its receipt. [Save the trial](../bring-a-job/FORECAST.md#save-the-trial) describes the PostgreSQL table, the approved target and the separate server task that can submit one run.

For the read path, keep the same server-only file layout as above. Also copy [hosted.d.mts](../bring-a-job/hosted.d.mts) beside `hosted.mjs` for TypeScript. Use Node with TypeScript support or a build that resolves the source extensions. Install the same Hono and SDK versions in your app. Mount this on a separate path from the local worker.

```ts
import { hostedForecastRoutes } from "./examples/hono-forecast/hosted.mts";

app.route("/trials", hostedForecastRoutes(query, authorizeForecast));
```

- Give `query(sql, values)` a read-only PostgreSQL connection to the shared table.
- On each call, `authorizeForecast(request, id)` must verify the current session and access to that trial. Return `null` to deny, or `{ owner, target, readKey }` from trusted server state. Use the exact reviewed [target](../bring-a-job/hosted.d.mts) and a project key with only read access. Keep keys, SQL parameters and session headers out of logs.
- The server checks access again after reading the run. Set request deadlines and rate limits in your app. Clear the displayed result on a session or trial change.

Use `GET /trials/:id` with your **app request ID**. A worker key or a hosted run ID won't identify that row. Only `200 matched` includes the local result, with `trials`, `stockouts` and `totalShortfall`. For `202 pending`, check the same URL later. On any other response, [check the trial status](../bring-a-job/FORECAST.md#mount-a-read-only-route) before doing more work. The [local polling client](watch.mjs) expects a different response shape.
