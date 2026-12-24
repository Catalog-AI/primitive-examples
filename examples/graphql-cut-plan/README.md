# Did my GraphQL mutation run after a 504?

A shop needs to cut six pieces from length-10 bars. The gateway times out
before the customer sees a reply. Submitting a new order could queue the
same calculation twice.

Save the request in the [mutation](schema.mjs). Let a separate worker
[find the fewest bars](plan.mjs) and save the result. The [Apollo client](client.mjs)
can then recover the original request even if it missed the receipt.

## Try it

Use macOS or Linux with npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x.
Review the [locked packages](package-lock.json) and the calculation first.
Run these commands in this directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund && npm test
```

The [test](gateway.test.mjs) creates a temporary SQLite queue. Apollo Client
sends real HTTP requests through a test gateway to GraphQL.js over private
Unix sockets. The gateway injects the failures at known points. No account,
public port or external API is needed. The test removes its files on exit.

1. The mutation saves `batch-7`. The gateway returns an HTML **504**.
   Apollo retries once. The client disconnects before the second reply.
   Both submissions left **one pending request**.
2. A fresh client repeats the original mutation and gets the pending receipt.
   Changing the cuts under that ID returns `CONFLICT`.
3. A separate Node process computes the plan and exits. With the worker
   script temporarily unavailable, the query returns **HTTP 200 with a
   GraphQL error**. The client keeps the status unknown. A different shop
   cannot read the result.
4. The original shop recovers two length-10 bars, `[6,2,2]` and `[5,3,2]`.
   The queue has one completed request. The next pickup is idle.
5. For a second order, the gateway returns a 504 **before forwarding**.
   No request reaches the queue. The client sees the same uncertainty.

## Adapt the pattern

Keep small calculations inline. This sample caps the search at twelve
whole pieces and ignores saw width. Use a worker when the search could
outlast a request and can safely run again after an interruption.

For your own local queue, start with no `first-job/` here and run once
after installation.

```sh
npm exec --offline --ignore-scripts --no -- primitive-first-worker --init --from './plan.mjs#plan'
```

Pass `schema` and `rootValue: resolvers(jobs)` to GraphQL.js, with `jobs`
imported from `./first-job/client.mjs`. Set `contextValue.shop` from the
authenticated session on every request. Use a stable, unique shop token of
1–24 lowercase letters or digits. The fixture supplies this identity itself.
Create a separate `cutClient({ uri, fetch })` for each session with your
app's authenticated transport. Stop it on sign-out.
Limit request size, operation cost and rate before exposing a GraphQL API.

- Persist the ID, stock length and ordered cuts together before submitting.
  A UUID without hyphens fits the 32-character ID limit. After an uncertain
  reply, call `submit` with that same intent. A status lookup alone cannot
  confirm which input was saved for an ID.
- Use `classify(error)` when an operation rejects. Stop on `INVALID` or
  `CONFLICT`. Keep an `UNKNOWN` outcome available for recovery. Only this
  checked mutation gets one automatic retry on 504. The client checks for
  cancellation before each send. Aborting cannot withdraw a saved request.
- After acknowledgement, use `read(id)` with a bounded polling interval
  and deadline. A pending plan has no bars. The resolver verifies the saved
  result against its receipt before returning it.

Review `first-job/job.json` and the calculation. After the app submits a
request, run `node first-job/worker.mjs work-next` from another terminal here
to pick up the oldest pending job. The [worker guide](../first-job.md)
covers running continuously. The server and worker need child processes
and a shared private disk on one machine that survives restarts. Ephemeral
serverless storage can lose this queue.
