# Primitive jobs in self-hosted n8n

For a first worker, run a stock forecast on your machine and use n8n’s built-in nodes to make a CSV. If you already deploy jobs to Primitive, [install the private node](#build-and-test-without-a-key) to read a saved receipt.

## Turn a local stock forecast into a CSV

How often would 350 units run out compared with 400? Try both with the same 10,000 simulated months. You don’t need an API key or a community node. The queue stays local. The workflow contains the completion status and three counts, which n8n can retain in execution history.

On GitHub, choose **Download raw file** for [local-inventory.mjs](local-inventory.mjs) and [inventory-summary.json](inventory-summary.json). Save both originals in an empty private folder. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh. In that folder, create the worker.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --forecast
```

Stop if setup fails. Review the helper, template and the generated `forecast-worker/` files, especially `forecast.ts`, `sample.json` and `first-job/job.json`. Run the 350-unit forecast on one private disk.

```sh
node forecast-worker/first-job/worker.mjs request stock-1 < forecast-worker/sample.json &&
node forecast-worker/first-job/worker.mjs work-next --id stock-1 &&
node local-inventory.mjs stock-1 --init < forecast-worker/sample.json
```

The helper checks the saved request against the original input bytes and job definition. It creates **inventory-local.json** beside the helper, with five built-in nodes and a manual trigger.

In a blank n8n workflow, select [Import JSON](https://docs.n8n.io/build/manage-workflows/export-and-import) or **Import from File** and choose **inventory-local.json**. Click **Execute workflow**, open **Download inventory CSV** and download `data` under **Binary**. Expect a row marked `local` with 623 stockouts (6.23%) and 9,774 missing units.

Try 400 units with the same simulated demand. Keep the first input unchanged.

```sh
(set -C; printf '%s\n' '{"seed":2026,"stock":400,"trials":10000}' > stock-2.json) &&
node forecast-worker/first-job/worker.mjs request stock-2 < stock-2.json &&
node forecast-worker/first-job/worker.mjs work-next --id stock-2 &&
node local-inventory.mjs stock-2 < stock-2.json
```

After a successful check, open **Paste local forecast**. Replace the entire JSON with the helper’s last line (the one containing `output`). Run again for 17 stockouts (0.17%) and 130 missing units. The workflow keeps the previous forecast until you replace it. If the check fails, stop before exporting a stale row.

To resume after a lost reply, rerun just the helper with the same ID and original bytes. It never submits work. It stops on pending, unknown or mismatched requests. Use `--init` only to create the import file once.

## Build and test without a key

Start a deployed JavaScript or TypeScript calculation and keep its receipt. A later execution of the same workflow can fetch the result without starting the job again.

This is a private node example for self-hosted n8n. It has no runtime dependencies beyond the host's `n8n-workflow` package. It has not been submitted for n8n Cloud verification.

From this directory, use Node 24.20 or later on the 24.x line and npm. The install downloads development tools. The build, tests and packaging work offline.

```sh
npm ci --ignore-scripts
npm run build
npm run lint
npm test
npm pack --ignore-scripts
```

The tests use n8n's Workflow and expression engine with a simulated HTTP helper. They exercise a lost reply, a new execution reading the saved receipt and bounded polling. The tarball is `n8n-nodes-primitive-0.1.0.tgz`.

## Check the tarball with a self-hosted n8n installation

On macOS or Linux with a global npm installation of n8n, run this from the same source directory after packing. For a local installation, pass the absolute path to the host's `node_modules` directory instead. Use the same Node 24 runtime as the host.

```sh
modules="$(npm root -g)"
node test/check-native.cjs "$modules/n8n/node_modules:$modules"
```

The check extracts the tarball into a temporary profile. It uses n8n's custom node loader, execution context, expressions and authenticated HTTP helper. A synthetic credential provider directs the requests to a loopback server. The test refuses an unapproved submission, submits one example, saves the receipt as JSON and reads it in a fresh execution. It also checks that a changed request key fails before any further HTTP call. Expect `PASS CUSTOM.primitive primitiveApi`. The check removes its temporary profile.

This uses internal n8n modules. It was tested with the versions used by n8n 2.50.18 (`n8n-core` 2.50.17 and `n8n-workflow` 2.50.14). Other releases may change those imports. The source unit tests use `n8n-workflow` 3.7.2.

## Install privately

For a first install, run the following as the same OS user that runs n8n. It creates a dedicated folder and stops if that folder already exists. No npm publication is required.

```sh
(
  set -eu
  archive="$PWD/n8n-nodes-primitive-0.1.0.tgz"
  test -f "$archive"
  custom="$HOME/.n8n/custom"
  mkdir -p "$custom"
  mkdir "$custom/primitive"
  tar -xzf "$archive" -C "$custom/primitive" --strip-components=2 package/dist
)
```

If the host uses a [different custom extension directory](https://docs.n8n.io/hosting/configuration/configuration-examples/custom-nodes-location/), set `custom` to that directory. Keep `nodes/`, `credentials/` and `icons/` together. Install on each worker that runs the workflow. Restart n8n and those workers when safe, then look for **Primitive** and **Primitive API**. The private loader registers the node as `CUSTOM.primitive` for workflow JSON. See [n8n's private node guide](https://docs.n8n.io/connect/create-nodes/deploy-your-node/install-private-nodes/).

## Try an inventory CSV without a key

After the private install, open [inventory-summary.json](inventory-summary.json) and choose **Download raw file** on GitHub. In a blank workflow, open the three-dot menu, choose **Import from File** (or **Import JSON**) and select the file. Leave **Read saved run** disabled. Click **Execute workflow**, then open **Download inventory CSV** and download `data` from **Binary**.

The sample uses the [inventory simulation’s reproducible result](../docs/inventory.md). Expect one row marked `sample`. Demand exceeded stock in 49.415% of 100,000 simulated months. The average shortage across all months was 13.19085 units. The sample makes no requests and starts no jobs.

To check a real receipt, copy **Read saved run** and the three following nodes into the **saved workflow that submitted the job**. Connect the reader to an authorized lookup returning one `requestKey` and `receipt` pair as described below. Select a read-only credential for the same `inventory` version, enable the reader and run once. It checks the project and reads the run once. Only a successful run with plausible inventory counts produces a CSV. For a pending result, reload the row later. Inspect the false branch for failed runs or unexpected output.

## Connect one reviewed job

Create a **Primitive API** credential in n8n. Set the project ID, job name, reviewed version ID and project key. For **Get Run**, use a key with `read` scope and leave **Allow Submission** off. **Submit Job** requires `read` and `run` plus explicit approval in the credential. It can spend project credit. Check the [job limits](https://primitivesystems.dev/limits), timeout, retries and budget first. Coordinate deployments with submissions. A version change after preflight can still incur a charge.

Keep the key in the credential. Use a normal workflow node for submissions. Send one item at a time and keep **Retry On Fail** off. If you need to process a list, use **Loop Over Items** with batch size 1.

## Example workflow for an inventory forecast

Save the workflow first. Suppose your deployed `inventory` job accepts a starting stock and simulation settings.

1. **Load an approved revision.** In a protected table save the owner, input and an opaque key unique to this revision, such as `inventory/revision-42`. Keep the owner in the table. Use a trusted lookup and check authorization before each access.
2. **Submit Job.** Set **Request Key** to the table's key. For this example use `{"stock":300,"seed":41,"trials":100000}` as **Input**. The worker cannot make outbound requests. Send only non-sensitive JSON objects up to 256 KiB. The node prefixes the key with `n8n/<workflow ID>/`. The complete key must fit 128 characters.
3. **Persist the receipt.** Save `{{ JSON.stringify($json.receipt) }}` to that revision's row. Keep the original key and input unchanged. If another receipt already exists, compare its ID before proceeding. The node does not manage your table.
4. **Get Run.** In the same saved workflow, route existing receipts directly here. Load the saved row. Use `{{ $json.requestKey }}` and `{{ $json.receipt }}`. Never use a receipt supplied by an untrusted caller. The node checks workflow ID, request key, project, job, version and returned run ID. These checks depend on a trusted row.
5. **Route by status.** Only `succeeded` returns `output`. Stop on `failed`, `timed_out` or `cancelled`. For pending runs, use a Wait node and reload the row before reading again. Put a deadline on that loop. **Maximum Checks** limits a single invocation to 1–5 reads two seconds apart. The default is one. Responses are limited to 2 MiB.

If the submission reply is lost, check the project's runs. Only retry with the same workflow, original input and original key after approval. The retry can start work if the first request never arrived. Copying the workflow changes its ID and request key. Recheck the owner's access before delivering the output. n8n may retain workflow input and output in execution history.

## License

The [MIT license](LICENSE) covers this example's code and documentation. Branding, trademarks and the hosted service are excluded. Dependencies retain their own licenses.
