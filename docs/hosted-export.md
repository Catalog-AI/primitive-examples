# Verify a hosted CSV after a worker crash

Run a free synthetic export against [Primitive Systems](https://primitivesystems.dev/try). No signup, project key, wallet or package installation is required. The public trial has limited shared capacity. Only run it with permission. For repeated testing, use the [offline example](../examples/check.mjs).

Use Node 24 and inspect [the complete client](../examples/hosted-export.mjs) first. From the repository root, running `node examples/hosted-export.mjs` prints help without a request. The next command starts one hosted run, keeps the file in memory and requests deletion of its disposable trial.

```sh
node examples/hosted-export.mjs --run-free-sample
```

It sends only the fixed sample selection and a count of 200 synthetic rows. There is no user data, payment method or deployment. The code ignores project credentials, rejects redirects and keeps the trial token in memory.

## What the client checks

1. `POST /v1/trials` creates a trial. Verify the charge is zero and the trial has capacity. Keep its ID separate from the run ID. Send the token only as a Bearer credential to the same HTTPS origin.
2. `POST /v1/jobs/worker-crash/runs` sends `{"input":{"rows":200}}` with a fresh `Idempotency-Key`. Repeating the same submission with that key should recover the original run, even after a lost response.
3. Poll `GET /v1/runs/{id}`. A 202 means accepted. Wait for `status` to reach `succeeded` before verifying the result. The progress percentage may still be zero.
4. Read `GET /v1/runs/{id}/evidence`. The worker commits and exits 42. The retry reuses the same write record and exits 0. Require one confirmed write, complete coverage and no missing evidence.
5. Fetch `/v1/artifacts/{id}/download` with the artifact ID. Check that an anonymous request is denied. Verify the private response against its byte count and SHA-256, then count the unique data rows.
6. `DELETE /v1/trials/{id}` requests cleanup using the trial ID. A 401 on a subsequent read confirms the token has stopped working. Physical deletion is asynchronous.

If admission is closed or the run fails, stop. Do not retry with new keys or loop through new trials. Existing access expires within one hour. Use [the service status page](https://primitivesystems.dev/status) and the [API reference](https://primitivesystems.dev/openapi.json).

## Observed on December 18, 2026

One public AWS trial completed with the following measurements. They describe that run only. The elapsed time includes the replay, provisioning, polling, retry and download checks. The service's queue and execution counters cover narrower intervals. Attempt one had no measured execution duration.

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

[Eight offline tests](../examples/hosted-export.test.mjs) cover the success path, a nonzero price, two receipts that disagree, incomplete write evidence, a terminal failure, accidental public access, corrupt bytes and failed revocation. Run them with `node --test examples/hosted-export.test.mjs`. Continuous integration uses these fixtures and never consumes a trial slot.

[How to use a real Next.js app](../nextjs/README.md) · [Limits, pricing and payments](field-guide.md)
