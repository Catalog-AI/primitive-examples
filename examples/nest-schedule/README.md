# What if a NestJS cron job loses the reply?

A warehouse wants to know whether 160 orders will fit into 720 minutes of
packing time. Two instances of the same Nest app run the scheduler. Instance A
submits the calculation, loses the reply and shuts down. Should B submit again?

Try the handoff with Node 24.20+ on the 24.x line and npm 11. From the repository root:

```sh
cd examples/nest-schedule
npm ci --ignore-scripts
npm test
```

Installation downloads public packages. The test itself needs no internet,
account or credentials. It starts two Nest application contexts in one process,
opens separate connections to a temporary SQLite file and fires the registered
cron job manually. The timer stays disabled. The real Primitive SDK calls a
local `fetch` fixture. A Node worker thread runs [the calculation](shift.ts).

## Follow the handoff

[The scheduler](schedule.ts) uses two keys with different lifetimes.

- `packing:shift` is the stable Nest lock key. `@OnOneInstance()` decides
  which instance can run the tick. In the pinned locks release, B still skips
  a tick immediately after A closes. The test advances Nest's manual clock by
  two seconds and checks that the lease owner changed.
- `shift:2026-10-12:revision-1` identifies one approved calculation. Both
  instances read that plan. A commits `uncertain` before submitting it. B
  leaves it alone, even after winning the lease.

[The test](schedule.test.ts) then models a separate decision to approve the
same request again. It rejects a changed environment and a different active
version. With the approved target restored, the fixture sees two identical
submissions and returns the original run ID. The saved receipt still says
`queued`. Only after the worker finishes does a status read return
`succeeded` and **4,915 late shifts out of 10,000**. The packing times are
synthetic, from two to seven minutes per order.

## Reuse the pattern

For this small computation, staying local is reasonable. To adapt the scheduler
for a longer job, give each approved shift revision its own immutable key and
inputs. Commit the claim in your shared application database before sending
the job. The example uses a dedicated SQLite connection and refuses to submit
inside a transaction. Otherwise a rollback could make an accepted job look
ready to submit again. Use a shared
[Nest lock store](https://docs.nestjs.com/reliability/locks) across processes.
The in-memory store here coordinates only this test. Keep `retries: 0` on
the SDK client if each submission attempt needs separate approval.

If you have a saved run ID, read it. For an uncertain submission, check the
original project for a receipt and rule out calls still in flight. Reuse the
exact key and inputs only if starting that work now is still approved and
the original idempotency record is still within its lifetime. The first request might never have arrived.
A hosted submission can cost money. The version check happens before the
request and cannot prevent a concurrent deployment.

This example covers one shift and a simulated provider. It does not schedule
missed dates or test hosted deduplication. For a backlog, see the
[daily inventory example](../../docs/daily-inventory.md).
