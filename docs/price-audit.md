# How do I find price differences between a product catalog and a shopping feed?

Compare a snapshot of the catalog with the feed for the **same market, currency and time**. Join on a shared variant SKU. Set aside duplicates, sales and missing offers before comparing base prices. A price difference tells you where to investigate. The two files alone cannot tell you what a crawler saw on a product page.

This [local command](../examples/price-audit.mjs) runs on Node 24.20+ in the 24.x line from this repository on macOS or Linux. It needs no install, credentials or network.

```sh
node examples/price-audit.mjs --demo
```

Expect three compared SKUs, two unchanged, one different and zero review items. The second mug costs $18.95 in the catalog and $19.95 in the feed. In `feed-audit.csv` the row is `MUG-02,1895,1995`. The complete 49-byte CSV has SHA-256 `4c28b95ac64e8445ccaf474dd875b32baf81745268fff4d5c28c8d59906d030e`.

For a hosted run without a CLI, [review the browser job](browser-prices.md). It accepts only the prepared output from a complete local comparison. A one-off report already works locally.

## Check your own files

Keep files and results in a private folder outside your repository. Trim both exports to the columns you need. Choose the currency the unlabeled amounts actually use.

```sh
node examples/price-audit.mjs \
  --catalog "$HOME/exports/catalog.csv" \
  --feed "$HOME/exports/offers.tsv" \
  --currency USD
```

The command prints counts, a report checksum and the exact size of the optional job input. Add `--out "$HOME/exports/check-01"` to write a **new** directory. Choose a new name on each run.

| File | How to use it |
| --- | --- |
| `feed-audit.csv` | Differences in feed order. Compare `expected_cents` from the catalog with `actual_cents` from the feed. Import the SKU column as text so your spreadsheet preserves leading zeros. |
| `review.csv` | One reason per uncertain SKU with the first record number and count on each side. A blank or unsupported SKU gets a separate row with the value omitted. Record numbers begin at 1 and include the CSV header. Quoted line breaks stay inside the record. |
| `summary.json` | Check `compared`, `changed`, `unchanged` and `review`. A header-only difference file is inconclusive when any row needs review. |

Both CSVs can contain commercial data. Keep them private. The JSON summary omits SKUs, prices, paths and file contents. Its checksum can identify a report you already have.

For a build check, add `--strict`. Exit 0 means all rows compared and agreed, 1 means differences with complete coverage, 3 means review is needed even if other prices differed. Bad arguments, unreadable files or invalid structure exit 2 in either mode. Read the status before using any output. The script never replaces a prior directory.

## Accepted formats

- Use UTF-8 CSV or TSV with one header row. Use LF or CRLF, including normal escaped quotes and quoted line breaks. Each file may contain up to 16 MiB, 100,000 data rows and 256 columns. Each cell is bounded at 262,144 UTF-16 code units.
- Choose one `sku` or `Variant SKU` column. Match text exactly, including case and leading zeros. An offer ID or a product ID can differ from a SKU. Map it upstream only if you can establish a one-to-one relationship. The tool never guesses.
- Choose one `price` or `Variant Price` column for decimal amounts such as `19.90` or `19.90 USD`. Alternatively, use `price_cents` for integer minor units such as `1990`. Headings are case-insensitive and underscores count as spaces. Extra descriptive columns are ignored.
- The selected currency must be USD, GBP, CAD, EUR, AUD or NZD. A `currency` or `currency_code` column, if present, must agree. A missing column uses the selected currency. No conversion or rounding. Thousands separators, negative values, fractions smaller than a cent and unsupported formats require review.
- Alternatively use **flat JSONL**, one record per line, up to 16,384 UTF-16 code units per line. Include `sku` and `price_cents` with optional `id` and `currency`. Convert a nested bulk export into that shape first.

```json
{"sku":"MUG-02","price_cents":1895,"currency":"USD"}
```

The SKU must begin with a letter, number or underscore. Additional characters may include combining marks, spaces, periods, slashes, colons and hyphens. Keep it within 128 UTF-16 code units without surrounding whitespace. The same check applies to its compatibility-normalized form. Keys that could introduce spreadsheet formulas or extra fields stay out of CSV output. The comparison uses the original text.

## What to investigate

| Reason | Next check |
| --- | --- |
| `duplicate` | Find repeated keys in the indicated file. Look for variants or markets sharing one SKU. No row wins a tie. |
| `only_catalog` or `only_feed` | Check inclusion rules, export time and whether both sides use variant SKUs. |
| `invalid_sku` | Look up the record by number. Supply the original string key in a supported form. |
| `price` or `currency` | Check units, decimal precision and the market. |
| `sale_price` | A populated sale price needs an effective date check. Resolve promotions before comparing a regular price. |

If both snapshots agree but Merchant Center still flags a mismatch, check the selected variant, landing page, sale timing and structured data. [Google's troubleshooting guide](https://support.google.com/merchants/answer/9773429?hl=en) covers that separate investigation.

## When does the comparison fit a background job?

Keep the local command for a one-off comparison. Use the [TypeScript job](../jobs/price-audit.ts) when a private app needs durable execution and a recoverable report from small approved snapshots. It uses the [same parser](../jobs/lib/price-audit.ts). Any unresolved row stops the job before it publishes a file.

The local check measures two sizes. `job.sourceBytes` counts the original file strings and currency as JSON. `job.bytes` counts the proposed job input after keeping just the SKU, the prices in cents and the currency. Both counts include UTF-8 encoding and JSON escaping. If a row needs review, `job.bytes` is null and no input file is offered.

One input must fit **262,144 bytes**. A 50,000-SKU [synthetic test](../examples/price-audit.test.mjs) drops from 6,388,986 to 1,700,100 bytes and still exceeds the limit. It finds 2,500 differences locally. A job cannot fetch a file from a URL. Splitting files before checking both populations could hide a duplicate. If your app needs background export receipts, [preview a batch with `--plan-batch`](price-batch.md). It validates the complete comparison before splitting any pairs.

To try a small job, follow the [signed install guide](https://primitivesystems.dev/docs/install) in a disposable checkout. Use a fresh private directory for this synthetic input.

```sh
sample="$(mktemp -d)"
node examples/price-audit.mjs --demo --out "$sample/check" --write-job-input
node examples/check-price-audit.mjs
./node_modules/.bin/primitivectl validate jobs/price-audit.ts --json
```

The optional `--write-job-input` adds `input.json` only with complete coverage and a fitting input. It creates two new CSV tables in feed order with the exact SKU and price in cents for **every matched row**, including unchanged prices. It discards titles, product IDs, notes, links and other unused fields. It never uploads anything. Inspect the file before using it. SKUs and prices can still be commercially sensitive. Keep sensitive or regulated data local.

The local test runs the prepared input, simulates an interruption after the write, retries the same input and checks the file ID separately from the commit receipt.

The [manifest](../jobs/price-audit.json) allows two attempts of 30 seconds. At the [current rate](https://primitivesystems.dev/pricing), the maximum credit reservation is $0.018 and a launched attempt costs at least $0.006. Validate is an offline preview. For an approved deployment, follow the [project setup](https://primitivesystems.dev/docs) with the `price-audit` job and use the reviewed input file. Reuse the exact same idempotency key for a lost submission response. Keep the returned run ID with its owner. Verify the artifact against `reportSha256` before [serving a private download](private-downloads.md).
