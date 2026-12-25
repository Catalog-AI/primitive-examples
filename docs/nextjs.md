# Move a slow Next.js export out of the request

Use a small, non-sensitive input to generate a private file. Keep the owner check in the web app. A worker that has to reach a live database or third-party service cannot do that here.

## Choose where to start

Working with a coding agent? [Preview the Next.js export guide](https://primitivesystemsdev.github.io/examples/skills/#first-nextjs-export) and pick the command for your project. It walks through saving the request and checking who can download the result.

- **New to workers?** [Run the offline exercise](#try-a-first-worker-without-npm). It needs no account and deploys nothing.
- **App and worker share a private disk that survives restarts?** Keep a [server-local worker](../examples/first-worker-package/README.md#leave-the-worker-running). A laptop or VPS can work.
- **Host discards local files?** [Try the private CSV app locally](#try-the-private-csv-app-locally), then [check the cost](#check-cost-before-deployment) before using the [hosted submission pattern](#submit-and-recover).

### Check a calculation you already have

Choosing a worker for a new app? [Try a stock forecast](../examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app) on your development machine. Keep the local queue there. Use `demo-1` for the finished request and `measure` for the staged job.

Before building the Next.js adapter, [compare your saved result with a staged job](first-worker.md#take-the-finished-calculation-to-a-serverless-app). With first-worker 0.14.0, this runs on your machine without an account or a paid run. The built-in CSV example won't work here. You need

- a succeeded request in the normal `first-job/` directory, made by a worker you trust
- a named export from one self-contained `.ts` file, unchanged since that request and free of imports and I/O
- the exact input bytes from that request, as a small JSON object of synthetic data. It can include [a batch of records with the same fields and types](../examples/bring-a-job/README.md#check-the-bundle)

Read the staged files before comparing, because the comparison runs them with your permissions. A match covers one input on your machine. Hosted behavior, access and cost still need their own checks. Before deploying, tighten the input schema and test valid and invalid inputs. Use your job's name, input, timeout and attempt limit in the estimate and submission examples below.

## Try a first worker without npm

In a separate checkout of the [Next.js starter](https://github.com/primitivesystemsdev/nextjs-background-jobs#try-the-worker-offline), review `first-export.mjs`. From that starter’s root with Node 24.20+ on the 24.x line, try the offline exercise.

```sh
node first-export.mjs
```

Two worker threads take turns computing the same export. Expect one saved CSV, 4,107 verified bytes and a denied read for another owner. The threads exit with the app. To test HTTP recovery across restarts with the SDK, continue below in the examples repository.

## Try the private CSV app locally

For a standalone App Router project, [download only the Next.js example with Create Next App](../nextjs/README.md#create-a-local-app). The guide installs locked dependencies and verifies the signed SDK and CLI. In `private-csv`, run `npm run validate` before `npm run dev`. The local worker should report `report` in offline preview mode. To test a lost response, run `npm run build && npm test` before starting the app. Expect one write, two process restarts and a verified 4,107-byte CSV.

## Start with the failing request

If the CSV generation alone exceeds the request deadline, move that computation behind a durable submission. Return HTTP 202 and a request ID while the job runs. Store the owner and exact input in Postgres so a new app instance can serve the next request.

- [Reproduce an interrupted submission](../saas-starter/README.md) with the Next.js SaaS Starter, signed sessions and Postgres.
- [Keep the result private after a deploy](private-downloads.md), even if a team member loses access during the download.
- [Compare a 20-minute TypeScript computation](typescript-cloud-run-jobs.md) with a container job. Its 30-minute timeout is separate from the two-minute example below.

## Check cost before deployment

The report in this repository has a 120-second timeout and up to three attempts. On an authorized prepaid project, use a server credential with read scope to confirm the target with `GET /v1/me`. Send this JSON to `POST /v1/estimates` on https://primitivesystems.dev.

```json
{"timeoutSeconds":120,"maxAttempts":3}
```

The maximum reservation is (120 + 60) × 3 = 540 seconds, or $0.054. A single launch billed for 60 seconds would consume $0.006 and release $0.048. The estimate spends nothing. Compare both availableSeconds and remainingProjectSeconds from `GET /v1/usage` to reservedSeconds. Recheck [pricing](https://primitivesystems.dev/pricing) and obtain approval before a chargeable run.

## Submit and recover

[Deploy the report](https://primitivesystems.dev/docs/cli) to a development project with explicit permission. In your own Next.js app, install the [signed SDK](https://primitivesystems.dev/docs/install). Keep a separate read and run key on the server. This helper assumes you already authenticated the owner, checked that the input is synthetic and stored one stable request ID with that owner and payload.

```ts
import { Jobs } from "@primitivesystems/sdk"

export async function submitDemo(requestId: string) {
  const apiKey = process.env.JOBS_API_KEY
  if (!apiKey) throw new Error("Missing server credential")
  if (!requestId) throw new Error("Missing saved request ID")
  const jobs = new Jobs({ baseUrl: "https://primitivesystems.dev", apiKey, retries: 0 })
  const run = await jobs.runs.create("report", {
    input: { accountId: "demo", month: "2026-11" },
    idempotencyKey: requestId
  })
  return run.id
}
```

Persist the attempt before sending and enforce the same limit on redelivery. Save the run ID against the authenticated owner before returning HTTP 202. If the response is lost, [reuse the same key and input](https://primitivesystems.dev/guides/idempotency) only when starting the first run now would still be acceptable. Otherwise [keep the request unresolved](https://github.com/primitivesystemsdev/typescript-sdk#what-can-i-do-after-a-lost-response). A replay is a separate run.

## Check the result

Stop your development web server after acceptance. Restart it and retrieve the original run through the same signed-in account. Verify the file length and digest against the local test. Try a different signed-in account and confirm the app denies access. Protect the status route as well as [the download](https://primitivesystems.dev/guides/private-downloads).

For the full example with a local owner session, progress updates and an intentionally slow worker, see [the 30-minute walkthrough](https://primitivesystems.dev/examples/nextjs-csv).
