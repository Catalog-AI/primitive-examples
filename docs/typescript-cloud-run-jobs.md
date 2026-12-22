# Where to run a 20-minute TypeScript simulation twice a month

A store wants a private CSV for each simulation. A request supplies a stock level, a seed and a trial count. The expensive part is pure computation. The user may close the tab.

**If the team already runs Google Cloud, start with Cloud Run Jobs.** Reuse the service account, container pipeline and private bucket. Choose [Primitive Systems](https://primitivesystems.dev/limits) when you want the job runtime and private output together, a TypeScript deployment fits, and you want to avoid maintaining a container image and bucket. In either case the app must remember who owns the request.

**Check whether the two simulations can wait for each other.** Primitive runs [one active attempt per project](https://primitivesystems.dev/limits). If both arrive at noon and each needs 20 minutes, the second file cannot be ready before 12:40, even with no queue or startup delay. For a 12:30 deadline on both, use a runtime with two available slots and measure end-to-end delivery.

## Compare the work

| Decision | Primitive Systems | Cloud Run Jobs |
| --- | --- | --- |
| Deploy | [TypeScript job](../jobs/inventory-report.ts) and [static manifest](../jobs/inventory-report.json). 30 minutes per attempt, two attempts. | Container image, service identity and [job configuration](https://cloud.google.com/run/docs/create-jobs). Increase the default ten-minute task timeout. |
| Read inputs | Up to 256 KiB of non-sensitive JSON. No general network access or native add-ons. | Configure IAM and networking for the services the container needs. |
| Deliver private files | Job calls `ctx.artifacts.put`. The app reads the successful run and verifies the selected file with `downloadVerified`. Up to 50 MiB of artifacts per run. | Write to a private object store. Decide the object key, generation precondition, retention and how your app authorizes downloads. |
| Keep results | [Run content retention](https://primitivesystems.dev/limits) defaults to seven days on new projects. Owners can choose one, three or seven days for new runs. | Configure an object lifecycle that matches how long customers need access. |
| Outgrow this sample | Choose another runtime for native packages, network access or more than one hour per attempt. | A general container can use native packages. CPU tasks can run for up to seven days. |

## What if the launch response gets lost?

Save the logical report ID, owner, inputs and model version before sending work. A client timeout can happen after the service accepts the job.

- **Cloud Run Jobs.** The [launch API](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.jobs/run) returns an operation and lists no caller idempotency key. Pass a stable report reference. Check for the original execution and a verified result before launching again. A [generation precondition of zero](https://docs.cloud.google.com/storage/docs/request-preconditions) can keep a second writer from replacing a live object. It cannot prevent a second execution or its compute cost. If the write conflicts, verify the stored result belongs to this request.
- **Primitive.** Resume with the original submission key, project, environment, version and input. The [starter](../saas-starter/README.md#what-happens-if-the-user-leaves-and-rejoins) also retires old request IDs so rejoining a team cannot turn a stale retry into another submission.

For a recurring report, [check the promised date](daily-inventory.md#why-did-cron-succeed-when-todays-report-is-missing) even when the scheduler says the launch succeeded.

## Could a GitHub Actions workflow deliver this CSV?

First identify the reader. For a developer testing the simulation in CI, a build artifact can be convenient. A [manual workflow run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) needs repository write access. A signed-in user with [repository read access can download the artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts).

A customer who signs into your app has no reason to join its repository. Repository readers may also include people who should never see that customer’s report. Use the customer's existing app identity, authorize every download and test what happens if membership changes while the file is being fetched. [See the route and the revocation test](../saas-starter/README.md). GitHub's [Actions terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions) also restrict uses of hosted runners outside development of the associated software. Keep the customer workload on a job runtime.

## Compute cost for two successful runs

Assume each launch is billed for exactly 1,200 seconds. Both estimates exclude retries, taxes and any separate storage, database, network, image or build charges. These are estimates using published rates checked on December 18, 2026. We did not benchmark equivalent hosted performance.

| Case | Calculation | Monthly compute |
| --- | --- | ---: |
| Primitive Systems, before credits | 2 × 1,200 × $0.0001 per billed second | $0.24 |
| Cloud Run Jobs in us-central1, 1 vCPU and 2 GiB at list rates | 2,400 × ($0.000018 + 2 × $0.000002) | $0.0528 |
| Cloud Run Jobs with enough unused free allocation | 2,400 vCPU-seconds and 4,800 GiB-seconds are within the monthly free quantities | $0 |

Check [Google’s current region and free tier](https://cloud.google.com/run/pricing) and [Primitive’s current price and starter credits](https://primitivesystems.dev/pricing). At this volume the difference before credits is under 20 cents. Prefer the operating model your team can support.

Primitive bills at least 60 seconds per launched attempt. For this job one submission temporarily holds (1,800 + 60) × 2 = 3,720 seconds, worth **$0.372**. The balance and project budget must cover that hold. Only actual usage is charged, and unused seconds return when the run settles. A failed launch billed at the minimum adds $0.006.

## Verify the calculation and the file

Run `node examples/estimate-job.mjs` from the examples root. This sends synthetic requests to [the read-only documentation service](mcp.md) including the following arguments to `estimate_job`.

```json
{"timeoutSeconds":1800,"maxAttempts":2,"attemptSeconds":[1200],"runs":2}
```

Then run the [Next.js SaaS Starter test](../saas-starter/README.md). It runs the calculation locally and checks both a summary and [100,000 rows totaling 2,266,683 bytes](../saas-starter/README.md#verify-the-100000-row-csv). It checks two different signed-in users, a lost reply, two server restarts and the byte digest. This sample tests the delivery path quickly. Replace the [illustrative demand model](inventory.md) and measure your own runtime before setting a production budget.
