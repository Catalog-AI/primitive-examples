# Recover a background job from a TanStack Start server function

A store wants to estimate how often 300 units will last the month. A POST
starts the forecast and the customer can leave the page. What should
the page show if the worker accepts the request but the reply never arrives?

## Try it locally

Use Node 24.20+ on the 24.x line and npm 11 in this directory.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run preview
```

Open the printed loopback URL. No account, API key or hosted run is involved.

1. Select **Save this snapshot**, then **Start forecast**. The test service
   records the request and deliberately closes the connection.
2. Reload the page. It still offers **Recover this request**. Reloading only
   reads the saved state. A separate browser session starts with no snapshot.
3. Select **Recover this request**. The same key and input recover the original
   receipt. Select **Check status** if needed. Four seconds after the initial
   acceptance the fixture returns 49,415 stockouts in 100,000 months.

## Follow the request

- [Server functions](src/functions.ts) expose two POST actions and a read-only
  GET. The [route](src/routes/index.tsx) invalidates the loader after an action.
- [Server state](src/forecast.server.ts) assigns one request key per session
  for this fixed input. An HttpOnly cookie selects the record. The client
  supplies neither a job name nor a run ID. Once a receipt exists, checking
  the result only reads that run.
- The [loopback service](src/simulator.server.ts) exercises the real
  `@primitivesystemsdev/sdk` HTTP client with automatic retries disabled. It
  serves a fixed result matching the [inventory job](../jobs/inventory.ts).
  The delay simulates work. To run the calculation, follow the
  [inventory instructions](../docs/inventory.md).
- [The test](check.mjs) drives the compiled server functions with two cookie
  jars, inspects SDK requests and checks server-rendered HTML and browser
  assets. Its RPC serialization and asset names depend on the locked versions.

## Before using real data

This single-process demo holds up to 100 sessions in memory. Restarting it
loses all records. Keep it on loopback. In production, authenticate each
caller, check ownership on every read and write, and persist the input,
job version and unique request key before submitting. Save the returned run
ID on that same record. Use a server-only project credential. Distinguish
definitive rejections from uncertain transport failures and respect the
provider's replay window before retrying.
