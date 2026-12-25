# Check a Hono forecast after a lost POST reply

A shop approves a stock forecast for November. The app saves the request, then exits without reading the reply. A fresh Hono process can check the same approval with GET before anyone runs the calculation.

## Try it on one private disk

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and a POSIX shell. The app and worker need the same persistent local disk. This example uses Hono’s `app.request()` with test sessions. It opens no port.

Start in a fresh checkout. Keep any older worker and its queue intact. Versions through 0.21.0 don’t generate this handler.

```sh
cd examples/hono-forecast &&
npm install --prefix . --ignore-scripts --no-save --package-lock=false hono@5.0.5 &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --init --forecast
```

In `forecast-worker/`, review `forecast.ts`, `sample.json` and `first-job/`. The worker runs with your permissions. Skip the generator’s separate `demo-1` commands. From `examples/hono-forecast`, save once and discard the response.

```sh
node visit.mts save
```

Close the shell. Open another in the same `examples/hono-forecast` directory and check the request without submitting it again.

```sh
node visit.mts read
```

Expect `202 pending`. With no other worker running, pick up just that approval with its original bytes. Read the forecast from a fresh process.

```sh
node forecast-worker/first-job/worker.mjs work-checked bf7385b4635e49938898853697a583d2 --timeout-ms 60000 < forecast-worker/sample.json &&
node visit.mts read
```

Expect `200 succeeded, 6.23% stockout risk`. The [test client](visit.mts) also checks that another user and a reader who loses access during the lookup both get 404.

If pickup times out or its reply disappears, the result may already be saved. Run `node visit.mts read` first. If pending, wait for the old worker to stop and check again before retrying pickup. On 409 (conflict) or 503 (unknown), check the original approval, queue and disk. Never use another POST to find out what happened.

## Mount it in your app

[Add the React buttons](REACT.md) once your server has the routes below. The user can close the page and check the same job when they come back.

Keep [routes.mts](routes.mts) beside `forecast-worker/` outside the public web root. Leave `visit.mts` out of the server. Supply three callbacks from your app.

```ts
import { forecastRoutes } from "./routes.mts";

app.route("/forecasts", forecastRoutes({ getSession, validCsrf, findApproved }));
```

- `getSession(request)` authenticates the request each time and returns a session with a stable `userId`, or `null`.
- `validCsrf(request, session)` verifies the write against that session, for example using a CSRF header. POST and GET at `/forecasts/:revision` take no body.
- `findApproved(owner, revision, action)` checks the current user’s permission for that revision and action (`save` or `read`). Return `null` to deny. Otherwise return the same `{ key, input }` from your store. Assign a globally unique opaque key per owner and approved revision. Keep the exact validated JSON bytes as a `Uint8Array` alongside it. Never accept the key or input from the caller.

Before returning a completed forecast, both methods confirm the same owner still has read access to the same key and bytes. The response includes only the status and percentage. Set request deadlines and rate limits in your server and run the worker separately.
