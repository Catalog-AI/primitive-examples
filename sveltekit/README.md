# Start a worker from a SvelteKit form without losing the receipt

Two tabs submit a stock plan. The first request reaches the worker, but
the reply is lost. Can a refresh, a stale tab or an application restart
accidentally start the work again?

This example runs the [reorder calculation](../worker-pilot/reorder/policy.mjs)
in a local process separate from SvelteKit. Keep both directories in the
checkout. The published Primitive SDK talks only to a loopback test service.
No account, API key or hosted job is needed.

Starting with `sv create`? [Add a local invoice worker to a fresh SvelteKit app](../examples/own-function/sv/README.md#start-a-fresh-app)
to save from a form, stop Vite and finish the job in another process.

## Try it

Use Node 24.20+ on the 24.x line and npm 11. From this directory, run

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

1. Open the printed URL. Sign in as a new demo user. Duplicate the tab
   while the demand selector is visible.
2. Choose **Mixed demand** in the first tab. Select **Compare rules**.
   The local service accepts the request and deliberately drops its reply.
3. Submit **Only 16 items selling** from the other tab. The action returns
   HTTP 409 and leaves the original choice intact.
4. Press Enter in the terminal to restart SvelteKit. Reload the first
   tab and select **Recover the saved request**. The worker compared 768
   rules over 192 days for 256 items. Its winning rule orders 22 units
   when stock reaches 10 or less.
5. Press Enter again and reload. The app reads the saved run ID. Ctrl+C
   stops the entire demo and removes its temporary database.

A separate browser session gets its own demo user. For the second snapshot
the winning rule orders 30 units at zero stock.

## What to copy

- [The form](src/routes/+page.svelte) works with plain HTML. SvelteKit 3's
  `{@attach enhance()}` adds progressive enhancement.
- [Named actions](src/routes/+page.server.js) validate the choice and
  redirect with HTTP 303 after a successful POST. A GET only reads state.
- [Server code](src/lib/server/reorder.js) uses SQLite to reserve one plan
  per demo user before submitting. Duplicate submissions reuse that record.
  Only the recovery action can resend an unresolved request, with the
  original key and input. The browser never chooses an owner or run ID.
- [The test](demo/restart.test.mjs) exercises the built Node adapter, both
  form response formats, conflicting tabs and two application process
  restarts. [The launcher](demo/local.mjs) keeps the simulated worker alive
  while the app restarts.

Keep this demo on loopback. Its sign-in only creates synthetic users.
The launcher and worker are test fixtures. For a real app, use your own
authenticated session, durable storage, a project key held on the server
and a deployed job. Scope each unique reservation to the owner and
approved revision. Distinguish a definitive rejection from a lost reply
and check the provider's replay window before retrying. Restarting the
entire demo discards its state.
