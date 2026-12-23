# Check a saved job from a later Langflow conversation

An operator approves an inventory forecast once. A second flow lets an agent
check that run without permission to start another one.

## Try it offline

Use a self-hosted Langflow environment with the [LFX seed directory loader](https://github.com/langflow-ai/langflow/blob/badde20ae2e47fcd2ad691f10e6ac1fd1fd652a4/src/lfx/src/lfx/extension/loader/_startup.py#L114).
Tested with that LFX 1.15.0 source revision, Python 3.12 and HTTPX 0.28.1.
Review this directory first. Langflow imports Python code from its seed directories.

From the examples repository root, in a fresh shell with that environment active:

```sh
cd examples/langflow
export LANGFLOW_SEED_DIR="$PWD"
export PYTHONPATH="$PWD/primitive-jobs${PYTHONPATH:+:$PYTHONPATH}"
python -m lfx extension validate ./primitive-jobs
python check.py
```

Expect two loaded components, one simulated submission, then `running` and
`succeeded` with output withheld. The check uses in-memory HTTP and a saved JSON
receipt. It needs no server, model, Primitive account or key.

## Mount it on a self-hosted instance

Mount this directory read-only, for example at `/opt/primitive-langflow`.
Set `LANGFLOW_SEED_DIR=/opt/primitive-langflow` and add
`/opt/primitive-langflow/primitive-jobs` to `PYTHONPATH` in the Langflow
process. The first path contains the extension. The second lets Python import
its shared HTTP helper. Preserve any existing paths (colon-separated on Linux),
including `/opt/langflow/bundles` if you use the default seed directory.
Restart the instance and look for **Primitive Submit Job** and **Primitive Run
Status**. To remove them, restore the previous paths and restart.

## Optional development run

Use an [existing development job](../../python/README.md#connect-a-development-project).
Store separate server keys as Langflow secret variables.

1. Keep **Primitive Submit Job** outside the agent flow. Provide a read-and-run
   key, project ID, job name, reviewed active version ID and non-sensitive
   JSON input. For `inventory`, try `{"seed":41,"stock":300,"trials":100000}`.
   Save a unique request key with the approved input revision in your app.
2. Submission can spend credits. Check the budget, enable **Allow Submission**
   for one execution and turn it off again. Approval stays enabled until you
   change it. A deployment can race the active version check. If the response
   is lost, check Runs before retrying the identical input and request key.
3. Save the **Receipt** JSON alongside the owner and revision. In a separate
   flow, check the caller's access before loading it into **Saved Receipt**.
   Give **Primitive Run Status** a read-only key and the same project ID.
   Connecting the submission flow directly could submit another run.
4. Enable Tool Mode on the status component. Each call checks the saved run
   once. If `pending` is true, check the same receipt later. The only tool
   argument is **Include Output**. A successful inline result also requires
   the operator to enable **Allow Inline Output**. Validate results in your app.
