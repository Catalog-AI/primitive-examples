# Start a background link review from an Astro Action

An editor wants to find two related articles that have no link between them. A form starts the check. The editor can browse the site and return to the result, even if the job service accepted the request and lost its reply. No browser JavaScript is required.

## Try it locally

Use Node 24.20+ on the 24.x line and npm 11 in this directory. The install fetches packages. The build, test and app need no account, key, payment or hosted job.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

1. Open the printed loopback URL. Select **Start link review**. The local HTTP service starts a job and deliberately drops its first reply.
2. Select **Browse articles**, then **Return to link review**. GET requests never submit work. You should still see **Recover this request**.
3. Select **Recover this request**. The action repeats the original key and input. After three seconds, select **Check status** if needed. Expect **Night portraits ↔ A steady portrait**. The pair shares three topics. The first two articles also share three, but already link to each other.

The [test](check.mjs) submits the compiled form over loopback using the real SDK. It checks two identical submissions, one run, a separate session, rejected results and a capacity limit. The [fixture](fixture.mjs) delays the actual calculation for navigation. Both run in the same Node process. Stopping it discards the simulated service. An HTTP 429 stops submissions for that session.

## Add the form to an existing Astro site

1. Use on-demand rendering, an adapter and [Astro sessions](https://docs.astro.build/en/guides/sessions/). See [the Node configuration](astro.config.mjs). Plain HTTP and its cookie setting are for loopback only. Keep origin checks enabled and use secure cookies on HTTPS.
2. Replace the six [article summaries](src/lib/notes.mjs) with a stable, sorted snapshot of your collection. Map each tag and link to an integer. Keep titles, URLs, drafts and credentials on your server. Review the numeric graph for sensitive relationships before sending anything. The [job](jobs/link-review.ts) accepts 2–1,000 pages and up to 12 tags and 12 outgoing links per page. Keep inputs under 256 KiB. It checks every pair and breaks ties by page order. Small sites can call the same function locally.
3. Copy the [form and 303 redirect](src/pages/index.astro) and the [form action](src/actions/index.ts). The [server logic](src/lib/report.mjs) saves the request key on the initial page view. Only a POST submits. A GET with a saved receipt reads one run. It checks the job, version, edition and returned pair before displaying local titles. It does not independently prove a global maximum.
4. For a shared site, authenticate the editor and check current collection access before every action and read. Persist the snapshot, target, owner, unique key and run ID together in shared storage. Use a conditional update to prevent concurrent tabs from overwriting a receipt. The local session is for one editor and one edition at a time.

## Optional hosted service

Keep [serve.mjs](serve.mjs) local. In your own authenticated server, [validate the job](https://github.com/primitivesystemsdev/examples/blob/main/docs/validate-typescript.md) with its [manifest](jobs/link-review.json). Deploy only after approval. Have an operator confirm the development project, active version, available credit and permission to spend.

After those checks, pass the result of `await hosted({ apiKey, workspaceId, projectId, version })` from [service.mjs](service.mjs) as `locals.jobs` in your server middleware. Supply trusted server configuration and a development key with only read and run scopes. The helper checks identity, scopes and active settings. Coordinate deployments with submissions. A version switch can still cost credit. No form field selects the service, key, job or run.

The hosted configuration test uses synthetic responses. The [Astro Actions guide](https://docs.astro.build/en/guides/actions/) covers adding this POST and redirect pattern to other forms.
