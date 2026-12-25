# Can my Hono forecast run on a serverless host?

If the app and worker share one private, persistent disk, you can keep the [local queue](README.md). On a host that discards files between requests, that queue could disappear. This forecast needs only three numbers. You can compare it with a separate job before deciding where to run it.

## Reuse the finished request

Work on the machine where you finished the [Hono example](README.md#try-it-on-one-private-disk). Stop the worker. Use Bash or Zsh in `examples/hono-forecast`. The key and input come from [visit.mts](visit.mts).

```sh
node visit.mts read &&
node forecast-worker/first-job/worker.mjs result-checked bf7385b4635e49938898853697a583d2 < forecast-worker/sample.json
```

Expect `200 succeeded, 6.23% stockout risk`, then `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. Stop if either differs.

## Compare the calculation locally

The next command copies the source into a new folder. npm may download the package. Keep `forecast-worker/` private. This example [ignores it in Git](.gitignore). If `review/` already exists, keep it and choose a fresh name throughout.

```sh
(umask 077 && cd forecast-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --stage-job bf7385b4635e49938898853697a583d2 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

**Stop and read all three files.** The next command runs them with your permissions. Continue only if you trust the code.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --compare-job forecast-worker/review < forecast-worker/sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. This verifies one input on your machine. Nothing has been uploaded or submitted.

## Decide where to run it

Keep a quick calculation in the request. If the work needs database access, secrets or outbound calls, keep those operations in the app or a worker you control. For a longer, self-contained calculation, [check the bundle and budget](../bring-a-job/README.md#check-the-npm-forecast) from this directory. Use Node 24.24+ on 24.x and the verified CLI 0.2.0. Both previews run locally.

A hosted trial is a new job. The local queue key cannot retrieve it. Approve the upload first and any spend separately. [Save the approved trial](../bring-a-job/FORECAST.md#save-the-trial) in a shared database before submitting it. Keep the owner, target, exact input and idempotency key with the approval. Record the hosted run ID for later checks. If submission is uncertain, reconcile the original request before doing anything else.

The [local Hono route](routes.mts) reads SQLite. Use a separate [read-only Hono route](HOSTED.md) to compare that saved run with the local answer. You can try the route with a simulated service before deploying anything.
