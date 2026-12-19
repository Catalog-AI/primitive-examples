# Check a private CSV after a lost response

This is a local Next.js demo maintained by Primitive Systems. It uses a real SDK with a loopback worker, SQLite and synthetic data. It never needs a hosted account or API key.

- Use Node 24.20+ on the Node 24 line and npm 11. Follow the [lockfile and signature checks](README.md#create-a-local-app) before running the tools.
- Run `npm run validate` to bundle `jobs/report.ts`. Keep the manifest beside the entry. If you are in the full examples repository, the files under `nextjs/jobs` must match those under the root `jobs`.
- Run `npm run build` and `npm test`. The check expects one write, two process restarts and a 4,107-byte file. A second session gets 404 and corrupted bytes get 502.
- Keep the owner check in `app/api/exports/route.ts` and the same request ID across retries. A successful submit alone does not establish delivery.
- Use `npm run dev` for the interactive demo on 127.0.0.1. Keep local receipts out of source control. The demo cookie and SQLite files are for this machine only.

When adapting this to a real application, start with its authentication, durable data store and existing worker. Check which step is slow. A worker that needs a live database connection must be able to reach it. Only the local fixture runs in this demo. No hosted latency, cost or reliability has been measured here.
