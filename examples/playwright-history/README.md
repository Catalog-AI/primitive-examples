# Which tests does Playwright keep marking as flaky?

A test that flakes once on mobile and once on desktop can look like a repeat
offender. This report counts distinct flaky runs **per project**. Retry attempts
in one run count once. Skips stay out of the denominator. We use Playwright’s
`flaky` outcome, including when an expected failure passes first and fails
on retry.

Keep small reports inline if they fit your request budget. When parsing
several nights of results ties up the app, use a separate local worker.
It reads the original files on the same private disk. Only their ordered
SHA-256 fingerprints go into the request. The answer stores report numbers,
spec IDs, test indexes and counts. Project names and paths stay in the
original reports. No Playwright install or browser is needed.

## Try three synthetic runs

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x with npm 11. Review both scripts.
From this directory, in a POSIX shell, create a private folder and save its
printed path. The installer downloads the pinned worker from npm.

```sh
trial=$(mktemp -d "$HOME/playwright-history.XXXXXXXX") &&
  cp history.mts sample.mjs "$trial/" &&
  cd "$trial" &&
  pwd &&
  node sample.mjs &&
  node history.mts 3 &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --from './history.mts#history' &&
  node first-job/worker.mjs check-module
```

After `{"status":"loaded"}`, save the request and deliberately discard the
reply. You can now close this terminal.

```sh
node first-job/worker.mjs request week-1 < batch.json > /dev/null
```

In a new terminal, return to the printed folder. This checks the exact
request without creating another one.

```sh
node first-job/worker.mjs confirm week-1 < batch.json
```

On `pending`, review `first-job/job.json` and run the worker once.
On `succeeded`, skip straight to the result. Stop on errors or `conflict`
even if the command exits successfully. Keep the original queue and files.

```sh
node history.mts check &&
  node first-job/worker.mjs work-next --id week-1
```

After success, run `node first-job/worker.mjs result week-1`. Look for
`sample-checkout` with `testIndex: 0`, two flaky runs and three runs total.
In `reports/3.json`, the first test is desktop. Mobile flaked once. Its
other unexpected outcome does not make it a repeat flake.

## Use your own reports

In another fresh folder, replace `node sample.mjs` with a private
`reports/` directory containing 2–30 trusted, complete
[Playwright JSON reports](https://playwright.dev/docs/test-reporters#json-reporter)
numbered `1.json`, `2.json`, and so on. Change `3` to the file count and use a
fresh request ID throughout. Use one full report per run, the same projects,
stable test names, `repeatEach: 1` and no filtering or unmerged shards.
Tested with Playwright 1.66.0. Preserve each spec’s `id` and each test’s
`projectId`, even when the project ID is an empty string. Each file must fit
in memory alongside the accumulated counts. Keep logs and attachments private.

The ten highest flaky counts come first. Open `reports/<report>.json` for
the last flaky observation in input order. Search for the returned `spec`
ID and read `tests[testIndex]` on that spec, starting at zero. Its
`projectName` may be empty for an unnamed project.
Moving a file or renaming a suite starts a new history for that test.
If a file changes before pickup, restore the exact original. The worker
checks the bytes again before parsing. Never replace the queue to retry.
