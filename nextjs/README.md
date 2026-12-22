# Private CSV export in a Next.js App Router project

This project shows how to recover a lost response without creating a second job. A 200-row report runs through the signed Primitive Systems SDK against a local HTTP fixture. Everything binds to 127.0.0.1. No signup, project key or cloud spend is required.

Using Postgres and the Next.js SaaS Starter? [Keep the starter’s auth and database layer](https://github.com/primitivesystemsdev/examples/tree/main/saas-starter) and test two sessions across two server restarts. [Review the access checks](https://github.com/primitivesystemsdev/examples/blob/main/docs/private-downloads.md) before deploying.

## Create a local app

Use macOS or Linux, Node 24.20+ on the 24.x line and npm 11. Start in an empty parent directory. If you already have the project, open its directory (`nextjs` in the full repository) and start at `test -f ./reader.test.mjs`. If npm selects a parent workspace, use a standalone checkout.

Review the [source](https://github.com/primitivesystemsdev/examples/tree/main/nextjs) and [project notes](AGENTS.md). Check the verifier digest and publisher fingerprint against the [installation guide](https://primitivesystems.dev/docs/install).

### Download the private CSV app and validate its worker

To download only the App Router example, point [Create Next App](https://nextjs.org/docs/app/api-reference/cli/create-next-app) at the `nextjs` subdirectory. The generator may suggest starting the app immediately. With `--skip-install` you still need to install the locked dependencies, verify the signed SDK and CLI, then run `npm run validate` inside `private-csv` before starting the local app.

```sh
npx --yes create-next-app@16.5.2 private-csv --example https://github.com/primitivesystemsdev/examples/tree/main/nextjs --use-npm --skip-install --disable-git --yes &&
cd private-csv &&
test -f ./reader.test.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
checkdir="$(mktemp -d)" &&
curl -qfsS --max-time 30 https://primitivesystems.dev/releases/0.2.0/verify.mjs -o "$checkdir/verify.mjs" &&
printf '%s  %s\n' 1b427bcc604eaf585d7ea76c355a216f274c3af99cfdc3ef65082bf3a211c3bc "$checkdir/verify.mjs" | shasum -a 256 -c - &&
node "$checkdir/verify.mjs" lock 0.2.0 ea10287c1475b421f1f7a15973ebc8d092d7bb0d830e6f157daa1162b2152839 package-lock.json &&
npm run validate &&
npm run build &&
npm test
```

## Reproduce it

Look for `"status":"verified"` from the signature check. Then `npm run validate` bundles [the report worker](jobs/report.ts) against its [manifest](jobs/report.json) offline. Expect `"name":"report"`, `"mode":"offline"` and `"status":"preview"`. No job has been deployed. If verification fails, stop and check the source, lockfile and publisher fingerprint. If validation fails, check the entry and its adjacent manifest before you retry.

The test drops the worker connection **after** its SQLite commit. It restarts Next.js and the worker with a replacement job that always fails. The original session recovers the saved run and verifies the original SHA-256. Another session cannot claim the request or download its file. Finally it corrupts the file without changing its length and checks that the download fails. The test prints elapsed time from process launch through the first verified file. It removes its temporary databases.

## Open the demo

After the checks pass, run `npm run dev`. It validates the worker again before starting either process. Open [the report](http://127.0.0.1:4470) and choose **Generate CSV**, then **Verify and download**. Keep both ports (4470 and 4471) on loopback. Stop with Ctrl+C. For a production build on the same machine, run `npm run worker` and `npm start` in separate terminals after `npm run build`.

To try a lost response, launch with `DEMO_DROP_FIRST=1 npm run dev`. Generate a report, stop the demo, start it again and reload the page in the same browser. Choose **Recover request**. A new browser session cannot see the saved receipt.

### Why is there no recovery button?

The local worker checks the request before saving anything. If it refuses the only attempt with HTTP 422, the page shows **Request rejected**. Check the fixed input in the route and worker before starting another report. An older request, a lost response or overlapping attempts can leave a report unconfirmed. Keep its original ID. A later rejection cannot rule out a previous acceptance. A saved receipt takes precedence over a late error.

## How it works

The [route](app/api/exports/route.ts) saves an owner and request ID before submitting. The key combines the local session, request ID and fixed input. After checking the key and input, the worker looks up the saved run before starting [the calculation](jobs/report.ts). Two requests arriving before either saves a result can both compute it. The unique key keeps one receipt and file.

The route selects the file ID returned by the job, even if an earlier attempt produced another `report.csv`. It checks the name, type, 4,107 bytes and expected SHA-256 for this sample. The SDK verifies the bytes, then the route rechecks ownership before sending them. Run `node --test reader.test.mjs` to test the handler without starting either server.

Restart both processes after updating. The old worker omits the result ID, so the updated route refuses its downloads. The updated worker uses the single file ID already stored in each demo row. No migration is needed. Local files have no expiry. The route checks a supplied expiry before and after download. Require expiry for hosted files and replace the fixed sample checks with an independent expectation for each input.

The two local processes simulate restarts and response loss. The fixture completes its work during the POST, so it cannot measure hosted queue time or model worker isolation. For a separate cloud demo, [try a managed retry](https://primitivesystems.dev/try).

## Before using this pattern in production

Replace the anonymous local cookie with your application's existing authentication and authorization. Use a durable shared database and persist a validated input snapshot, exact project, environment and job version with each request. Keep the server credential out of browser code. Recheck access on every status read and download. Add quotas and expiration, reconcile ambiguous results before reuse, and never keep retrying past the idempotency window. Only enable a hosted client after checking [workload limits](https://primitivesystems.dev/limits), [cost and project access](https://github.com/primitivesystemsdev/examples/blob/main/docs/nextjs.md) and [private download guidance](https://primitivesystems.dev/guides/private-downloads). Do not expose the demonstration server to the internet.
