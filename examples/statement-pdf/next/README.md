# Add a private PDF generation API to Next.js

Keep a fast render in the request. If a customer needs to close the page and
return later, queue an **already approved** statement. A separate Node process
renders all its pages. The same URL checks progress and downloads the PDF.

This App Router example uses one persistent host, Node 24.24.0 on 24.x and
Next.js 16.5.2 with Turbopack and Cache Components off. Both processes need
the same private disk. A disposable serverless filesystem cannot keep this queue.

## Try one statement

In a fresh examples checkout with npm 11 and Bash or Zsh, review the
[test](test.mjs) and [renderer](../jobs/statements.ts). From the repository root,
download the locked runtime dependencies and run the local check.

```sh
(cd examples/statement-pdf &&
  npm ci --workspaces=false --ignore-scripts --omit=dev --no-audit --no-fund &&
  node --test next/test.mjs)
```

Expect one pass. The test uses synthetic sessions, real SQLite and a temporary
worker, compares all 50 pages byte for byte and revokes access to one site.
It calls the handler directly. It does not start Next.js or test your login.

## Set up the worker

On the same host as Next.js, choose a new absolute directory outside the app,
the web root and any release directory. From the same checkout, use the
first-worker 0.8.1 generator. Stop on any error. Keep existing queues intact.

```sh
export STATEMENT_PDF_DIR="$HOME/private-statements"
(
  umask 077
  source_dir="$PWD/examples/statement-pdf"
  cli="$PWD/examples/first-worker.mjs"
  mkdir "$STATEMENT_PDF_DIR" &&
    mkdir "$STATEMENT_PDF_DIR/jobs" &&
    cp "$source_dir"/{package.json,package-lock.json,local.mts,sqlite-loader.mjs} "$STATEMENT_PDF_DIR/" &&
    cp "$source_dir/jobs/statements.ts" "$STATEMENT_PDF_DIR/jobs/" &&
    cd "$STATEMENT_PDF_DIR" &&
    npm ci --workspaces=false --ignore-scripts --omit=dev --no-audit --no-fund &&
    node "$cli" --init --from './local.mts#renderStatement' --name statements
)
```

## Mount the route

Set `STATEMENT_PDF_DIR` and `STATEMENT_ORIGIN` in the Next.js server environment.
Use the exact public origin, such as `https://app.example`, without a trailing
slash. Copy [statement.mjs](statement.mjs) beside this route. It loads the
worker files from disk so the queue client can find its sibling process.

```js
// app/api/statements/[account]/[revision]/pdf/route.js
import { statementRoute } from "./statement.mjs";
import { database, readSession, canSubmit } from "./access.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handle = statementRoute({ database, readSession, canSubmit });
export const GET = handle;
export const POST = handle;
```

Supply all three functions in your own server-only `access.js` before deploying.

- `database()` returns your open `node:sqlite` database. Use the [loader schema](../sqlite-loader.test.mjs).
  Freeze each approved revision and keep its page order. Grant access per site.
- `readSession(request)` checks the signed-in cookie against current server state
  and returns `{ sessionId, viewerId, accountId }` as nonempty strings, or `null`.
  Read it afresh on every call, including the final download check. Never trust
  a viewer ID in a URL, body or header.
- `canSubmit(request, { sessionId, viewerId, account, revision })` must validate
  the app's CSRF token, permission to request the PDF and the current approved
  revision. Only literal `true` allows the save. The route also checks Origin.
  A later revision change cannot retract a request already in flight.

POST from an explicit action. A 202 means pending. A 200 on POST means ready.
After a lost reply, GET the same URL. A 200 on GET downloads the attachment.
A 503 leaves the result unknown. Identical snapshots for one account can share
a PDF, so a download cannot prove a specific approval. Keep approval records
in your app. Preserve `private, no-store` through any proxy.

Run the worker separately under the same OS user. After reviewing the queue,
finish one waiting job with the following command.

```sh
(cd "$STATEMENT_PDF_DIR" && node first-job-statements/worker.mjs work-next)
```

Keep the renderer and dependencies fixed while requests wait. The base64
result must fit in 256 KiB of JSON. Before release, build your app, submit a
test revision, restart Next.js and check that another account and a viewer
missing one site get no PDF.
