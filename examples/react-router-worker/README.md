# A React Router app with a local background worker

Paste a palette and queue a contrast report. Close the tab, stop the app and
run the calculation in a separate process. Reopen the same link to see which
text colors need changing and preview a replacement on each surface.

Use a normal request for a handful of contrast checks. This example also searches
for the nearest text color for every failing pair. A 24-color palette can need
552 separate searches. Measure your own workload before moving it out of a request.

## Run it locally

Use Node 24.20.0 or newer in the 24.x line and a new directory. From an existing
checkout of this template, skip the first two commands.

```sh
npx --yes --ignore-scripts create-react-router@8.5.5 palette-report --template https://github.com/primitivesystemsdev/examples/tree/main/examples/react-router-worker --no-install --no-git-init --no-agent-skills
cd palette-report
npm install --ignore-scripts
npm run setup:worker
npm run dev
```

1. Open the local URL printed by React Router. Select **Queue report** with the
   sample colors. Bookmark the report URL after **Report queued** appears.
2. Stop the dev server with Ctrl+C. In the same folder, run `npm run work`.
   One pending request should finish with `"status":"succeeded"`.
3. Run `npm run dev` again and visit the bookmark in the same browser. With the
   sample, 8 of 30 pairs meet 4.5:1. Queue those same colors again and run
   `npm run work`. With no other requests waiting, the worker reports `idle`.

Run `npm run typecheck` and `npm test` after setup. The test builds the app,
submits through its React Router request handler and checks the result in a
temporary queue. It leaves your own reports alone.

## How it works

- The action saves normalized colors through the generated first-worker client.
  A browser cookie and the hash of the ordered colors determine the request ID.
  If the reply gets lost, resubmit the same colors in the same order from that
  browser. Changing case or spaces keeps the same ID.
- The loader only reads. It checks the receipt's byte count and SHA-256 before
  showing a result. A missing or unreadable report stays unavailable.
- `jobs/palette.ts` compares solid sRGB colors using [relative luminance](https://www.w3.org/WAI/WCAG22/Understanding/relative-luminance.html)
  and the [4.5:1 threshold](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
  before rounding. It minimizes squared RGB channel distance for each text edit.
  This metric can differ from perceived similarity. Check the result in context.

## Before adapting it

This is a trusted, local, single-machine example. The unsigned seven-day cookie
separates browser sessions for the demo. Use authenticated ownership checks and
request limits before serving others. Clearing the cookie loses access to old
links. Inputs and results persist in `first-job/requests.sqlite` on local disk.

Setup generates `first-job/` once and pins the entry file. Finish pending work
before changing the calculation. Keep the old folder and its source together
to preserve access, then set up the changed job in a fresh project. Use a pure
calculation because interrupted or concurrent workers can compute it again.
Arrange a worker process and persistent storage for unattended use.
