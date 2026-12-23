# Check a Primitive run in Dify

Import [check-run.yml](check-run.yml) to look up a saved Primitive run once. The workflow uses Dify’s built-in HTTP Request and Python Code nodes. It needs no plugin or model. It never submits, cancels or retries a job.

**Keep this workflow private.** Anyone who can invoke it can supply a run ID. Use a dedicated test project with synthetic data and restrict access to people allowed to read its runs. Dify receives the full run response even in **Status only** mode. Workflow traces may retain it.

## Try one receipt

1. Save the file and use [Studio → Create → Import App](https://docs.dify.ai/en/cloud/use-dify/workspace/export-import-apps) in a Dify workspace that accepts workflow YAML. Review the five nodes. The HTTP destination is `https://primitivesystems.dev/v1/runs/{id}` and requires outbound HTTPS.
2. Set the workflow’s empty **Secret** environment variable `PRIMITIVE_API_KEY` to a key with `read` access for the run’s project and environment. Keep the key out of inputs, source files and exports. Leave **Export secret values** off.
3. Test with the original receipt’s `id` (a `run_` prefix and 32 lowercase hexadecimal characters). Start with **Status only**. Read `run_id`, `status` and `next_action` in the final output.

| next_action | What to do |
| --- | --- |
| `check_later` | Keep the same ID. The run is queued, starting, running, waiting to retry or awaiting cancellation. Check it again later. |
| `review` | Inspect a failed, timed-out or cancelled run before taking action. |
| `check_result` | The run succeeded. To inspect a small JSON result, select **Include JSON** and check the same ID again. |

`result_json` is an empty string unless you request successful output. When present, parse it as JSON and validate it before use. A literal `null` can mean either a null result or expired content. The workflow does not retrieve or verify files. Large responses or results can exceed Dify node limits.

If the lookup fails, check the run ID, project, environment and key. Retry the lookup with the same receipt. A failed lookup leaves the job outcome unknown.

The [Dify 1.21.0 workflow engine](https://github.com/langgenius/dify/blob/1.21.0/api/uv.lock) loaded the DSL and ran synthetic cases with local substitutes for HTTP and code execution. A complete Dify workspace import and live Primitive calls remain untested.
