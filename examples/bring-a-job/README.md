# Take a saved TypeScript calculation to a serverless app

If your web host discards local files between requests, keep the SQLite queue off that host. Start on the machine where a trusted `first-job/` request succeeded. Stage a standalone job and check its answer against the saved result before considering a paid run.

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
node --experimental-vm-modules "$bring/check-entry.mjs"
```

With no argument this reads `first-job/job.json` and checks the recorded source digest. Before creating a worker you can pass `./src/report.ts#buildReport` instead. A successful link says nothing about dynamic imports, `require()`, whether the export is callable or what it does. Review the source. If it depends on runtime imports, keep the existing queue intact and try the self-contained calculation in a new project.

## Stage and compare

Replace `sample-1`, `measure` and `sample.json` with your completed ID, an unused job name and the original synthetic JSON file. Use a lowercase letter followed by up to 30 lowercase letters, digits or hyphens. The name `calculation` is reserved for your source file. The worker needs the read-only `confirm` command. Keep its original state folder mounted if you use separate state.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
node "$bring/stage.mjs" sample-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

Review the entire copied file, wrapper and schema. Use a **pure, self-contained** named export from one `.ts` file. No imports, secrets, side effects, logs, network or filesystem access. Staging checks the source digest and receipt. It cannot audit the source. Only run trusted code. The local comparison has your filesystem permissions.

```sh
node "$bring/replay.mjs" "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. This runs the staged job once, checks its parser preserved the input and compares the serialized result digest. It creates no request. Keep `comparison.json` private. A changed file or input needs a fresh comparison.

## Check the bundle

For the CLI, use Node 24.24+ on 24.x and npm 11. The [plain job export](../../docs/validate-typescript.md) needs no SDK import. Use the [verified CLI 0.2.0](https://primitivesystems.dev/docs/install) from a separate project. Set `cli` to its absolute `node_modules/.bin/primitivectl` path. The npm command downloads the builder and its platform binary. Only proceed if approved.

```sh
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json") &&
node "$bring/check-preview.mjs" "$stage" "$scratch/validate.json" "$scratch/preview.json"
```

Both CLI commands build offline. The last command compares the bundle size and hashes between the two previews. It also checks the bytes of `jobs/measure.ts`, `jobs/measure.json` and `jobs/calculation.ts` against the saved comparison. A match tells you the local builds agree. Ignore both plan IDs. Nothing was uploaded, and this check says nothing about the target account or cost.

The trial allows 30 seconds and one attempt. Keep input and result within 256 KiB each. Supply 1–16 required fields. Use ASCII field names starting with a letter and up to 39 more letters, digits or underscores. Values can be booleans, strings of 1–100 characters, numbers from −1 billion to 1 billion, or arrays of 1–1,000 such numbers.

**One sample cannot define your API.** Before deployment, tighten both `input.parse` and `inputSchema` and test valid and invalid inputs. For this report, set both numeric minima to zero and require a nonblank region. Adapt the [local test](../../docs/validate-typescript.md#check-the-calculation) to the edited job and validate again. The original comparison covers only the unchanged files.

## Connect the app

1. Use a verified development project with credit. [Check the target and estimate](../../docs/nextjs.md#check-cost-before-deployment) with `{"timeoutSeconds":30,"maxAttempts":1}` or your revised settings. Project readers can see run details. Use synthetic data.
2. With permission to deploy, follow the [CLI guide](https://primitivesystems.dev/docs/cli) from `$stage` using `jobs/measure.ts`. Review the fresh deployment preview, target, files, settings and cost. Applying uploads code and sets the active version. Stop if the name is taken.
3. Only after approval to spend, use the [server-side submission pattern](../../docs/nextjs.md#submit-and-recover) with `jobs.runs.create("measure", { input, idempotencyKey })`. Save the owner, target, input and key durably before sending. Keep the read/run credential on the server. Save the run ID before returning 202. A lost reply can still mean a run started. Retry with the same key and input only if starting a run now is acceptable.
