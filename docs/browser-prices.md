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

The [ES module](../jobs/prepared-prices.mjs) and [manifest](../jobs/prepared-prices.json) are plain text. No package install, SDK, browser extension or server credentials are needed to review them. Open both files at the same Git revision and use **Download raw file**. The module has no imports. It expects exactly the two prepared columns, unique SKUs in the same order, integer cents and one supported currency. It rejects extra fields and malformed or incomplete pairs.

| File | SHA-256 of the raw bytes at this revision |
| --- | --- |
| `prepared-prices.mjs` | `b6d26b2464de6fd510345fc8ca12e42adc602d7cb0d039ac7ed7d8590bf1e5ad` |
| `prepared-prices.json` | `7c45aafdf5b0d19c46303c9a2f69549ca9433c4df0b2b900e10334a15177a491` |

1. Open [Jobs](https://primitivesystems.dev/console/jobs) in a development project. If `prepared-prices` already exists, check its version and digest before proceeding. Use a separate development project if it belongs to another workflow.
2. Select the module and manifest. Choose **Review files**. Check the project, environment, module SHA-256, schema, two attempts and 30-second timeout. Stop on any mismatch.
3. Choose **Upload reviewed version**, then **Activate version**. Activation affects new submissions to that job. These are separate actions.
4. Replace the example input with the contents of `input.json`. Check the current version, [reservation and per-attempt minimum](https://primitivesystems.dev/pricing). **Submit prepared-prices** sends the input to the service. The API selects the active version at submission.
5. Keep the run ID. If the response is lost, check **Runs** before trying again. Reloading and resubmitting can start another billable run.
6. When the run succeeds, choose **Verify & download**. Compare `feed-audit.csv` with the local report before it expires. For the sample, verify 3 compared, 1 changed and the report SHA-256 above. A matching digest establishes equal file contents. It cannot prove which price a shopper saw.

## Reproduce the checks offline

From the repository root on Node 24.20 or later in the 24.x line, run the [standalone tests](../examples/prepared-prices.test.mjs).

```sh
node --test examples/prepared-prices.test.mjs
```

The tests compare results for all six currencies, check irregular inputs and simulate a lost reply after a commit. The local stub returns the same receipt on retry. The successful attempt reports its own file ID separately. This test does not contact a hosted worker or prove delivery to another system. An app handing out the report must still [authorize each download](private-downloads.md).
