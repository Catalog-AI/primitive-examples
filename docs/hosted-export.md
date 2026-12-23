# Verify a hosted CSV after a worker crash

Run a free synthetic export against [Primitive Systems](https://primitivesystems.dev/try). No signup, project key, wallet or package installation is required. The public trial has limited shared capacity. Only run it with permission. For repeated testing, use the [offline example](../examples/check.mjs).

Choose one client for the hosted run. [Python 3.11 or later](../python/README.md#verify-a-free-hosted-export-from-python) works with the standard library alone. You can first try `python3 -B python/test_free_export.py` from the repository root. Those tests simulate the service offline.

## Try the export without cloning the repo

On Node 24.20+ on the 24.x line, review [the command](../examples/first-worker.mjs) and [the client](../examples/hosted-export.mjs) first. With npm 11 and Git, use the command below once in an empty directory. Pin the code by replacing `main` with the full commit ID you reviewed.

**This starts a real hosted job.** Get approval before using shared capacity. To stay local, [run the crash exercise](first-worker.md) instead.

```sh
npm exec --ignore-scripts --yes --package=github:primitivesystemsdev/examples#main -- primitive-first-worker --run-free-sample
```

If you already have the repo, use `node examples/hosted-export.mjs --run-free-sample` from the root instead. Both commands run the same client once. It keeps the CSV in memory and requests deletion of the disposable trial. Check for exit code 0 and both `deletionRequested` and `tokenRevoked` set to `true`. If it fails, stop and read the message before taking any other action.

It sends only the fixed sample selection and a count of 200 synthetic rows. There is no user data, payment method or deployment. The code ignores project credentials, rejects redirects and keeps the trial token in memory.

## What the client checks

1. `POST /v1/trials` creates a trial. Verify the charge is zero and the trial has capacity. Keep its ID separate from the run ID. Send the token only as a Bearer credential to the same HTTPS origin.
2. `POST /v1/jobs/worker-crash/runs` sends `{"input":{"rows":200}}` with a fresh `Idempotency-Key`. Repeating the same submission with that key should recover the original run, even after a lost response.
3. Poll `GET /v1/runs/{id}`. A 202 means accepted. Wait for `status` to reach `succeeded` before verifying the result. The progress percentage may still be zero.
4. Read `GET /v1/runs/{id}/evidence`. The worker commits and exits 42. The retry reuses the same write record and exits 0. Require one confirmed write, complete coverage and no missing evidence.
5. Fetch `/v1/artifacts/{id}/download` with the artifact ID. Check that an anonymous request is denied. Verify the private response against its byte count and SHA-256. Compare the entire fixed CSV, including the heading, IDs 1 through 200 in order, each total equal to ten times its ID and a final LF. For your own data, [check against a trusted source](csv-completeness.md).
6. `DELETE /v1/trials/{id}` requests cleanup using the trial ID. A 401 on a subsequent read confirms the token has stopped working. Physical deletion is asynchronous.

If admission is closed or the run fails, stop. Do not retry with new keys or loop through new trials. Existing access expires within one hour. Use [the service status page](https://primitivesystems.dev/status) and the [API reference](https://primitivesystems.dev/openapi.json).

## What if the free trial returns HTTP 429?

A 429 can mean a request limit or shared capacity. A trial can have runs remaining even when the service returns `Daily reserve exhausted.` on submission. The [trial contract](https://primitivesystems.dev/openapi.json) documents the daily limit. Remaining shared capacity can change between requests.

Stop submitting jobs. If the example received a trial token, it requests deletion and checks for revocation before it exits. If cleanup failed, report it as unconfirmed. Do not open another trial, change the key or buy credits to get around a limit.

From the repository root, run these two checks offline with Node 24.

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

The client measured 164.729 seconds to verify the download. The service reported 67 ms in queue and 210 ms of execution. These are two individual checks of the small hosted sample. The [100,000-row starter test](../saas-starter/README.md) uses a simulated Jobs API and exercises application restarts and authorization separately.

[Offline tests](../examples/hosted-export.test.mjs) cover the success path, capacity limits, error redaction, a nonzero price, two receipts that disagree, incomplete write evidence, a terminal failure, accidental public access, corrupt bytes and failed revocation. Run them with `node --test examples/hosted-export.test.mjs`. Continuous integration uses these fixtures and never consumes a trial slot.

[How to use a real Next.js app](../nextjs/README.md) · [Limits, pricing and payments](field-guide.md)
