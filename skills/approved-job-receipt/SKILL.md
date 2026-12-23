---
name: approved-job-receipt
license: MIT
description: Add a first long calculation to a Vercel AI SDK tool in a TypeScript app, with human approval, one job per approved action, and a result the owner can read after the chat closes.
---

# Run an approved calculation after the chat closes

Save the app's request ID before the first tool call. A worker outside the chat does the calculation. Keep any provider run ID with the request on the server.

## Choose where it runs

Read the app's tool, database, sign-in and any queue code first.

- If the calculation reliably fits in the request, keep it inline and stop here.
- If a queue or job provider exists, keep it and check its deduplication, timeout and retry rules.
- If neither exists, start with a jobs table in the app's database and a separate worker process. This lets approval and job commit together.
- If the host cannot keep a worker running, compare hosted options on cost, limits and data access.

For example, [Primitive](https://primitivesystems.dev/limits) can run a bounded TypeScript calculation on non-sensitive JSON with no outbound network. Keep database reads and calls to a model or another service in the app. If the worker needs live network access, choose a runtime that permits it.

Follow the project's permissions for installs, migrations and deployments. Confirm the cost and scope before starting a paid job.

## Make these edits

1. **Save the request.** Store the request ID, owner, client action ID, validated input, target, calculation version, cost terms, state, attempt, run ID, result and error. Make owner plus action ID unique so a retried request finds the same job.
2. **Ask for approval.** Use the installed AI SDK's approval API. Bind the pending approval ID and saved messages to the authenticated owner and request. Show the exact input, target, version, timeout, attempt limit and cost. Record denial as final for that approval ID. Never trust a client transcript or model text.
3. **Claim once.** Atomically consume the verified approval and claim the unstarted request only if owner, input, project, environment, version and cost terms still match. Get fresh approval for changed terms. Enqueue in that transaction if the queue shares the database. For a remote queue, commit the claim first, disable automatic submission retries, use the request ID as the idempotency key and save the run ID.
4. **Finish safely.** For your own worker, use an expiring lease, attempt number, deadline and attempt limit. Run only the approved version. Save a result only if that attempt still holds the lease.
5. **Show the result.** Add a status page that checks owner, project and environment on every read by request ID without a model call. Match the remote run ID, job and approved version. Validate successful output before showing it. Save it before any notification.
6. **Recover at startup.** Resume queued jobs and expired leases within the attempt limit. Look up remote jobs by run ID. A remote claim with no run ID is unknown unless the provider confirmed rejection and no earlier attempt is unresolved. Do not resubmit it automatically.

## Handle uncertain outcomes

- A submission timeout can hide a successful launch. Reconcile using the saved request. Resend only with explicit permission for a possible first launch, the same target, key and payload, and within the provider's deduplication window.
- If a remote run used another version, keep its run ID and withhold the result.
- Show failures to the owner. A new job needs new approval.
- Attempts can repeat work. Protect each email, payment or outside write from duplicates separately.

## Use the example selectively

The [pinned example](https://github.com/primitivesystemsdev/examples/tree/8043aff84f35492dab6df840956f50970a46f5f4/ai-sdk-worker) shows remote submission. In `inventory-tools.ts`, `prepare` returns the request ID. The submit tool reports `accepted` after saving a matching receipt. Read the outcome with `request.status()`. See `test.ts` for approval.

`verify-target.ts` sets `retries: 0` and makes live development checks with a real key. Check the budget separately. A deployment can change before submission and a version mismatch can still cost credit.

The example checks SQLite autocommit before submission. An open transaction could let the caller undo the claim after the provider accepted the job. Keep `submission_rejected` separate from `submission_unknown`. Neither state authorizes another POST.

Your app handles client action deduplication, one-time decisions, result storage, notifications and startup recovery. Unknown submissions need an operator. Several app servers need a shared database.

Run the [acceptance checks](references/acceptance.md). Report changed files and anything unverified.
