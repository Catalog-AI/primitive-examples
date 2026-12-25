# Finish a Node.js report after closing the terminal

Save 20 synthetic response times, exit the caller and let a second process compute the 95th percentile. The answer is **260 ms**. This calculation is small enough to run inline. The example lets you see what survives a restart before moving a slower job to a worker.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and one persistent disk. The [download](https://github.com/primitivesystemsdev/examples/releases/tag/report-worker-10069f7c) includes the client, worker and TypeScript function. No npm install, server or account is needed.

**Already saved a request?** Skip the download and setup. [Check the original request](#reopen-the-request) in its original folder.

## Get the example

Review the [16 source files](https://github.com/primitivesystemsdev/examples/blob/10069f7c4478f71013dc72fae579f4f49a486a70/registry.json) under `report-worker` and the [build script](https://github.com/primitivesystemsdev/examples/blob/10069f7c4478f71013dc72fae579f4f49a486a70/examples/own-function/bundle_report.py). In Bash or Zsh, start in an empty private folder outside your app. These commands download the 85 KiB ZIP, check it and unpack it.

```sh
(
  set -eu
  umask 077
  mkdir report-demo
  cd report-demo
  curl -qfsSL --proto '=https' --proto-redir '=https' \
    'https://github.com/primitivesystemsdev/examples/releases/download/report-worker-10069f7c/report-worker.zip' -o report-worker.zip
  printf '%s  report-worker.zip\n' 1d237ebfccbb9eda40f8d8f84ebb81dd36dd3cb38010b1bc78e8eea8b6c4fa10 | shasum -a 256 -c -
  unzip -qn report-worker.zip
  pwd -P
)
```

Stop on any error. Look for `report-worker.zip: OK` and note the printed path. The shell stays in the starting folder. At the printed path you should see the ZIP and the `report-worker` directory beside it. Review `report-worker/README.md`, `report-worker/report.mts` and `report-worker/first-job/job.json` before running code.

## Save one request

From the starting folder, change to the directory containing `report-worker/` and save the sample once.

```sh
cd report-demo &&
node report-worker/report-demo.mjs request
```

Close the terminal. If you missed the reply, leave the files in place and continue with the check below.

## Reopen the request

Open a terminal at the printed path, next to `report-worker/`. Check the saved job against the original sample.

```sh
node report-worker/report-demo.mjs confirm
```

- If it’s pending, run the worker below.
- If the report finished, skip to the download.
- If the check fails, stop. Check the original path, queue and unchanged `sample.json`. [Recover the first request](INSTALL.md#if-a-step-fails) before trying anything else.

```sh
node report-worker/report-demo.mjs work
```

Once it finishes, read the result.

```sh
node report-worker/report-demo.mjs download
```

```json
{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}
```

Two requests exceeded 200 ms. The 19th sorted value gives the nearest-rank p95.

For an app, [accept a new request](INSTALL.md#connect-your-app) or [use input already approved on the server](INSTALL.md#serve-an-approved-report). Keep SQLite and its sidecar files private. A new download starts with an empty queue.
