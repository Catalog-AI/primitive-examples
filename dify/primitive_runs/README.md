# Primitive Runs for Dify

Use **Get Primitive run** when another step already submitted a background job and saved the receipt. A scheduled check can collect a report without keeping the original workflow open. Each invocation checks once. It cannot start, cancel or replay a job.

## Set up the tool

1. Install the Primitive Runs package through your Dify administrator’s approved plugin installation path. For a local build, see [the build and test instructions](https://github.com/primitivesystemsdev/examples/tree/main/dify).
2. In [Primitive](https://primitivesystems.dev), ask a workspace owner for a server key for the project and environment that own the job. Use only non-sensitive job data. Select the narrowest key with `read` access. A separate project helps limit what the workflow can read.
3. In Dify, open **Tools**, select **Primitive Runs** and save the key in the secret credential field. Keep it out of prompts and workflow inputs. Dify needs outbound HTTPS access to `primitivesystems.dev` on port 443. Credential validation calls `GET /v1/me`.
4. Add a **Get Primitive run** tool node to a private workflow. Map **Run ID** to the original receipt’s `id` from a trusted step. Verify the caller may read that run before calling the tool. A run ID alone does not establish ownership. Keep **Include successful JSON output** off unless the workflow may receive the contents.

## Route the result

Each call makes one authenticated `GET /v1/runs/{id}`. Use the node's `status` variable in an IF/ELSE node. Its JSON output contains a record like this synthetic example.

```json
{"run_id":"run_0123456789abcdef0123456789abcdef","status":"running"}
```

| Status | Workflow action |
|---|---|
| `queued`, `starting`, `running`, `retry_wait`, `cancel_requested` | Keep the receipt and check again later with a bounded schedule. |
| `succeeded` | If enabled, read `output` and `content_expires_at` from the JSON record. Validate the expected result before using it. |
| `failed`, `timed_out`, `cancelled` | Route to the owner for review. |

A successful job may have returned JSON null or its content may have expired. Check the expiry before relying on a null result. The tool does not retrieve or verify artifact files. Treat returned data as untrusted. Do not execute it or pass it to a model without approval.

For example, use the saved ID for a nightly inventory report. On success, check that the JSON contains the expected report date before publishing. Key the publication by report date and owner so another check cannot publish it twice.

A missing run, rejected key, network error or unexpected response fails the tool invocation. Use the node's error path. Check the same receipt again after resolving the error. A lookup failure does not establish the job's outcome.

[Source](https://github.com/primitivesystemsdev/examples/tree/main/dify/primitive_runs) · [Privacy](PRIVACY.md) · [Contact the Primitive Systems maintainers](https://github.com/primitivesystemsdev/examples/issues). Report only sanitized reproduction steps.
