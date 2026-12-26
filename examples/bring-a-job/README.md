# Take a saved TypeScript calculation to a serverless app

If your web host discards local files between requests, keep the SQLite queue off that host. Start on the machine where a trusted `first-job/` request succeeded. Stage a standalone job and check its answer against the saved result before considering a paid run.

Starting with Django instead? [Compare an invoice match with the saved Django task](../django-match/README.md)
using the same local replay and bundle checks.

## Compare a forecast saved through HTTP

Finished the [package skill](../first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent) or [local HTTP example](../first-worker-package/README.md#return-202-for-your-own-function)? The handler saved `route-demo-1`. Compare that calculation with a standalone copy on the same machine. Skip the separate npm CLI (`demo-1`) and Hono setups.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and Bash or Zsh. From the original private project folder containing `forecast-worker/`, check the answer against the unchanged input. Keep the project out of Git.

```sh
node forecast-worker/first-job/worker.mjs result-checked route-demo-1 < forecast-worker/sample.json
```

Expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. On any error or a different answer, stop and keep the files. Don't save the request again.

For the package skill, check that `node -p 'require("./node_modules/@primitivesystemsdev/first-worker/package.json").version'` prints `0.25.0`, or `0.24.0` or `0.23.0` if you installed it from an earlier guide. For the HTTP example without a local install, replace the path ending in `primitive-first-worker` in each of the next two commands with `npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0`. Use npm 11 and get permission first. It may download and run the CLI.

```sh
(cd ./forecast-worker &&
  ../node_modules/.bin/primitive-first-worker --stage-job route-demo-1 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

This creates `forecast-worker/review/` locally. It uploads nothing. If the directory already exists, stop and inspect it. Keep it in place. The optional Next.js example expects this exact path.

**Stop and read all three files.** The next command runs this code with your permissions. Continue only if you trust every line and have permission to run it.

```sh
./node_modules/.bin/primitive-first-worker --compare-job forecast-worker/review < forecast-worker/sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Stop on any error. Keep `comparison.json` private.

Stop here for a local comparison. To estimate one hosted run, [check the bundle](#check-the-npm-forecast) from the same folder after approving the downloads. The dry run leaves the job on your machine.

## Try it locally

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. In Bash or Zsh, start at the root of this checkout. Keep the same shell and stop on any error. The comparison needs no packages or account.

```sh
bring="$PWD/examples/bring-a-job"
```

Already have an app? Change to its root and skip this block. Otherwise use the [sample calculation](../own-function/src/report.ts).

```sh
umask 077
app=$(mktemp -d "${TMPDIR:-/tmp}/bring-demo.XXXXXXXX") &&
cp "$bring/../own-function/src/report.ts" "$bring/../own-function/sample.json" "$app/" &&
cd "$app" &&
node "$bring/../first-worker.mjs" --init --from ./report.ts#buildReport &&
node first-job/worker.mjs request sample-1 < sample.json &&
node first-job/worker.mjs work-next --id sample-1
```

## Check the entry

If the local calculation uses a helper file or package, staging only copies the entry. From the app root, you can check a named export for static imports and re-exports without running your source. This optional step uses Node’s experimental VM modules.

```sh
node "$bring/../first-worker.mjs" --check-entry
```

With no argument this reads `first-job/job.json` and checks the recorded source digest. For a named worker such as `first-job-v2/`, pass its exact export, for example `--check-entry ./src/report.ts#buildReport`. You can also do this before setup. In a CommonJS app, use a new `.mts` file for a TypeScript module with ESM exports. For example, pass `./src/report.mts#buildReport`. Leave the files for existing requests in place.

A successful link says nothing about dynamic imports, `require()`, whether the export is callable or what it does. Review the source. If it depends on runtime imports, keep the existing queue intact and try the self-contained calculation in a new project.

If your job needs a helper, you can keep it local and [check a rule at pickup](#check-a-helper-at-pickup).

## Stage and compare

Replace `sample-1`, `measure` and `sample.json` with your completed ID, an unused job name and the original synthetic JSON file. Use a lowercase letter followed by up to 30 lowercase letters, digits or hyphens. The name `calculation` is reserved for your source file. The worker needs the read-only `confirm` command. Keep its original state folder mounted if you use separate state.

Use the [checkout path](#try-it-locally) and start in your app root. Choose the queue that saved the request. Two queues can hold the same ID and input but different answers.

**Default worker** (`first-job/`)

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
node "$bring/stage.mjs" sample-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

**Named worker** (`first-job-v2/`). For the [revised report](../../docs/first-worker.md#run-an-edited-or-second-function), use the label from setup. This requires the checkout CLI. The npm command at 0.29.0 cannot stage named workers.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
node "$bring/../first-worker.mjs" --stage-job sample-1 measure "$stage" --name v2 < sample.json &&
cat "$stage/jobs/"*
```

### Review and compare

Stop on any error. Only staging needs the queue label. The comparison reads the staged files and the same original input.

Review the entire copied file, wrapper and schema. Use a **pure, self-contained** named export from one `.ts` or `.mts` file. The review copy keeps the original bytes in `jobs/calculation.ts` under an ESM package. No imports, secrets, side effects, logs, network or filesystem access. Staging checks the source digest and receipt. It cannot audit the source. Only run trusted code. The local comparison has your filesystem permissions.

```sh
node "$bring/replay.mjs" "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. This runs the staged job once, checks its parser preserved the input and compares the serialized result digest. It creates no request. Keep `comparison.json` private. A changed file or input needs a fresh comparison.

## Check the bundle

Run the build with Node 24.24+ on 24.x and npm 11, even if you staged on Node 26. Use the [verified CLI 0.2.0](https://primitivesystems.dev/docs/install) from a separate project. The [plain job export](../../docs/validate-typescript.md) needs no SDK import.

Using a repository checkout? [Check your own stage](#check-your-own-stage). For a function you staged directly with npx, use the [npm build commands](../first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app).

### Check the npm forecast

Using Next.js? [Read the saved answer in your local app](FORECAST.md#try-the-route-locally-before-deploying) before installing build tools or connecting a hosted job.

Start here after the [package skill or HTTP example](#compare-a-forecast-saved-through-http) matches `route-demo-1`, the [npm CLI forecast](../first-worker-package/README.md#forecast-stock-for-a-serverless-app) matches `demo-1` or the [Hono example](../hono-forecast/SERVERLESS.md#compare-the-calculation-locally) matches its saved approval. You need no checkout or earlier shell variables. Run both blocks in Bash or Zsh from the directory that contains `forecast-worker/`. If you staged under another name, change the `stage` line in each.

The first block installs `esbuild@0.28.2` and its platform binary in the staged folder. The second needs the [verified CLI 0.2.0](https://primitivesystems.dev/docs/install) and uses first-worker 0.25.0. Run both on Node 24.24+ on 24.x with npm 11. **Get permission for these downloads.** Once the packages are available, both CLI builds run locally.

```sh
(
stage="$PWD/forecast-worker/review"
[ -f "$stage/comparison.json" ] || { echo "Finish the local comparison first." >&2; exit 1; }
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2
)
```

Stop on any error. In the next block, replace the `cli` path with the absolute path to your verified CLI 0.2.0.

```sh
(
cli="/absolute/path/to/node_modules/.bin/primitivectl"
stage="$PWD/forecast-worker/review"
umask 077
[ -f "$stage/comparison.json" ] || { echo "Finish the local comparison first." >&2; exit 1; }
[ -x "$cli" ] || { echo "Set cli to the absolute path of primitivectl 0.2.0." >&2; exit 1; }
out=$(mktemp -d "$PWD/forecast-worker/bundle-check.XXXXXXXX") &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$out/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$out/preview.json") &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --check-preview "$stage" "$out/validate.json" "$out/preview.json" &&
printf 'Previews saved in %s\n' "$out"
)
```

Expect `Both offline previews match the 3 staged files for measure.` Each run saves to a new folder, so it never reads or replaces an older preview. Keep these folders out of Git.

**Nothing is deployed.** `deploy --dry-run` builds a local preview without uploading code or using an account. A match does not approve a deployment. That is a separate step under [Connect the app](#connect-the-app), with its own approval.

To compare the estimate with a one-cent budget, add `--max-credit-micro-usd 10000` right after `"$out/preview.json"` in the `npx` line and run the second block again. A match checks the files and the estimate. It cannot cap spending or tell you your balance. [Review the input limits](#check-the-input-and-result) before going further.

### Check your own stage

Continue in the shell where you set `scratch` and `stage`. Set `cli` to the absolute `node_modules/.bin/primitivectl` path of CLI 0.2.0. The npm command downloads the builder and its platform binary. Only proceed if approved.

This block uses `$bring` from [Try it locally](#try-it-locally). Use a fresh scratch directory for each stage and stop on any error.

```sh
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json") &&
node "$bring/check-preview.mjs" "$stage" "$scratch/validate.json" "$scratch/preview.json"
```

Both CLI commands build offline. The last command compares the bundle size and hashes between the two previews. It also checks the bytes of `jobs/measure.ts`, `jobs/measure.json` and `jobs/calculation.ts` against the saved comparison. A match tells you the local builds agree. Ignore both plan IDs. Nothing was uploaded, and this check says nothing about the target account or cost.

To check whether one run fits your budget, set a limit in microdollars. This example uses 10,000, or one US cent. For the synthetic forecast with no target set, CLI 0.2.0 estimated zero extra cost to deploy and a hold of 9,000 microdollars for one run. The 90 reserved seconds include overhead. The check fails if the saved estimates disagree or the hold exceeds your limit. Review the job settings before going further. These estimates can go stale. The check reads local files only. It sets no spending cap and approves no run.

```sh
node "$bring/check-preview.mjs" "$stage" "$scratch/validate.json" "$scratch/preview.json" --max-credit-micro-usd 10000
```

### Check a job that takes over 30 seconds

This example allows 120 seconds and one attempt for a development project job, never the free trial. Everything here stays offline apart from the approved npm download. No checkout? Use the [npm steps](../first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds) with first-worker 0.25.0.

`--timeout-seconds` takes a whole number from 30 to 3600, in digits with no leading zero. Above 30, pass the same value to all three commands. Leave the flag out for existing 30-second stages. To change a limit, stage again in a fresh path.

From the app root, use `$bring` from [Try it locally](#try-it-locally) and replace `sample-1` with your completed ID. For a named worker, put `--name v2` before `--timeout-seconds` on the staging line only, using the label from setup.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
node "$bring/../first-worker.mjs" --stage-job sample-1 measure "$stage" --timeout-seconds 120 < sample.json &&
cat "$stage/jobs/"*
```

Stop and review all three files. The comparison runs the calculation again with your permissions.

```sh
node "$bring/../first-worker.mjs" --compare-job "$stage" --timeout-seconds 120 < sample.json
```

After a match, set `cli` as in [Check your own stage](#check-your-own-stage). Get permission for the esbuild download, then build and check both previews.

```sh
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json") &&
node "$bring/../first-worker.mjs" --check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json" --timeout-seconds 120 --max-credit-micro-usd 18000
```

Above 30 seconds, `--check-preview` requires both flags in this order. At price revision `usage-usd-1`, the offline estimate for one run is 180 reserved seconds and 18,000 micro-USD. A lower limit fails the check. Passing sets no spending cap, approves no deployment or run and does not show that a hosted run will finish in time.

### Check the input and result

By default, a staged job allows 30 seconds and one attempt. Local replay allows 256 KiB each way. Staging counts the UTF-8 bytes in the serialized JSON request, including its `input` wrapper. A sample can fit locally and exceed the hosted limit of 256 KiB. In that case, run a smaller sample with a new ID.

The inline JSON result must fit in 64 KiB. Staging checks the size recorded on the receipt. If the worker omits it, use a current worker for a fresh sample in a separate app.

For an object, supply 1–16 required fields. Use ASCII field names starting with a letter and up to 39 more letters, digits or underscores. Use booleans, strings of 1–100 UTF-16 code units (`value.length` in JavaScript) or numbers from −1 billion to 1 billion.

An array field can hold 1–1,000 numbers or 1–1,000 flat records. For `{"parcels":[{"grams":350,"fragile":false}]}`, every parcel must have exactly `grams` and `fragile` with those types. Each record follows the same field and value limits. No nested arrays or objects inside a record. The CLI reads a manifest up to 64 KiB. The service requires the compact JSON input schema to be smaller than 64 KiB.

Starting with first-worker 0.25.0, you can also pass a [top-level list](../first-worker-package/README.md#compare-the-invoice-before-choosing-a-host) with the same array limits. Stage and compare with the original bytes. For `[50,75,125]`, the hosted request contains `{"input":{"items":[50,75,125]}}`. Both wrappers count toward 256 KiB. The job unwraps the list before calling your function. If you started with an object, such as `{"items":[50,75,125]}`, the function still receives that object.

**One sample cannot define your API.** Before accepting real application inputs, tighten both `input.parse` and `inputSchema` and test valid and invalid inputs. For this report, set both numeric minima to zero and require a nonblank region. Adapt the [local test](../../docs/validate-typescript.md#check-the-calculation) to the edited job and validate again. The original comparison covers only the unchanged files.

## Connect the app

To see a hosted retry without creating an account, try the [free CSV example](https://primitivesystems.dev/try). It runs a preset export. Your staged code and input stay local.

Running your own calculation needs workspace credit. Check [pricing](https://primitivesystems.dev/pricing) and [limits](https://primitivesystems.dev/limits) first. If you decide to proceed, use your verified account or [sign up](https://primitivesystems.dev/signup) and verify your email. Follow **Set up a project** in the [quickstart](https://primitivesystems.dev/docs). Select development and find the project ID in Settings.

For the npm forecast, the staged folder is `forecast-worker/review/` under your starting directory. The earlier blocks set `stage` only inside a subshell. Use the actual folder path when working in a new shell.

1. Use a [server key with read scope](https://primitivesystems.dev/docs/v1) for the development project. [Check the target and estimate](../../docs/nextjs.md#check-cost-before-deployment) using your staged settings. For the unchanged forecast, send `{"timeoutSeconds":30,"maxAttempts":1}`. For the 120-second example, send `{"timeoutSeconds":120,"maxAttempts":1}`. The linked report example has different limits. Project readers can see run details. Use synthetic data.
2. With permission to deploy, follow the [CLI guide](https://primitivesystems.dev/docs/cli) from the staged folder using `jobs/measure.ts`. Review the fresh deployment preview, target, files, settings and cost. Applying uploads code and sets the active version. Stop if the name is taken. Keep the deployed version ID and bundle digest. Wait to start a run.
3. **Choose one way to submit.** Each path saves its own key. Sending the same input through a second path can start another billable run.

   - **Next.js forecast** — [Save the trial](FORECAST.md#save-the-trial) in the app’s shared database.
   - **Another staged calculation** — [Compare a hosted run](#did-the-deployed-calculation-match) with its saved local answer.
   - **Your own integration** — use the [server-side submission pattern](../../docs/nextjs.md#submit-and-recover). Save the owner, target, input and idempotency key durably. Keep the read/run credential on the server. Only after approval to spend, call `jobs.runs.create("measure", { input, idempotencyKey })` and save the run ID before returning 202.

### Did the deployed calculation match?

**Already submitted from your app or the CLI?** Check that run ID with read access. The helpers below can’t adopt an existing run. If you lost the reply, keep the original owner, target, input and key for reconciliation. Skip `prepare` and `submit` while the outcome is unknown.

For a Next.js app, [save a forecast and check it after a restart](FORECAST.md).
The route uses a shared database and returns the original counts only after a match.

Use [the server helper](hosted.mjs) for one already reviewed, deployed synthetic trial with **unchanged** staged files, one attempt and a non-null inline JSON answer. The limit is 30 seconds unless you set `timeoutSeconds` as shown below. If you edited the job or limits, stop here. This comparison only covers the version you reviewed against the saved files.

For a top-level list, use the matching versions of `hosted.mjs` and `../check-job-input.mjs`. Keep the original list in `originalBytes`. Check for `inputEnvelope: "items"` in the comparison and in the prepared review. Approval covers that mapping and the hash of the original bytes. The helper wraps the list once when submitting.

Use `buildId` or `sourceId` for an external reference. The SDK treats a nonempty top-level `artifactId` as a file to check, and this helper only compares inline results. For a saved file, [select the returned artifact](https://github.com/primitivesystemsdev/typescript-sdk#which-file-is-the-report).

Try the [test](hosted.check.mjs) from a clean checkout on Node 24.24+ (24.x). Approve the npm download first. It uses the real worker and SDK with simulated HTTP. No account or credit is needed.

```sh
(cd examples/bring-a-job &&
  npm install --prefix . --workspaces=false --ignore-scripts --no-save --package-lock=false @primitivesystemsdev/sdk@0.2.3 &&
  node --test hosted.check.mjs)
```

Authorize the owner before every call. Use immutable server records for the development target and a stable request ID. The [test store](hosted.check.mjs) demonstrates atomic insert and update. On serverless hosts use a shared durable database. Keep the exact original input Buffer and parsed local `worker.mjs result` privately, preserving JSON key order. Read `comparison` and the checked offline deployment `preview` from the saved JSON files.

```js
import { stagedRun } from "./hosted.mjs"

const trial = stagedRun(store, ownerId, requestId, {
  workspaceId, projectId, versionId, name: "measure", digest, maxCreditMicroUsd,
})
const review = await trial.prepare({ comparison, preview, originalBytes, savedResult })
```

For the 120-second example, add `timeoutSeconds: 120` to the target and set `maxCreditMicroUsd: 18000`. The helper checks both against the saved offline preview. Omit `timeoutSeconds` for existing 30-second jobs. The Next.js forecast stays at 30 seconds.

Use the deployed bundle digest and your approved credit limit in microdollars. Preparation saves a unique key and hashes without sending anything. Only after explicit spending approval for `review.reviewSha256`, call `await trial.submit(runKey, approvedSha256, originalBytes)` with the original bytes and a server key scoped to `read` and `run`. Version and price can change after preflight. This cannot enforce a spending cap or pin a version at submission.

After a restart, recreate `trial` with the original identifiers, credit limit and any `timeoutSeconds` you set. Pass the saved local answer to `await trial.check(readKey, savedResult)` with read access. Check again later for `pending`. This helper commits an `unknown` state before sending. If it stays there, reconcile manually. Never submit again to recover a missing receipt. Only `matched` confirms the verified JSON value. Hosted object key order can differ.

SDK 0.2.3 reads the run once. The helper checks the receipt, fetches evidence for that snapshot and checks the deadline again. For `unverified`, check the project, read access, saved result and expiry. Retry only the read. An expired result can no longer produce a match.

## Check a helper at pickup

A 200 ms request meets a 200 ms budget. If a helper changes `>` to `>=` while a report waits, the module can still load and the saved request can still match. The sample would count three requests over budget instead of two.

For a **new local queue**, put one small known example inside the entry that the worker pins. [guarded-report.mts](guarded-report.mts.template) calls the same helper with 199, 200 and 201 ms before passing it the queued input. If the count differs from one, the entry throws and the request stays pending. This runs on every calculation, including retries. Use a pure, deterministic helper.

From the root of this checkout, run `node --test examples/bring-a-job/guarded-report.test.mjs` to see the failure and recovery in a temporary copy. To try the published worker in a disposable app, review the entry and [report](../own-function/src/report.ts). Use Bash or Zsh with Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11.

```sh
umask 077
demo=$(mktemp -d "${TMPDIR:-/tmp}/budget.XXXXXXXX") &&
cp examples/own-function/src/report.ts examples/own-function/sample.json "$demo/" &&
cp examples/bring-a-job/guarded-report.mts.template "$demo/guarded-report.mts" &&
cd "$demo" &&
printf '%s\n' '{"type":"module"}' > package.json &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.16.0 --init --from ./guarded-report.mts#guardedReport --name budget &&
node first-job-budget/worker.mjs check-module &&
node guarded-report.mts
```

After `Budget check passed.`, save one request.

```sh
node first-job-budget/worker.mjs request report-1 < sample.json
```

On `pending`, pick up that ID from the same directory.

```sh
node first-job-budget/worker.mjs work-next --id report-1 &&
node first-job-budget/worker.mjs result report-1
```

Expect `"overBudget":2`. On failure, pause automatic restarts. With the worker stopped, run `node guarded-report.mts` to check the rule without opening the queue. Restore the reviewed code and dependencies. [Confirm the original request](../first-job.md#did-my-request-save) using `first-job-budget/worker.mjs`, `report-1` and the same bytes. Only retry pickup if it is still pending and approved. Never resubmit to recover it.

For your app, adapt the import, example and expected answer **before** setup. Keep the worker and app on one private persistent disk. The check only catches changes that affect that example. Keep dependencies fixed and leave existing queues on their original code. This entry imports a helper, so it cannot be staged.
