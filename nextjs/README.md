# Private CSV export in a Next.js App Router project

This project shows how to recover a lost response without creating a second job. A 200-row report runs through the signed Primitive Systems SDK against a local HTTP fixture. Everything binds to 127.0.0.1. No signup, project key or cloud spend is required.

Using Postgres and the Next.js SaaS Starter? [Keep the starter’s auth and database layer](../saas-starter/README.md) and test two sessions across two server restarts. [Review the access checks](../docs/private-downloads.md) before deploying.

## Reproduce it

1. Clone this repository. In its root, use Node 24.20 or later on the Node 24 line and npm 11. Verify and install the pinned tools using the [signed installer](https://primitivesystems.dev/docs/install). Check the publisher fingerprint and run the dry run before installation.
2. Enter this directory and run the following commands.

```sh
npm ci --ignore-scripts
npm run build
npm test
```

The test drops the worker connection **after** its SQLite commit. It then restarts the Next.js server and worker, recovers the request, checks another session cannot claim or download it, and verifies the original SHA-256. Finally it corrupts the file without changing its length and checks that the download fails. The test prints elapsed time from process launch through the first verified file. It removes its temporary databases.

For the interactive demo, run `npm run worker` and `npm start` in separate terminals in this directory. Open [the report](http://127.0.0.1:4470). To exercise recovery, start the worker with `DEMO_DROP_FIRST=1 npm run worker`. Choose **Generate CSV**, restart both processes, reload in the same browser and choose **Recover request**. Opening the link in a private window should return 404. Stop both processes before removing the disposable `.receipts` folder.

## How it works

The [route](app/api/exports/route.ts) saves an owner and request ID before submitting. The input is fixed. The job key combines the owner, logical request and exact input. The worker fixture deduplicates that key and runs [the real report code](../jobs/report.ts) with an in-memory file sink. Only the authenticated owner can map a request to a run and retrieve its promoted CSV. The SDK checks length and digest before any bytes reach the browser.

The two local processes simulate restarts and response loss. The fixture completes its work during the POST, so it cannot measure hosted queue time or model worker isolation. For a separate cloud demo, [try a managed retry](https://primitivesystems.dev/try).

## Before using this pattern in production

Replace the anonymous local cookie with your application's existing authentication and authorization. Use a durable shared database and persist a validated input snapshot, exact project, environment and job version with each request. Keep the server credential out of browser code. Recheck access on every status read and download. Add quotas and expiration, reconcile ambiguous results before reuse, and never keep retrying past the idempotency window. Only enable a hosted client after checking [workload limits](https://primitivesystems.dev/limits), [cost and project access](../docs/nextjs.md) and [private download guidance](https://primitivesystems.dev/guides/private-downloads). Do not expose the demonstration server to the internet.
