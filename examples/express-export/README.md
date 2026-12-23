# Finish an Express CSV export while the API is stopped

An Express 5 route saves a month in SQLite before returning HTTP 202. Stop Express and let the [generated worker](../first-worker-package/README.md) find the request. Restart the API and download the result with the original request key.

Building a client? [Import the OpenAPI 3.1 contract](CONTRACT.md) to try the three routes. If the API stops before you get a reply, check the saved key before sending another request. In React, [poll a saved export with TanStack Query v5](REACT-QUERY.md).

## Watch the worker finish after Express exits

Use Node 24.20+ on 24.x and npm 11. From the repository root run

```sh
cd examples/express-export
npm ci --ignore-scripts
node restart.mjs
```

The [demo](restart.mjs) starts Express on a local port and saves the November request. Look at the process IDs. The first server exits before the worker starts. The next server uses GET to find the same export. The demo verifies all 2,377,880 bytes, checks that another pickup returns `idle` and deletes its temporary directory. It leaves any existing `first-export` folder alone.

## Lose the 202 response

Run `npm test` in the same folder. Only installation needs internet access. The tests drop the first response after the save, close the HTTP listener and SQLite connection, and reopen the app to recover the request. They run the worker in a separate process and compare the downloaded bytes. Two users can both request `report` without sharing a receipt.

## Keep the worker

Stay in `examples/express-export` for both commands on a private machine. The local server treats every caller as one demo user. Use synthetic data only.

```sh
npm run starter
node server.mjs
```

The starter refuses an existing `first-export` directory. Choose the form or curl for the same November request.

### From the export page

1. Open the local page printed by the server. Click **Start 2026-11 export** once. When you see **Request saved**, close the tab and stop Express with Ctrl+C.
2. Run `npm run work-next` in the same directory, then `node server.mjs`.
3. Open the new page URL. Choose **Check status**, then **Download CSV (100,000 rows)**. The first button stays disabled once the page finds the receipt.

The [page](report.html) uses a [form adapter](export-button.mjs) that sends a PUT only when you submit. If that reply is lost, it uses GET to check the same key. A missing export lets you submit again. Closing the tab stops the checks and leaves the saved request alone.

To reuse the form, take the stable key and month from the signed-in user's export history. Keep the form and API on the same origin. The demo serves only the HTML and two modules alongside the routes. Keep the SQLite database outside any public directory.

### With curl

In a second Bash or Zsh terminal, paste the `export URL=...` line printed by the server. Then run

```sh
curl -i -X PUT -H 'Content-Type: application/json' -d '{"month":"2026-11"}' "$URL"
```

Expect HTTP 202 and `Location: /exports/november`. Repeat the request if the reply goes missing. A different month under the same key returns 409. If another writer is busy, wait for the 503 response’s `Retry-After` interval and retry the same request.

Stop Express with Ctrl+C. In the first terminal, finish one request and restart the API.

```sh
npm run work-next
node server.mjs
```

Paste the new `export URL=...` line in the second terminal because the port can change. Read the saved request without another PUT.

```sh
curl -fsS "$URL"
curl -fsS "$URL/file" | wc -c
```

Expect `succeeded`, 100,000 rows and 2,377,880 bytes. Stop the server again. Another `npm run work-next` reports `idle`. The CSV stays in `first-export/first-export.sqlite`. Keep the folder private.

## Resume from a browser tab

Keep the original key and month with the signed-in user's export history. A page on the same origin as the API can import [the status reader](poll.mjs). Serve that module with your client code. The local demo only serves the API.

```js
import { resumeExport } from "./poll.mjs";

const controller = new AbortController();
window.addEventListener("pagehide", () => controller.abort(), { once: true });

const result = await resumeExport({
  key: "november", month: "2026-11", signal: controller.signal,
}).catch((error) => {
  if (error !== controller.signal.reason) throw error;
});
if (result?.status === "ready") {
  const link = document.createElement("a");
  link.href = result.href;
  link.textContent = `Download ${result.rows} rows`;
  document.body.append(link);
}
```

The reader only sends GET requests. It checks the returned month and receipt fields before offering the file. The file endpoint reads the CSV, byte count and SHA-256 together and verifies the stored bytes before serving the download. You can compare the received bytes with the status response as in [the restart demo](restart.mjs).

By default the reader stops after 30 checks or 60 seconds. A pending result lets the user check again later. On a 503, respect any returned `retryAfterMs` before resuming. For `missing`, check the account and key. For `failed`, handle the reported reason before retrying. Neither result starts new work. Aborting rejects with the signal's reason and leaves the export running.

## Mount the router

Replace the demo identity with your app's authentication middleware. Use a stable string for `req.user.id` that includes the tenant when needed. Never take it from the request body. Mount [the router](exports.mjs) after authentication with `app.use("/exports", requireUser, exportRouter(db))`.

Give the router a dedicated SQLite connection in autocommit mode. Otherwise a later rollback could erase a request after the caller received 202. An open transaction on that connection or a busy writer returns 503. Wait for the `Retry-After` interval and try again with the same key and month.

Choose a fresh key of 1 to 64 ASCII letters, digits, hyphens or underscores for each report and keep it for retries. The router derives a worker ID from the signed-in user and the key on every read and write. Missing authentication returns 401. An unknown export returns 404. A file that is still pending returns 409. A completed export with missing or mismatched bytes returns 500 on GET and HEAD. Keep its key and investigate the stored export before retrying. This small demo reads and hashes the whole file in memory on each download. The word `alice` in the CSV is a fixed sample label.

This adapter shares the table layout of first-worker 0.1.1. Point the web app and worker at the same dedicated `first-export.sqlite` on persistent local disk. Rerun the tests before upgrading. SQLite calls are synchronous and downloads buffer the whole CSV. For a real service, limit requests and storage, set a retention policy and arrange repeated worker pickup. Two workers can compute the same report. Only one saves it. See the [optional TypeScript comparison](../first-export/README.md#try-the-same-export-as-a-typescript-job) to check the same calculation offline with the SDK.
