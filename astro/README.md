# Start a background link review from an Astro Action

An editor wants to find two related articles that have no link between them. A form starts the check. The editor can browse the site and return to the result, even if the job service accepted the request and lost its reply. No browser JavaScript is required.

## Try it locally

Use Node 24.20+ on the 24.x line and npm 11. This local review needs no account, key or credit.

<!-- ASTRO:REMOVE:START -->
To create a new app, start outside any npm workspace with `astro-link-report` unused. [Create Astro](https://github.com/withastro/astro/tree/main/packages/create-astro) downloads this [community template](https://github.com/primitivesystemsdev/examples/tree/main/astro) from GitHub.

```sh
npm create astro@5.3.3 astro-link-report -- --template primitivesystemsdev/examples/astro --no-install --no-git --skip-houston &&
  cd astro-link-report
```

Already in a checkout of the examples repository? Skip creation and run `cd astro` from the repository root.

<!-- ASTRO:REMOVE:END -->
Create Astro removes the `private` flag when it names your app. If you generated the app, add `"private": true` back to `package.json` to prevent accidental npm publication.

From the app directory, install the locked dependencies and start the review. The install downloads packages and replaces local `node_modules`.

```sh
npm ci --ignore-scripts --include=dev --include=optional &&
  npm run dev
```

`npm run dev` builds once and starts [the local server](serve.mjs), which supplies the job service to the Action. Restart it after edits. To check the app without starting the interactive demo, run `npm run build && npm test`.

1. Open the printed loopback URL. Select **Start link review**. The local HTTP service starts a job and deliberately drops its first reply.
2. Select **Browse articles**, then **Return to link review**. GET requests never submit work. You should still see **Recover this request**.
3. Select **Recover this request**. The action repeats the original key and input. After three seconds, select **Check status** if needed. Expect **Night portraits ↔ A steady portrait**. The pair shares three topics. The first two articles also share three, but already link to each other.

The [test](check.mjs) submits the compiled form over loopback using the real SDK. It checks two identical submissions, one run, a separate session, rejected results and a capacity limit. The [fixture](fixture.mjs) delays the actual calculation for navigation. Both run in the same Node process. Stopping it discards the simulated service. An HTTP 429 stops submissions for that session.

## Add the form to an existing Astro site

1. Use on-demand rendering, an adapter and [Astro sessions](https://docs.astro.build/en/guides/sessions/). See [the Node configuration](astro.config.mjs). Plain HTTP and its cookie setting are for loopback only. Keep origin checks enabled and use secure cookies on HTTPS.
2. Replace the six [article summaries](src/lib/notes.mjs) with a stable, sorted snapshot of your collection. Map each tag and link to an integer. Keep titles, URLs, drafts and credentials on your server. Review the numeric graph for sensitive relationships before sending anything. The [job](jobs/link-review.ts) accepts 2–1,000 pages and up to 12 tags and 12 outgoing links per page. Keep inputs under 256 KiB. It checks every pair and breaks ties by page order. Small sites can call the same function locally.
3. Copy the [form and 303 redirect](src/pages/index.astro) and the [form action](src/actions/index.ts). The [server logic](src/lib/report.mjs) saves the request key on the initial page view. Only a POST submits. A GET with a saved receipt reads one run. It checks the job, version, edition and returned pair before displaying local titles. It does not independently prove a global maximum.
4. For a shared site, authenticate the editor and check current collection access before every action and read. Persist the snapshot, target, owner, unique key and run ID together in shared storage. Use a conditional update to prevent concurrent tabs from overwriting a receipt. The local session is for one editor and one edition at a time.

### Preview the upload offline

This optional step needs macOS or Linux on x64 or arm64. The install above includes the pinned builder and platform binary. Follow the [signed 0.2.0 installation guide](https://primitivesystems.dev/docs/install) in a separate `tool/` project next to the app directory. Keep the archive SDK with the CLI there and the npm SDK in the app. Skip `init`. From the app directory with no account configuration, check the existing worker.

```sh
../tool/node_modules/.bin/primitivectl validate jobs/link-review.ts --json
```

Expect an offline preview of just `jobs/link-review.ts` and `jobs/link-review.json`, with a 120-second timeout and two attempts. For this unchanged example the 867-byte bundle has SHA-256 `61ffa30281cf51544596bf19b72f8ddf044cfab48c852aed57fe9d28f40fd560`. The separate `bodyHash` also covers the input schema and settings. Stop here. Validation saves a local plan. Ignore the suggested deployment command. A preview does not run the worker or authorize an upload.

## Optional hosted service

Keep [serve.mjs](serve.mjs) local. Review this [job](jobs/link-review.ts) and [manifest](jobs/link-review.json) against the [runtime limits](https://primitivesystems.dev/limits). The job has no outbound network access. Get approval and a fresh preview for the intended project before any deployment. Have an operator confirm the development project, active version, available credit and permission to spend.

After authorizing the editor on each request, pass a fresh result of `await hosted({ apiKey, workspaceId, projectId, version })` from [service.mjs](service.mjs) as `locals.jobs` in your server middleware. Supply trusted server configuration and a development key with only read and run scopes. The helper checks project identity, scopes, active version, timeout, attempt count, bundle digest and input schema. If you change the job, review the manifest and update `reviewedDigest` in the helper from the fresh preview’s top-level `digest`. Keep that value independent of the server response.

Do not cache the helper result. SDK 0.2.0 submits by name. A version switch between the check and submission can still cost credit, so coordinate deployments with submissions. No form field selects the service, key, job or run.

The hosted configuration test rebuilds this single-file job locally and uses synthetic service responses. The [Astro Actions guide](https://docs.astro.build/en/guides/actions/) covers adding this POST and redirect pattern to other forms.
