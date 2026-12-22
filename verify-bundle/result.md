# Did the deployed job return 500 cents?

A successful run can still give the wrong answer. For the [four-unit example](../docs/validate-typescript.md), compare the result from the exact [local bundle](README.md) with the JSON from the run. A file checksum or a green CLI status cannot answer this question.

**Stop after the local check unless you have separate permission to deploy and run.** Custom jobs use workspace credit. The free hosted sample runs different code. Use a verified, enabled, isolated development project with no jobs. Applying a deployment changes the default version. Keep other writers out of this project.

**If only a specific version is approved, stop before submitting.** A new request runs the active version. CLI 0.2.0 cannot require a particular version on submission. The comparison below detects a mismatch afterward.

## Keep the local result

Use Node 24.20 or later on the 24.x line. Use the trusted example app, with the verified signed tool in the sibling `tool/` directory. Review [compare-run.mjs](compare-run.mjs) and place it at an unused path in the app root. It reads local JSON and creates a new private request file during preparation. The submission block captures its key. Never run `compare key` on its own.

Use a fresh Bash shell with tracing disabled and no credentials. Run from the app root. Keep the printed directory path private and outside version control. Stop on any failed step.

```sh
set +x
umask 077
set -Cu -o pipefail
proof=$(mktemp -d "$HOME/.total-check.XXXXXXXX") || exit 1
printf '%s\n' "$proof"
p=../tool/node_modules/.bin/primitivectl
```

Save the successful [macOS check](README.md#macos) as follows. On Linux, use `sh smoke-linux.sh "$image_id" > "$proof/local.json"` with the verified image instead.

```sh
sh smoke.sh > "$proof/local.json"
```

## Review the upload

Use the project and workspace IDs from your own Settings. Replace both placeholders. The comparison script uses the workspace ID and runs without credentials. It makes no service calls.

```sh
export JOBS_API_URL=https://primitivesystems.dev
export JOBS_WORKSPACE_ID=WORKSPACE_ID
export JOBS_PROJECT_ID=PROJECT_ID
export JOBS_ENVIRONMENT=development
tool() {
  : "${JOBS_API_KEY:?Missing key}"
  export JOBS_API_KEY
  test "$JOBS_API_URL" = https://primitivesystems.dev &&
    test "$JOBS_ENVIRONMENT" = development &&
    "$p" "$@" --project "${JOBS_PROJECT_ID:?Missing project}" --environment development --json
}
compare() {
  env -i PATH="$PATH" JOBS_API_URL="$JOBS_API_URL" \
    JOBS_WORKSPACE_ID="$JOBS_WORKSPACE_ID" JOBS_PROJECT_ID="$JOBS_PROJECT_ID" \
    JOBS_ENVIRONMENT="$JOBS_ENVIRONMENT" node --permission --allow-fs-read="$proof" \
    --allow-fs-write="$proof/request.json" compare-run.mjs "$1" "$proof"
}
```

Have your secret manager inject a private **Read and deploy** project key as `JOBS_API_KEY`. Keep keys out of commands, files, logs and chat. Check the connected identity, scopes, expiry, project and environment. The jobs list must be empty.

```sh
tool doctor --connect > "$proof/doctor-deploy.json" &&
  cat "$proof/doctor-deploy.json"
tool jobs > "$proof/before.json" && cat "$proof/before.json"
```

```sh
tool deploy --dry-run jobs/total.ts > "$proof/preview.json" &&
  compare plan &&
  cat "$proof/preview.json"
```

Review every included file, the target, the bundle digest and the deployment body hash. The check expects a 30-second timeout, at most two attempts and a 180-second reservation. Ignore the plan from local validation. Only with deployment approval, replace DEPLOY_PLAN_ID with the fresh deployment preview’s `planId`.

```sh
tool deploy --apply DEPLOY_PLAN_ID > "$proof/apply.json" &&
  cat "$proof/apply.json"
```

Save the active version ID. If activation is uncertain, stop and inspect that upload. Never use a new plan to recover a missing receipt.

## Prepare one private request

Remove the deployment key from the shell. Inject a **Read and run** key for the same development project from your secret manager. The following curl reads use the fixed service URL and pass the bearer header on stdin. Keep the original response files private.

```sh
read_service() {
  printf 'Authorization: Bearer %s\n' "${JOBS_API_KEY:?Missing key}" |
    curl -q -fsS --max-time 20 -H @- "https://primitivesystems.dev/v1/$1"
}
read_service me > "$proof/me.json" && cat "$proof/me.json"
tool usage
tool estimate --connect --timeout 30 --attempts 2
```

Confirm identity, expiry and the connected estimate. Check both workspace credit and remaining project budget. A launch has a minimum bill. Review [the current price and limits](https://primitivesystems.dev/pricing). Stop on a mismatch or insufficient allowance.

```sh
read_service jobs > "$proof/published.json" &&
  compare prepare > "$proof/prepared.json" &&
  cat "$proof/prepared.json"
```

This checks the saved active version, schema and settings. It creates `request.json` once with a new key, target, version and input. It never submits work. Keep `request.json` and `prepared.json` unchanged. A checksum detects accidental changes to the saved key. These local files may be lost in a crash.

## Submit only with run approval

This is the only command block that can start a run. It checks the request file and passes the saved key to the CLI as a command argument. Use a private machine with no command logging. The input is fixed at four units.

```sh
set +x
set -C
request_key=$(compare key) &&
  printf '%s\n' '{"units":4}' |
  tool run total --input-file - --idempotency-key "${request_key:?Missing key}" > "$proof/receipt.json" &&
  cat "$proof/receipt.json"
```

Keep the run ID. Compare the returned `versionId` with the applied version. Stop on a mismatch. A second run cannot undo the first.

- **Known run ID**. Repeat reads only. A pending verification may exit 1. Keep the ID and wait.
- **Lost submission reply**. The first request may never have reached the service. A retry can start the first billable run. Only while that remains authorized, restore the original proof path, tool path, shell functions, project, environment and credentials. Stop if either saved file is missing or changed. Preserve any incomplete receipt under a different unused filename. Repeat just the submission block using the same saved request. Never regenerate the key or use replay.

## Compare the actual output

Replace RUN_ID below with the saved run ID. A successful `verify` checks platform evidence and omits the JSON output. Read the run itself before retention expires. Preserve any earlier partial files before retrying a read.

```sh
run_id=RUN_ID
tool verify "$run_id" --wait 90 > "$proof/verify.json" &&
  read_service "runs/$run_id" > "$proof/detail.json" &&
  compare result
```

Expect `matchesSavedRecords: true` and exactly `{"cents":500}` in `output`. Check the attempt count separately. On failure inspect the named record privately. Revoke temporary keys when finished.

The check assumes original machine-generated records from this one exercise. It compares a saved request with a receipt and retrieved output. The service does not echo the original input or its digest for this run. The records cannot authenticate themselves, prove delivery or establish a business effect. An unknown application effect is expected. Use a separate check for any write.

## What happened when the active version changed?

We used signed CLI 0.2.0, PostgreSQL and a local Docker runner. After submitting the four-unit request, we put aside its receipt and changed the active rate from 125 to 126 cents. Both runs passed platform verification.

| Action in the isolated test | Result |
| --- | --- |
| Recover with the original key | Same ID and version, one attempt and one settlement. The output matched at 500 cents. |
| Start a separate control with a new key | New ID and version. The output was 504 cents. The comparison rejected the changed version. |

Changing only the retrieved total to 504 in a copy of the original records also failed the check. This rehearsal did not measure hosted performance or verify a live charge.
