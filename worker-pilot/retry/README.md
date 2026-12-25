# Will retrying a worker save the export twice?

Your worker saves a November report, then crashes before it can tell the queue that it finished. The queue sends the request again. The file looks right. How do you tell if you saved two copies?

[Run both retries in your browser](https://primitivesystemsdev.github.io/examples/retry/). You can also build a copy that works offline.

## Check a retry with Python

Open [the Python section](https://primitivesystemsdev.github.io/examples/retry/#python) to download a standalone script. This is a different exercise from the 100,000-row Node worker. It compares two retries of a smaller 200-row CSV using temporary SQLite files.

The build embeds the [reviewed Python client](../../python/free_export.py) and its SHA-256. If you change the client, use a published commit for the review link in `index.template.html` and set the approved SHA-256 in `build.mjs`. Rebuild the page and check the downloaded file before publishing.

## Replay the write offline

From the repository root in Bash or Zsh with Node 24.24+ on 24.x or 26.15.1+ on 26.x, build one HTML file.

```sh
preview=$(mktemp -d "$HOME/retry-guide.XXXXXXXX") &&
node worker-pilot/retry/build.mjs > "$preview/index.html" &&
printf '%s\n' "$preview/index.html"
```

Open the file and choose **Run both retries**. These are two independent runs.

- The first worker uses `alice/2026-11/report-1` on both attempts. The retry finds the original key. One record remains.
- The second uses `attempt-1`, then `attempt-2`. The second key is unused, so it saves the same CSV again.

Try **Rewind to the crash**. Each run is back to one record. The [model](retry.mjs) keeps the records in memory. **Download one CSV** builds 100,000 synthetic rows on your device. The page needs no account and makes no API calls. Following a link opens the linked site.

## Check it against SQLite

```sh
node --test worker-pilot/retry/retry.test.mjs
```

The [test](retry.test.mjs) starts [real worker threads](../../examples/worker-crash.mjs) with a disposable SQLite file for each case. Each first attempt exits with 42 just after it commits. Each retry exits with 0. The test compares exit codes, saved record counts, row counts and the entire CSV digest against the browser model. It makes no hosted requests.

The database stores the key and CSV in one write and refuses a duplicate key. Keep the same key for the same approved input and owner. For a new export, use a new key even when the same person requests the same month. If the work also calls an external service, check what that service does with repeated requests.

[Run the CLI without a checkout](../../docs/first-worker.md#try-a-worker-without-cloning-this-repository) or [check a separate 200-row hosted example](../../docs/hosted-export.md). The hosted example uses shared capacity and needs approval.
