# Keep an invoice job across Render deploys

Keep the web app stateless. It asks a [private service](https://render.com/docs/private-services)
to save three synthetic amounts and can check the result after a restart.
Only that service opens SQLite. You start one calculation from its running
instance. Nothing polls or runs a job on its own.

**Check the cost and destination before deploying.** This creates one paid
private service and a 1 GB [persistent disk](https://render.com/docs/disks).
Review [Render pricing](https://render.com/pricing), the workspace, region
and private network with whoever approves the bill. Compute and storage
can keep costing money while idle. You can use this without a Primitive account. Keep this small sum inline in a real app.

## Create the private service once

1. In your fork of this repository, review [render.yaml](render.yaml) and
   [service.mjs](service.mjs). Pick an **unused** service name. Set the
   region to match your existing Render web app and push the reviewed changes
   to your branch. Use the same workspace. Check that both services can
   communicate over the [private network](https://render.com/docs/private-network).
2. In Render, choose [New → Blueprint](https://render.com/docs/infrastructure-as-code).
   Connect the reviewed branch. Set Blueprint Path to
   `examples/invoice-job/render/render.yaml`. Keep the repository root as
   the working directory. Check that the plan adds only the intended
   service and disk. Apply only after approval. Service auto-deploys are off.
   For manual Blueprint updates, set Auto Sync to No in Blueprint Settings.
3. Check the service's Disk page. Confirm the new, empty disk is mounted at
   `/opt/render/project/src/invoice-worker/first-job/state`. Review the generated
   `invoice-worker/report.mts` and `invoice-worker/first-job/job.json`.
   In the private service's [Dashboard Shell](https://render.com/docs/ssh)
   on the **running instance**, start at the repository root. Prepare the queue
   once and check its initial counts.

```sh
node examples/invoice-job/render/service.mjs prepare &&
node invoice-worker/first-job/worker.mjs summary
```

Expect zero pending and zero completed. Skip preparation on every restart.
A build, one-off job or another service cannot access this disk.

## Call from your web app

Copy [call.mjs](call.mjs) to your web app's server code. Check the caller's
[Node version](https://render.com/docs/node-version) separately. Use a supported
release with built-in `fetch`. Keep the address and key server-side.

If the app uses a Blueprint, add these entries to its existing `envVars`.
Use the deployed service's name in both [references](https://render.com/docs/blueprint-spec#referencing-service-properties).
Sync the caller’s Blueprint after setup and whenever the service key changes.

```yaml
- key: INVOICE_SAMPLE_ADDRESS
  fromService: {type: pserv, name: invoice-sample, property: hostport}
- key: INVOICE_SAMPLE_KEY
  fromService: {type: pserv, name: invoice-sample, envVarKey: INVOICE_SAMPLE_KEY}
```

Without a Blueprint, open the app's [Environment settings](https://render.com/docs/configure-environment-variables).
Set `INVOICE_SAMPLE_ADDRESS` to the private service's **Internal Address**
(`hostname:10000`, without `http://`). Set `INVOICE_SAMPLE_KEY` to the same
generated value as the private service using your approved secret handling.
Keep it out of code, shell commands and logs.

Deploy the caller with both values and the new file. Import `{ invoice }`
from `./call.mjs`. Call `await invoice("submit")`
from a trusted server action, then `await invoice("check")` on a later request.
Both methods use one fixed invoice. If your app has shell access, you can
try them in the directory containing `call.mjs`.

```sh
node call.mjs submit
node call.mjs check
```

Expect `pending`. If the submit reply disappears, use **check**. It verifies
the original amounts without saving anything. You can restart the app here.

## Finish and recover

Return to the **private service's running Shell**. The work command runs
only the reviewed invoice.

```sh
node examples/invoice-job/render/service.mjs work
```

It confirms the saved input before running just its ID. Now `node call.mjs check`
in the web app returns `succeeded`, count 3 and total 250 cents. Repeating
`work` returns the saved receipt. HTTP 409 means the saved input or job differs.
For 401, check that both services have the same key. A 503 leaves the outcome
unknown. Stop and check the original files and disk.

After a redeploy, verify the original mount. In the private service, run
`node invoice-worker/first-job/worker.mjs summary`. In the caller, run
`node call.mjs check` before finishing pending work. The generated
`sample.json` uses different whitespace and will conflict under this ID.
Never prepare a replacement queue to recover an existing request.

This is one trusted app using private HTTP, one synthetic invoice and one disk.
It cannot separate end users. Do not expose it publicly or send customer data.
Disk-backed services have a brief deploy interruption and cannot scale out.

To stop trial charges, remove the caller integration and any Blueprint
references, sync and remove both variables from the caller's Environment page.
Render [preserves omitted variables](https://render.com/docs/blueprint-spec#setting-environment-variables).
[Remove the private service definition and sync](https://render.com/docs/infrastructure-as-code#deleting-resources)
before deleting the dedicated service and disk with approval. Removing the
definition alone leaves resources running. Deleting the disk loses its data.
