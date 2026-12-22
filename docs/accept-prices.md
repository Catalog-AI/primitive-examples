# How can an app trust a price report after a retry?

Save `feed-audit.csv` only when the successful run belongs to the current shop approval, the export receipt agrees with the run evidence, and the downloaded bytes match the approved comparison. Check the shop again when saving and serving the file.

If the prepared input exceeds 256 KiB, [preview the full comparison and resume a multipart report](price-batch.md).

Two catalogs can produce the same differences. If a mug goes from $12 to $13 in **both** tables, it still has no row in the differences CSV. That is why the [server example](../examples/accept-prices.mjs) also binds a digest of the complete prepared job input, including unchanged SKUs and the currency. This checks the values approved for comparison. It says nothing about shopper-visible prices or delivery to a marketplace.

## Can the file ID change on a retry?

Yes. A worker can commit an export, lose the reply and exit. The next attempt writes identical content and receives the original export receipt. Read the promoted file from the successful attempt.

| Attempt in the test | Staged file | Export receipt | What the app can do |
| --- | --- | --- | --- |
| First, reply lost | `art_1` | `exp_A` committed | Wait. A commit alone cannot authorize a download. |
| Second, succeeds | `art_2` | `exp_A` reused | Verify `art_2` against the approval and save once. |

## Reproduce it locally

Use Node 24.20 or later on the 24.x line. From the root of a clean checkout, install the [registry SDK](https://github.com/primitivesystemsdev/typescript-sdk#install-in-an-application) and run the [recovery tests](../examples/accept-prices.test.mjs). This path works with npm 11 and 12 and needs no CLI.

```sh
npm install --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.0
node --test examples/accept-prices.test.mjs
```

Already using the [verified signed 0.2.0 tools](https://primitivesystems.dev/docs/install)? Keep `@primitivesystems/sdk` and run only the test command. The test expects exactly one SDK in the root package dependencies.

The tests use the actual SDK, the [standalone job](../jobs/prepared-prices.mjs), a loopback simulation of the Jobs API, and temporary SQLite databases. No project key or credit is needed. The first test drops the submission reply, reopens the database and recovers the run. It rejects a same-length damaged file before saving a valid one. Four concurrent completions on one database connection share two metadata reads and one download. Independent connections can fetch separately. Exactly one conditional update can save the result.

## Connect the example to a shop

To try a hosted run without the CLI, [review and activate the same job in the console](browser-prices.md#review-a-job-without-building-a-bundle) in a development project. Stop after activation if the server will submit the run. Submitting from the console as well can create a second billable run.

For the registry installation, configure the project's API origin and a key with read and run scopes on the server. Keep retries under application control.

```js
import { Jobs } from "@primitivesystemsdev/sdk";

const jobs = new Jobs({
  baseUrl: process.env.JOBS_API_URL,
  apiKey: process.env.JOBS_API_KEY,
  retries: 0,
});
```

Use a server-owned `DatabaseSync` connection and a Jobs client for **one fixed project and environment**. Keep the key on the server. Call `setup(db)` on a separate example database. Populate `shops(shop, owner)` from the app's trusted account records. Both IDs are positive integers. The example models a single owner per shop.

1. Obtain `owner` from the authenticated session. Review the [prepared-prices module, version and attempt policy](browser-prices.md). Save a server-generated `approvalId` from `crypto.randomUUID()` with the shop, owner, version and immutable source under the app's access controls. The source contains `catalog` and `feed` text plus `currency`.
2. After explicit approval, call `const revision = approve(db, owner, shop, versionId, source, approvalId)`. The ID is required. If the reply is lost, load the same review and reuse that ID. The transaction returns the original revision only for the same current shop, owner, version and comparison. A new ID means a new decision and can lead to a second charge even for identical prices.
3. Only while the user authorizes the cost of a first launch, call `await submit(db, jobs, owner, revision, source)`. After a [lost response](https://github.com/primitivesystemsdev/typescript-sdk#what-can-i-do-after-a-lost-response), reuse the same revision, input, project and environment. If authority has expired, stop and reconcile in Runs. [Each launched attempt can incur charges](https://primitivesystems.dev/pricing).
4. Before file expiry, call `await accept(db, jobs, owner, revision)` on a refresh or [verified completion](completion-webhooks.md). It returns `true` only for the winning save. A `false` result can mean an unfinished or unsuccessful run, a stale approval or a report already saved. Check status before considering another launch. Treat errors as unverified results.
5. On every [private download](private-downloads.md), call `report(db, owner, revision)`. Return a generic unavailable response for `null`. Serve verified bytes as an attachment with private, no-store caching. A shop transfer clears the current approval.

### What if the active version changes?

Before a new submission, the [version check](../examples/price-version.mjs) compares the active ID, module digest, input schema, timeout and attempt limit with the reviewed files. A missing or mismatched deployment stops the request. The app checks ownership again after that read.

Activation can race with submission. The API selects the active version when it accepts the job. A mismatched receipt or a withdrawn approval can leave a billable launch without a saved run ID. Check Runs before taking further action. Keep any previously saved revision when upgrading from the five-argument example. Never issue a fresh approval to recover an uncertain launch.

This example retains accepted reports in the app database. Apply your own retention, deletion and backup policies to those copies. Superseding an approval does not cancel a running job or erase old bytes. An app with teams must also recheck active membership at every access and write. Never accept a run ID, expected digest, version or file ID from the browser.
