# A background worker for a Meteor Method

Pick a delivery route, stop Meteor and let a second Node process find the
shortest round trip. Restart Meteor and check the same route to see the result.

[Meteor can resend a Method](https://docs.meteor.com/tutorials/methods/methods)
if the connection drops before the reply. A fresh job ID on every call would
queue the calculation twice. Here each of two shared, synthetic routes has
one ID. Repeating the Method recovers its saved request or result.

## Try it on one machine

Use macOS or Linux, a private writable checkout of this repository,
[Meteor 3.6.4](https://docs.meteor.com/about/install.html) and Node 26.15.1.
Meteor and npm fetch dependencies on first use. Check that both `node --version`
and `meteor node --version` in the app directory report v26.15.1 before you
start the server. The worker uses local SQLite.
It needs no account or API key.

From the repository root, review [tour.mts](tour.mts) and run setup once.
Stop on error. Setup creates `first-job/` and refuses to overwrite it.

```sh
cd examples/meteor-routes &&
node ../first-worker.mjs --init --from './tour.mts#plan' &&
node first-job/worker.mjs check-module &&
cd app &&
meteor npm install --ignore-scripts
```

The generator here is [Primitive's first-worker](../first-worker-package/README.md).
Keep [the Node helper](route-client.mjs) beside `first-job/`, outside the
Meteor bundle. Meteor rewrites module imports, so the Method starts this
short-lived helper to load the generated ES module directly in Node. Review
the helper and `../first-job/job.json` from the app directory before starting.

1. From `examples/meteor-routes/app`, run

   ```sh
   BIND_IP=127.0.0.1 ROUTE_QUEUE="$PWD/../first-job" meteor run --port 127.0.0.1:3000 --app-port 127.0.0.1:
   ```

2. Visit [the app](http://127.0.0.1:3000). Select **Plan 12 stops**, then
   **Check 12 stops**. Both should show **12 stops · saved**. Stop Meteor
   with Ctrl+C.
3. In a separate terminal, from `examples/meteor-routes`, run

   ```sh
   node first-job/worker.mjs serve
   ```

   Wait for `Completed 1.` Leave the worker running. Keep the project directory and its
   SQLite database in place.
4. Restart Meteor with the command in step 1. Reload the page and select
   **Check 12 stops**. Expect **46 blocks instead of 122**. Repeating the call
   leaves the worker's completion count at one.
5. Try **Check 16 stops**. On a fresh setup it shows **Route unavailable**
   and the worker stays idle. Select **Plan 16 stops**. After `Completed 2.`,
   use **Check 16 stops** to see **50 blocks instead of 138**. Stop both
   processes with Ctrl+C.

## What the Method saves

[The server](app/server/routes.mjs) accepts only 12 or 16. The helper picks
the coordinates, serializes them in order and calls `requestJobChecked` with a
versioned ID. This also checks the input on a retry. A mismatched request
gets an error before it can read a stale calculation.

Lost the reply? Use **Check** for that route. `routes.check` calls
`readJobStatusChecked` with the same ID and bytes. It never queues work.
If the trip is unavailable, check that Meteor is using the original queue.
**Plan** can create a new request on an empty disk. Meteor can also retry
an outstanding Plan call automatically.

The worker keeps the best distance for each current stop and set of stops
left to visit. The number of sets doubles with every extra stop. The limit
of 16 keeps this example small. Keep trivial calculations in the Method.
The worker can repeat a calculation after a crash, so keep it free of
side effects such as billing a customer.

## Adapt it

- Store `first-job/requests.sqlite` on persistent local disk. A single
  Meteor server and a separate worker process on that host need access to
  the same trusted directory. The server must be able to start Node child
  processes. Ephemeral or separately scaled web instances won't share this queue.
- The two routes are public fixtures. Before accepting real deliveries,
  authenticate the caller, authorize every read and write, scope IDs by owner
  and route revision, and add request limits. Keep private addresses out of
  this demo.
- Finish pending work before editing the calculation. Use a new queue for
  changed code and a new ID for changed coordinates. Keep the old queue
  for old results.

## Check the retry offline

From `examples/meteor-routes` in this checkout, run
`node --test routes.test.mjs`. The test captures the registered Method,
drops a reply, repeats it and runs the actual worker in a temporary queue.
It also checks that changed input can't return a stale trip. The test
doesn't start Meteor or simulate a real connection loss.
