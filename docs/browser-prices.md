# How do I run a private price report from my browser?

The [local price audit](https://primitivesystems.dev/tools/price-audit) gives you the CSV without an account. Stop there for a one-off comparison. If a project needs a run ID, a recoverable file and an execution record, you can run the same prepared comparison as a hosted job. A hosted run needs a verified workspace with custom jobs and credit. Each launched attempt is billable.

## Check the result before deploying

Open the price audit and keep the three sample mugs. Two prices match. The catalog lists `MUG-02` at 1,895 cents and the feed lists it at 1,995 cents. The entire 49-byte report is two lines, each ending with a newline.

```csv
sku,expected_cents,actual_cents
MUG-02,1895,1995
```

Under **Report details and job input**, record the report SHA-256 and choose **Save job input**. The expected digest for the sample is `4c28b95ac64e8445ccaf474dd875b32baf81745268fff4d5c28c8d59906d030e`. Inspect `input.json`. Its two tables contain every matched SKU and price in feed order, including unchanged offers. The currency is separate.

For your own exports, start with the [matching and currency rules](price-audit.md). Use only approved, non-sensitive snapshots. SKUs and prices alone can be confidential. If any rows need review or the prepared JSON exceeds 262,144 UTF-8 bytes, keep the comparison local. Do not split a pair by row number or silently discard mismatches.

## Review a job without building a bundle

The [ES module](../jobs/prepared-prices.mjs) and [manifest](../jobs/prepared-prices.json) are plain text. No package install, SDK or browser extension is needed. The module has no imports. It expects exactly the two prepared columns, unique SKUs in the same order, integer cents and one supported currency. It rejects extra fields and malformed or incomplete pairs.

| File | SHA-256 of the raw bytes at this revision |
| --- | --- |
| `prepared-prices.mjs` | `b6d26b2464de6fd510345fc8ca12e42adc602d7cb0d039ac7ed7d8590bf1e5ad` |
| `prepared-prices.json` | `7c45aafdf5b0d19c46303c9a2f69549ca9433c4df0b2b900e10334a15177a491` |

1. Open [Jobs](https://primitivesystems.dev/console/jobs) in a development project. Expand **Deploy a job** and choose **Review price audit**. The starter is hidden when `prepared-prices` already exists. Check the active version and digest before using an existing job. Use a separate development project if it belongs to another workflow.
2. Check the project, environment, module SHA-256, schema, two attempts and 30-second timeout. Stop on any mismatch. To review the files manually, use **Download raw file** on both files at this Git revision, select them in Jobs and choose **Review files**.
3. Choose **Upload reviewed version**, then **Activate version**. Activation affects new submissions to that job. These are separate actions.
4. Keep the sample or choose **Open JSON file** and select `input.json`. Check **Expected report · local preview**, the current version and the [reservation and per-attempt minimum](https://primitivesystems.dev/pricing). **Submit prepared-prices** sends the input to the service. The API selects the active version at submission.
5. Keep the run ID. If the response is lost, check **Runs** before trying again. If you find the run, open it. Otherwise follow the recovery steps below.
6. When the run succeeds, choose **Verify & download** before the result expires. In the [local comparison](https://primitivesystems.dev/tools/price-audit), open **Check downloaded files** and select **Check report CSV** for `feed-audit.csv`. Use **Check input JSON** for the original `input.json`. If the local comparison has closed, recreate it from the same two source files and currency.

For the sample, verify 3 compared, 1 changed and the report SHA-256 above. Two different catalogs can have identical differences. Checking both files covers the prepared input and the result bytes. It cannot prove which price a shopper saw or who owns a run.

## What if the tab reloads before I get a run ID?

When tab storage is available, [Jobs](https://primitivesystems.dev/console/jobs) can remember an unconfirmed request for one hour. Use the **same tab, account, project, environment, job and version**. Reopen your original JSON. The console did not save the input with the receipt. Choose **Retry same request** only after checking Runs and approving the possible charge. The console reuses the original key and checks the input. Formatting can change. The values and array order must stay the same.

If the first request reached the service, reusing the key recovers its run. If the first request never arrived, the retry can start a billable run. **Forget this request** clears local recovery and leaves any existing run intact. A new request can spend credit again. When storage is blocked, keep the original form open. If you closed it or the hour has elapsed, reconcile [Runs](https://primitivesystems.dev/console/runs) before making another submission.

## Reproduce the checks offline

For an app that needs to associate a report with a particular shop, [verify the receipt and save once](accept-prices.md). A retry can return a different file ID under the same export receipt.

From the repository root on Node 24.20 or later in the 24.x line, run the [standalone tests](../examples/prepared-prices.test.mjs).

```sh
node --test examples/prepared-prices.test.mjs
```

The tests compare results for all six currencies, check irregular inputs and simulate a lost reply after a commit. The local stub returns the same receipt on retry. The successful attempt reports its own file ID separately. This test does not contact a hosted worker or prove delivery to another system. An app handing out the report must still [authorize each download](private-downloads.md).
