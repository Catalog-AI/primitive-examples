# Verify a hosted CSV after a worker crash

The worker saves an export and crashes before it can acknowledge the request. Did the retry write a second copy?

- **[Try both retries in your browser](https://primitivesystemsdev.github.io/examples/retry/).** The page models two ways to retry a write in memory. Download a synthetic CSV or rewind to the crash.
- **Check locally.** [Try the same crash with two different retry policies](first-worker.md#try-a-worker-without-cloning-this-repository). With a stable request ID the retry leaves one record. A new ID leaves two. The exercise runs offline after npm downloads the package.
- **[Replay a CSV write in Python](../python/README.md#compare-two-csv-retries-with-python).** Use the same 200-row CSV as the hosted sample. Each attempt opens a new SQLite connection. Use Python 3.11+ with SQLite. The check runs offline.
- **Check on [Primitive Systems](https://primitivesystems.dev/try).** The hosted command uses 200 synthetic rows. It checks the write count and the private download, then requests deletion of the trial. [See how long the Python check took](#from-a-python-retry-to-one-hosted-export). No signup, wallet or project key is required.

## Keep the CSV or recover a lost reply

**In the browser**, use [Try](https://primitivesystems.dev/try) if you want to keep the file. If a reply goes missing, choose **Check trial again** in the same tab. Follow the existing run if you see it. If you can’t tell which run is yours, stop. **Retry same request** with the original row count can start a job if the first request never arrived. Use it only while the request is valid and you still have approval to start that job.

After success, choose **Verify & download** and **Export evidence** before the trial expires or you delete it. Keep both files private. You can [check them offline after expiry](retry-trace.md#can-i-check-a-saved-trial-after-it-expires). A receipt can’t restore a missing CSV.

**With the [Python client](../python/README.md#verify-a-free-hosted-export-from-python) or npm command**, decide before launch whether to [save the CSV](#try-the-export-without-cloning-the-repo). Once cleanup runs, a receipt can’t reopen the hosted file.

Already launched the sample? If the reply is missing, cleanup is incomplete or you’re unsure what happened, stop. Another launch can start a second job.

1. Let the original process finish cleanup if it’s still running.
2. Keep any JSON receipt. It tells you whether the hosted check passed.
3. Check the exit status and stderr from that launch. Only [open the CSV after a confirmed save](#try-the-export-without-cloning-the-repo). A file with the right name could belong to another process. If confirmation is missing, leave the file alone and report what’s still unknown.

**Using the Python or source client?** Let cleanup finish. Both request deletion. If a command exits without a result, stop. Running it again opens a new trial.

**In your own API client**, keep the original trial token in memory and send it only to `https://primitivesystems.dev`. Use the run ID from the 202 receipt with `GET /v1/runs/{id}`. If the receipt went missing, use the trial ID with `GET /v1/trials/{id}` and check `runs`. Stop if you lost the token, access expired or the run is ambiguous.

## Try the export without cloning the repo

If you only need to check the SQLite retry, stop after the first command. The optional hosted check uses synthetic rows and a private download.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, with npm 11, in a new folder.

**Check locally first.** Skip this if you just ran it. npm downloads [first-worker 0.33.0](https://www.npmjs.com/package/@primitivesystemsdev/first-worker/v/0.33.0) if needed. To reuse a cached copy, add `--offline` right after `npx`. An `ENOTCACHED` error means npm needs a download first. The check never contacts Primitive.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 --json
```

Expect exit code 0 and `"exercise":"first-worker"`. The `same` case has one record and `changed` has two. This verifies only the local retry.

**Then get the owner's explicit approval** for one real job on shared capacity. If you want the CSV, get approval to save a file too. The next command starts the job without a confirmation prompt. `--yes` only accepts npm's install prompt. Without approval, stop here and report the local result.

Review [the command](../examples/first-worker.mjs) and [the client](../examples/hosted-export.mjs). The client opens a trial with `{}` and submits `{"input":{"rows":200}}` under a random request key. It sends that submission twice on purpose to check that both receipts name the same run. The hosted worker creates the CSV. The sample sends no project files, project credentials or local export. The client rejects redirects.

Choose one client. Turn off automatic retries in your script, CI or agent, because the command can’t do that for you. Approval covers one launch. If you may have launched it already, [check that attempt first](#keep-the-csv-or-recover-a-lost-reply).

**Choose whether to keep the CSV before you press Enter.** The command below saves no file. To keep the CSV from this launch, append `--save-csv report.csv` to the same line.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 --run-free-sample
```

Saving works on macOS or Linux in a folder that supports local hard links. Start in an empty private directory. Use a new `.csv` filename without a path, up to 128 characters. It must start with an ASCII letter or digit and contain only ASCII letters, digits, `.`, `-` and `_`. The CLI rejects an existing name before it contacts the service.

Keep the terminal open and let cleanup finish. The client can pause for up to 100 intervals of five seconds while polling, plus time for network requests. Each request has a 15-second limit. Progress appears only when stderr is a terminal. The final JSON goes to stdout.

Three earlier checks took [about 86](#verify-the-retry-with-the-published-cli), [107](#observed-on-december-18-2026) and [165 seconds](#repeat-check-on-december-19-2026-utc) to verify the file. The published CLI run among them used [0.8.1](https://www.npmjs.com/package/@primitivesystemsdev/first-worker/v/0.8.1). We checked 0.21.0 locally on both supported Node versions and tested it against simulated responses. The hosted client file is identical in the published 0.8.1, 0.18.0 and 0.21.0 packages. This page has no hosted run or timing for 0.33.0.

A hosted success needs these fields in the JSON. Without `--save-csv`, it also needs exit code 0.

```json
{
  "rows": 200,
  "attempts": [42, 0],
  "replayMatched": true,
  "writes": 1,
  "bytes": 1593,
  "costMicroUsd": 0,
  "deletionRequested": true,
  "tokenRevoked": true
}
```

On success, the client matched every CSV byte, saw an anonymous download refused and got a 401 with the revoked token. The worker exit codes in `attempts`, the write count and the zero cost are the service's own report. Physical deletion happens later.

The output also includes the file's SHA-256, the anonymous HTTP status and timings. It leaves out the CSV, the token and the trial, run and file IDs.

**If you chose to save**, the CLI verifies the exact 1,593 bytes, requests deletion and confirms token revocation first. It then prints the hosted receipt as JSON and tries to save the file. The JSON doesn’t confirm the save. Look for exit code 0 and this line on stderr.

```text
Saved the verified CSV in the current directory.
```

Open the file locally.

```sh
head -n 2 report.csv
```

The first two lines are `id,total` and `1,10`. [Check all 200 synthetic rows and stage your own calculation offline](#check-all-200-rows-and-stage-your-own-calculation-offline).

If the save goes wrong, keep what you have and don’t launch again.

- **A successful hosted receipt with a save error** means the service completed its check but the CLI couldn’t save the file. If another file took the name at the last moment, the CLI leaves that file unchanged.
- **Broken stdout** can lose the JSON and still leave a saved CSV. Keep any error messages. Don’t start another trial.
- **An abrupt interruption** may leave a `.save-csv-*.tmp` file. Don’t treat it as a verified CSV.

**If the command stops without that JSON**, stop too. Report the hosted check as unconfirmed and don't launch it again.

- **HTTP 429** means a request or capacity limit. Follow [the 429 steps](#what-if-the-free-trial-returns-http-429).
- **A timeout or lost reply** leaves the outcome unknown. The service may have accepted the job. Leave the request alone.
- **A killed process** may lose the token before requesting deletion. The CLI never stores the token. The CSV also stays in memory unless you chose to save it.

On failure, check stderr. If a trial started and the client could not confirm token revocation, report cleanup as unconfirmed. Unclaimed access expires within one hour.

If you prefer [Python 3.11+](../python/README.md#verify-a-free-hosted-export-from-python), the standard library client can run the same hosted exercise. With `--check-local` it checks only the SQLite writes on your machine. From a checkout, `node examples/hosted-export.mjs` prints the [source client’s](../examples/hosted-export.mjs) instructions without contacting the service. The source client doesn’t accept `--save-csv`. A hosted launch from either client starts its own trial, so use one only in place of the npm command.

For repeated tests use `node --test examples/hosted-export.test.mjs` or `python3 -B python/test_free_export.py` from the repo root. Both simulate the service offline.

## Check all 200 rows and stage your own calculation offline

Start with the CSV saved by first-worker 0.33.0 or the [Python client](../python/README.md#verify-a-free-hosted-export-from-python). If you kept the JSON from stdout, save it beside the CSV as `receipt.json` in your private folder. Skip the receipt if you lost it. Never launch another job to recreate it. Only open the CSV if that launch exited 0 and printed `Saved the verified CSV in the current directory.` For browser downloads, [use the evidence inspector](retry-trace.md#can-i-check-a-saved-trial-after-it-expires).

Use Bash or Zsh on macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x. The [14 KB ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/sample-totals-f9f7a805) contains [sample-totals.mjs](../examples/sample-totals.mjs) and [check-job-input.mjs](../examples/check-job-input.mjs) side by side. Read both, then choose one way to run them. If you only kept the confirmed CSV, omit `receipt.json`. Stop on any error.

**Without a checkout**, open a terminal in the private folder that holds the confirmed `report.csv`. You need `curl`, `shasum` and `unzip`. This block downloads one ZIP from GitHub into a new `check/` folder and unpacks it only if the checksum matches.

```sh
test -f report.csv && mkdir -m 700 check && (
  cd ./check &&
  curl -qfsSL --proto '=https' --proto-redir '=https' -o sample-totals.zip https://github.com/primitivesystemsdev/examples/releases/download/sample-totals-f9f7a805/sample-totals.zip &&
  printf '%s  %s\n' 'e84ada866bb63a5dc89f732224569002ea2867abcfb0c2497dd6ea1a38797c46' sample-totals.zip | shasum -a 256 -c - &&
  unzip -n sample-totals.zip
)
```

Expect `sample-totals.zip: OK` before the list of unpacked files. The download sends no CSV, receipt or job.

If `check/` already exists, the block stops and leaves it unchanged. Reuse that folder only if you saw the `OK` line and `unzip` finished without an error. After any failure, run nothing from `check/`. Copy `report.csv` and any receipt to a new private folder and start this step there.

Stay in the folder with `report.csv` and run the check. The ZIP’s README uses the same command.

```sh
totals=$(node check/sample-totals/sample-totals.mjs report.csv receipt.json)
```

**With a reviewed checkout**, this whole section can run offline. Start in the same private folder and set `examples` to the absolute path of the checkout’s `examples/` folder.

```sh
examples=/absolute/path/to/checkout/examples
totals=$(node "$examples/sample-totals.mjs" report.csv receipt.json)
```

Expect `200 sample rows match, 1593 bytes, receipt fields match.` on stderr. Without a receipt, the line ends with `no receipt checked.` The shell keeps the JSON array from stdout in `totals` until you close the terminal. To get it back in a new one, return to the private folder and repeat your check command. It only reads the files. The checker labels test fixtures separately. It compares every byte with the fixed sample and checks the receipt fields, including the CSV’s SHA-256. All runs produce identical bytes. A match can’t establish which run made them or prove deletion.

### How many totals exceed 1,000?

The hosted receipt covers the export. The next commands create the completed local request that staging needs. Try the 200 verified totals as input. Keep a calculation this small inline in a real app.

If you already checked the file with the ZIP, stay in the shell and folder with `totals` set. Choose one block to define `run_totals_worker`, a short name for the setup commands below. Nothing is installed globally.

**Without a checkout**, use the published package with npm 11. The first call can download version 0.33.0 without asking, and later calls may contact npm again. Your code and input stay on your machine. To reuse a cached copy with no network, add `--offline` right after `npx`. An `ENOTCACHED` error means npm needs a download first.

```sh
run_totals_worker() {
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 "$@"
}
```

**With a checkout**, call the local file. This uses no npm or network. You can also set `cli` to the absolute path of `examples/first-worker.mjs` in an installed copy of `@primitivesystemsdev/first-worker@0.33.0`.

```sh
cli="$examples/first-worker.mjs"
run_totals_worker() {
  node "$cli" "$@"
}
```

The commands below run locally. Keep `--run-free-sample` out of them. That flag starts a hosted job.

**In a new terminal**, define `run_totals_worker` again. For a checkout, set `examples` first. Then `cd` to the absolute path of `calculation/` and continue from the step you reached. You no longer need `totals` once `sample.json` holds the array.

If you already tried saving a local request, reopen the original `calculation/` directory and check the path and disk. Skip to `confirm` below. For a new one, stay in the same shell on private, persistent local disk.

```sh
: "${totals:?Run the 200-row check in this shell first}" &&
mkdir -m 700 calculation && cd ./calculation &&
printf '%s\n' "$totals" > sample.json && pwd -P
```

Keep the printed path for a new terminal. If `calculation/` already exists, `mkdir` stops and leaves it unchanged. Check what it holds before you continue there.

Save this as `report.mts` in `calculation/`. To try your own logic, replace the body with a pure calculation before setup. Keep it in one file with no imports.

```ts
export function summarize(totals: number[]) {
  const large = totals.filter(n => n > 1000);
  return { count: large.length, total: large.reduce((sum, n) => sum + n, 0) };
}
```

Create the worker once.

```sh
run_totals_worker --init --from './report.mts#summarize'
```

Review `first-job/job.json` and your code. It runs with your permissions. Check the module and save once.

```sh
node first-job/worker.mjs check-module &&
node first-job/worker.mjs request demo-1 < sample.json
```

Missed the reply? Run `node first-job/worker.mjs confirm demo-1 < sample.json`. Stop on `conflict` even with exit code 0, or on an unknown status. For `pending` with no other worker running, run the first command. After `succeeded`, read the result with the second.

```sh
node first-job/worker.mjs work-checked demo-1 < sample.json
```

```sh
node first-job/worker.mjs result-checked demo-1 < sample.json
```

Expect `{"count":100,"total":150500}` for this example. Stage the calculation using the unchanged input. To stage again later, replace `review` with an unused name in each command.

```sh
run_totals_worker --stage-job demo-1 measure review < sample.json &&
cat review/jobs/*
```

**Read all three files.** The staged job expects the array under `items`. If you trust the code, compare using the original array, including its newline.

```sh
run_totals_worker --compare-job review < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. This [comparison](../examples/bring-a-job/README.md) checks one input locally. It uploads nothing and starts no trial.

## What the client checks

1. `POST /v1/trials` creates a trial. Verify the charge is zero and the trial has capacity. Keep its ID separate from the run ID. Send the token only as a Bearer credential to the same HTTPS origin.
2. Save a fresh `Idempotency-Key` before sending `{"input":{"rows":200}}` to `POST /v1/jobs/worker-crash/runs`. Keep the run ID from the 202 receipt. The client deliberately repeats the request with the same trial, key and body to verify replay. Once you have an ID, recovery only needs reads.
3. A 202 means accepted. Poll `GET /v1/runs/{id}` until the run finishes. Verify the result only if `status` is `succeeded`. The progress percentage may still be zero.
4. Read `GET /v1/runs/{id}/evidence`. The worker commits and exits 42. The retry reuses the same write record and exits 0. Require one confirmed write, complete coverage and no missing evidence.
5. Fetch `/v1/artifacts/{id}/download` with the artifact ID. Check that an anonymous request is denied. Verify the private response against its byte count and SHA-256. Compare the entire fixed CSV, including the heading, IDs 1 through 200 in order, each total equal to ten times its ID and a final LF. For your own data, [check against a trusted source](csv-completeness.md).
6. `DELETE /v1/trials/{id}` requests cleanup using the trial ID. A 401 on a subsequent read confirms the token has stopped working. Physical deletion is asynchronous.

If admission is closed or the run fails, stop. Do not retry with new keys or loop through new trials. Existing access expires within one hour. Use [the service status page](https://primitivesystems.dev/status) and the [API reference](https://primitivesystems.dev/openapi.json).

## What if the free trial returns HTTP 429?

A 429 can mean a request limit or shared capacity. A trial can have runs remaining even when the service returns `Daily reserve exhausted.` on submission. The [trial contract](https://primitivesystems.dev/openapi.json) documents the daily limit. Remaining shared capacity can change between requests.

Stop submitting jobs. If the example received a trial token, it requests deletion and checks for revocation before it exits. If cleanup failed, report it as unconfirmed. Do not open another trial, change the key or buy credits to get around a limit.

If you came from npm, use the [offline check](#try-the-export-without-cloning-the-repo). It can’t confirm a hosted run. If you have a checkout, you can also test how the client handles a limit. Run these commands from the repository root.

```sh
node examples/check.mjs
node --test examples/hosted-export.test.mjs
```

- **SQLite experiment** — A worker commits and crashes. Its retry produces one write with a stable key and two with a changed key. Both files have 100,000 data rows and the same hash.
- **Simulated API** — The client stops on a 429 during admission or submission. It requests cleanup only if it has a trial, then checks whether the token still works.

Record the two outcomes separately. For example, “The local retry wrote once with the same key. The hosted sample hit a 429, so I could not verify the hosted file or its access controls.”

## Observed on December 18, 2026

These measurements describe one public trial of the hosted export. The elapsed time includes the replay, provisioning, polling, retry and download checks. The service's queue and execution counters cover narrower intervals. Attempt one had no measured execution duration.

| Check | Observed |
| --- | --- |
| Same request and key | Same run ID and creation time |
| Exit codes | 42, then 0 |
| Committed writes | 1 |
| Unique data rows | 200 |
| Private file | 1,593 bytes |
| SHA-256 | `276d2b32265d750026b009ccb6ae35e79b2d5d275381799a22b6e488c1182179` |
| Anonymous download | HTTP 401 |
| Elapsed to verified download | 106.604 seconds |
| Reported queue / execution | 36 ms / 210 ms |
| Customer charge | $0 |
| Cleanup | Deletion requested and token revoked |

## Repeat check on December 19, 2026 UTC

A [second check using the same client](https://github.com/primitivesystemsdev/examples/blob/953181090600393f4a9693dc66026fa6ebf7ae80/examples/hosted-export.mjs) started at 00:00:16 UTC. Replaying the submission returned the same run. The first attempt exited 42 and the retry exited 0. There was one confirmed write. All 200 rows, the byte count and the SHA-256 matched the table above. Anonymous access returned 401. The trial reported $0, and the client requested deletion and verified token revocation.

The client measured 164.729 seconds to verify the download. The service reported 67 ms in queue and 210 ms of execution. The [100,000-row starter test](../saas-starter/README.md) uses a simulated Jobs API and exercises application restarts and authorization separately.

## Verify the retry with the published CLI

At 00:39 UTC on December 24, 2026, we ran the free sample from the
[published 0.8.1 package](https://www.npmjs.com/package/@primitivesystemsdev/first-worker/v/0.8.1)
with Node 24.24.0. The first attempt exited 42 and the next exited 0. Replaying
the submission returned the same run ID and creation time. The job wrote
one CSV. Its row count (200), size (1,593 bytes) and SHA-256 matched the
December 18 check.

The client took 85.981 seconds to verify the file. The service reported
107 ms in the queue and 191 ms of execution. The client clock includes
time spent waiting for the worker to start and retry, polling and downloading.
Use the client clock when deciding how long a person might wait. This is one
sample on shared capacity.

The job reported a $0 customer charge. The anonymous download returned 401.
The client requested deletion and confirmed token revocation.

For the opposite end of the request, [see a real NGINX 504 before the caller
gets a receipt](../examples/invoice-http/gateway-timeout.md#try-a-real-nginx-timeout).
That check runs locally and needs no account.

## From a Python retry to one hosted export

On December 25, 2026 at 06:32 UTC we downloaded the [Python client](https://github.com/primitivesystemsdev/examples/blob/76c6b30d1f4e8ce6494d4a943fd79871ecd3b465/python/free_export.py) and ran it with Python 3.14.5. [Try the two checks](../python/README.md#compare-two-csv-retries-with-python) with Python 3.11 or later.

| What we checked | What we saw |
| --- | --- |
| SQLite after losing the reply | One export with the same request ID, two with a new ID |
| Hosted submission sent twice with one ID | Both replies identified the same run |
| Worker exits | 42 after the write, then 0 on retry |
| Saved file | One confirmed write. All 200 rows and 1,593 bytes matched the local file |
| Access and cleanup | Anonymous download returned 401. The client requested deletion and confirmed token revocation |
| Trial charge | $0 |

Both files had SHA-256 `276d2b32265d750026b009ccb6ae35e79b2d5d275381799a22b6e488c1182179`.

**The caller waited 81.044 seconds** through file verification. The service reported 164 ms in queue and 217 ms of execution. The client timer includes other work such as replaying the submission, waiting for the retry, polling and downloading the file. This single run doesn’t tell us how much time each step took or how long the next job will take. If a person is waiting on the page, give them a way to come back and check the saved request.

## Check the client offline

[Offline tests](../examples/hosted-export.test.mjs) cover the success path, capacity limits, error redaction, a nonzero price, two receipts that disagree, incomplete write evidence, a terminal failure, accidental public access, corrupt bytes and failed revocation. Run them with `node --test examples/hosted-export.test.mjs`. Continuous integration uses these fixtures and never consumes a trial slot.

[How to use a real Next.js app](../nextjs/README.md) · [Limits, pricing and payments](field-guide.md)
