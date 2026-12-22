# Check one hosted plan before connecting BullMQ

Use a fresh development project with no competing deployers. Applying a plan changes the active version. [Install the test dependencies](README.md#install-the-test-dependencies) in a standalone checkout with Node 24.20.0. Install the [signed CLI](https://primitivesystems.dev/docs/install) 0.2.0 separately. Skip `init`, which scaffolds a different job.

This check sends one small synthetic plan to Primitive. The two allowed attempts reserve **$0.132** together. Each launched attempt costs at least $0.006. The [local demo](README.md) needs no account or credit.

1. Export `JOBS_API_URL=https://primitivesystems.dev`, `JOBS_PROJECT_ID` and `JOBS_ENVIRONMENT=development`. Use a CLI session authorized to read, deploy and run in this project. Check `primitivectl doctor --connect --json`, `primitivectl jobs --json` and `primitivectl usage --json`. Confirm the project, scopes and at least 1,320 seconds in **both** `availableSeconds` and `remainingProjectSeconds`.
2. Run `primitivectl deploy --dry-run jobs/plan-allocation.ts --json` with that target. Review the listed files, digest, limits and destination. Only then use `primitivectl deploy --apply PLAN_ID --json` with the fresh plan ID and same identity within 15 minutes. Export its `versionId` as `PLAN_VERSION_ID`. Check the active ID and digest with `primitivectl jobs --json`.
3. Prepare this input once. Keep the same project and environment. Keep the file through verification and save the operation key. If the reply is lost and a first execution on the current version is still acceptable, retry only the submission line with the same file, target and key. Otherwise [hold the request](RECOVERY.md#can-i-stop-after-one-uncertain-submission). Do not use replay, which starts another run.

```sh
export PLAN_INPUT="$(mktemp)"
node --input-type=module > "$PLAN_INPUT" <<'JS'
import { operationKey, planInput } from "./src/operation.mjs";
import { syntheticPlan } from "./sim/synthetic.mjs";
console.log(JSON.stringify(planInput(operationKey("demo", "first-plan", 1), syntheticPlan())));
JS
key=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.env.PLAN_INPUT)).operationKey')
primitivectl run plan-allocation --input-file "$PLAN_INPUT" --idempotency-key "$key" --json
```

Export the returned `runId` as `RUN_ID`. Compare the returned `versionId` with `PLAN_VERSION_ID` and stop on a mismatch. This check happens **after** acceptance. Only send inputs approved for every possible active version.

This job returns JSON directly. CLI `status` shows usage and omits the output. To check the full report, use a server-side read key in `JOBS_API_KEY` for the same development project. Keep it out of shell history, repositories and job files. A client timeout does not cancel the job. Resume this read by ID.

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Jobs } from "@primitivesystemsdev/sdk";
import { allocate } from "./jobs/allocation.mjs";
const env = process.env;
const api = new Jobs({ apiKey: env.JOBS_API_KEY });
const me = await api.me();
assert.equal(me.projectId, env.JOBS_PROJECT_ID);
assert.equal(me.environment, "development");
const run = await api.runs.wait(env.RUN_ID, { timeoutMs: 180_000 });
assert.equal(run.id, env.RUN_ID);
assert.equal(run.job, "plan-allocation");
assert.equal(run.versionId, env.PLAN_VERSION_ID);
assert.equal(run.status, "succeeded");
assert.deepEqual(run.output, allocate(JSON.parse(readFileSync(env.PLAN_INPUT))));
assert.deepEqual(run.output.totals, { demand: 21757, allocated: 18224, unmet: 3533, cost: 632767 });
console.log(run.output.totals, run.usage, run.costMicroUsd);
JS
```

Expect 21,757 demanded, 18,224 allocated and 3,533 unmet. The report's `totals.cost` is an allocation score.

## Read the time and charge for one run

Use the same project and `RUN_ID`. This read works even if the job failed. It does not launch a job. Keep the full response private. With CLI 0.2.0 and `jq`, print just the outcome, timing and credit fields.

```sh
primitivectl status "$RUN_ID" --json | jq -e '
  select(.operation == "status" and (.attempts | type) == "array") |
  (.usage.settledAt != null and .usage.usedSeconds != null) as $settled |
  {status, queueMs, executionMs,
   usedSeconds: (if $settled then .usage.usedSeconds else null end),
   costMicroUsd: (if $settled then .costMicroUsd else null end),
   attempts: [.attempts[] | {number, launched, executionMs,
     billedSeconds: (if $settled then .billedSeconds else null end)}]}'
```

- Check `status` even when the command succeeds. A running job can show a raw cost of zero. The filter shows `null` for charges until usage settles. A failed attempt can have billed seconds even when its execution time is unknown.
- `elapsedMs` measures the status command. For the run, compare `createdAt` and `finishedAt` in the full response. For each attempt, compare `scheduledAt`, `launchRequestedAt`, `startedAt` (worker connection) and `executionStartedAt` in order. A missing endpoint leaves that interval unknown.
- Divide the settled `costMicroUsd` by 1,000,000 for the dollar charge. Used and released seconds should add up to reserved seconds. Check Usage for remaining credit.

In [one hosted recovery](RESULTS.md#one-hosted-recovery) the status command took 551 ms, the run took 68.776 seconds and the service charged 60 seconds. The worker spent 7.417 seconds in recorded execution.
