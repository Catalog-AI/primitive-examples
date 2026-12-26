# Finish an Express CSV export while the API is stopped

An Express 5 route saves a month in SQLite before returning HTTP 202. Stop Express and let the [generated worker](../first-worker-package/README.md) find the request. Restart the API and download the result with the original request key.

Building a client? [Import the OpenAPI 3.1 contract](CONTRACT.md) to try the three routes. If the API stops before you get a reply, check the saved key before sending another request. In React, [poll a saved export with TanStack Query v5](REACT-QUERY.md).

**Already requested November?** Keep the original folder and database. After a restart, check the saved export with [Bruno](bruno/README.md), [Postman](postman/README.md) or [curl](#read-the-saved-export).

## Watch the worker finish after Express exits

Use npm 11 with Node 24.24+ on 24.x or 26.15.1+ on 26.x. From the repository root run

```sh
cd examples/express-export &&
npm ci --ignore-scripts &&
node restart.mjs
```

The [demo](restart.mjs) starts Express on a local port and saves the November request. Look at the process IDs. The first server exits before the worker starts. The next server uses GET to find the same export. The demo verifies all 2,377,880 bytes, checks that another pickup returns `idle` and deletes its temporary directory. It leaves any existing `first-export` folder alone.

## Lose the 202 response

Run `npm test` in the same folder. Only installation needs internet access. The tests drop the first response after the save, close the HTTP listener and SQLite connection, and reopen the app to recover the request. They run the worker in a separate process and compare the downloaded bytes. Two users can both request `report` without sharing a receipt.

## Keep the worker

For a new queue, start in `examples/express-export` on a private machine. If you skipped the demo, run `npm ci --ignore-scripts` first. The local server treats every caller as one demo user. Use synthetic data only.

```sh
npm run starter &&
node server.mjs
```

The starter refuses to overwrite an existing `first-export`. Keep any old directory with its database. Installing the package leaves generated workers unchanged. For the new `summary` command, use a fresh checkout. Choose either the form or curl below.

The [November command](finish-november.mjs) uses the same synthetic owner and key as the demo server. It checks the saved month and picks up only that ID. `npm run work-next` can pick up someone else’s request. Use it only when the oldest pending export is ready to run.

### From the export page

1. Open the local page printed by the server. Click **Start 2026-11 export** once. When you see **Request saved**, close the tab and stop Express with Ctrl+C.
2. Run `npm run finish-november` in the same directory, then `node server.mjs`.
3. Open the new page URL. Choose **Check status**, then **Download CSV (100,000 rows)**. The first button stays disabled once the page finds the receipt.

The [page](report.html) uses a [form adapter](export-button.mjs) that sends a PUT only when you submit. If that reply is lost, it uses GET to check the same key. A 404 enables the button again. Check the account, key and database before deciding whether to start new work. Closing the tab stops the checks and leaves the saved request alone.

To reuse the form, take the stable key and month from the signed-in user's export history. Keep the form and API on the same origin. The demo serves only the HTML and two modules alongside the routes. Keep the SQLite database outside any public directory.

### With curl

In a second Bash or Zsh terminal, paste the `export URL=...` line printed by the server. Then run

```sh
curl -i -X PUT -H 'Content-Type: application/json' -d '{"month":"2026-11"}' "$URL"
```

Expect HTTP 202 and `Location: /exports/november`. If the reply is lost, check the original key on the same account and database before sending another PUT.

```sh
curl -i "$URL"
```

Continue only after a 200 for month `2026-11`. If it already succeeded, skip pickup. Stop on a different month or 409. A 404 or a lost GET leaves the original save unconfirmed. [Check the account and queue](CONTRACT.md#recover-after-a-lost-reply) before deciding whether to submit again. On 503 wait for `Retry-After` and retry GET.

For a pending export, stop Express with Ctrl+C. In the first terminal, check the queue, finish one request and restart the API.

```sh
npm run summary &&
npm run finish-november &&
npm run summary &&
node server.mjs
```

With one fresh request, the read-only counts change from `{"pending":1,"completed":0}` to `{"pending":0,"completed":1}`. These totals cover the whole queue. Only the account-scoped GET checks your request.

### Read the saved export

Start `node server.mjs` in the original folder if the API is stopped. Paste the current `export URL=...` line in the second terminal because the port can change. Read the saved request without another PUT. If you use Bruno, [check the same key from the collection](bruno/README.md).

```sh
curl -fsS "$URL"
```

Only download a completed November export. Check that the response says `succeeded` and `2026-11`. For anything else, use the [recovery table](CONTRACT.md#recover-after-a-lost-reply).

```sh
curl -fsS "$URL/file" | wc -c
```

Expect `succeeded`, 100,000 rows and 2,377,880 bytes. Stop the server again. Repeating `npm run finish-november` reads the same saved result. The CSV stays in `first-export/first-export.sqlite`. Keep the folder private.

## Resume from a browser tab

Keep the original key and month with the signed-in user's export history. A page on the same origin as the API can import [the status reader](poll.mjs). Serve that module with your client code. The demo serves this reader at `/poll.mjs`.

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

What if someone leaves the team while a report runs? By default the router checks ownership. Pass a second argument to check the user's current export permission as well. This example reads one row per authorized user from the app’s own database.

```js
const access = appDb.prepare("SELECT 1 FROM report_access WHERE user_id = ?");
app.use("/exports", requireUser, exportRouter(db, id => access.get(id) !== undefined));
```

The check can be async. Only `true` allows the save, status lookup or download, including HEAD. A denial returns 403 regardless of whether the key exists. A failed lookup returns 503. Revoking access does not cancel a saved job. After access is restored, check the same key with GET. [The test](export.test.mjs) recovers 100,000 rows without saving another report.

Give the router a dedicated SQLite connection in autocommit mode. Otherwise a later rollback could erase a request after the caller received 202. An open transaction on that connection or a busy writer returns 503. Wait for the `Retry-After` interval and try again with the same key and month.

Choose a fresh key of 1 to 64 ASCII letters, digits, hyphens or underscores for each report and keep it for retries. The router derives a worker ID from the signed-in user and the key on every read and write. Missing authentication returns 401. An unknown export returns 404. A file that is still pending returns 409. A completed export with missing or mismatched bytes returns 500 on GET and HEAD. Keep its key and investigate the stored export before retrying. This small demo reads and hashes the whole file in memory on each download. The word `alice` in the CSV is a fixed sample label.

This adapter shares the table layout of first-worker 0.19.2. Point the web app and worker at the same dedicated `first-export.sqlite` on persistent local disk. Rerun the tests before upgrading. SQLite calls are synchronous and downloads buffer the whole CSV. For a real service, limit requests and storage, set a retention policy and arrange repeated worker pickup. Two workers can compute the same report. Only one saves it. See the [optional TypeScript comparison](../first-export/README.md#try-the-same-export-as-a-typescript-job) to check the same calculation offline with the SDK.
