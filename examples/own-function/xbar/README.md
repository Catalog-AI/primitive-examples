# Check a saved job from the macOS menu bar

This [xbar plugin](first-worker.30s.sh) watches one local request after you
close the submitting terminal. It reads the queue every 30 seconds or when
you choose **Refresh now**. A separate worker must finish the job.

![Sample output for a pending request and a saved result](first-worker.png)

Read the script first. It uses macOS Bash, `od` and a recent `/usr/bin/sqlite3`
with `-safe`, `-readonly` and `-nofollow`. To try it, put the executable
`first-worker.30s.sh` in your [xbar](https://xbarapp.com/) plugins folder
and refresh the plugins. Use only a trusted local queue. The plugin never
submits or retries a job.

Use the original queue from the
[invoice setup](../../first-worker-package/README.md#run-your-first-typescript-job).
Only its standard local, rollback-mode database works here. Symbolic links,
WAL and hosted queues don't.

## Set the preferences

In the folder that contains `invoice-worker/`, print the absolute path.

```sh
test -f ./invoice-worker/first-job/requests.sqlite &&
printf '%s\\n' "$(pwd -P)/invoice-worker/first-job/requests.sqlite"
```

If nothing prints, stop and find the original folder. Set the database path to
the output and the request ID to `demo-1`. Both preferences are plain text, so
keep them non-sensitive.

## Read the status

- **Job setup** means you should check both preferences.
- **Job unavailable** or **Job unknown** can't tell you whether the job was
  saved. Check the original folder, disk and ID. Keep the database and don't
  submit again.
- **Job pending** means a worker may be active. If you know the worker
  and its child process have stopped, run `confirm`.
- **Result saved** means a result is present. Verify it with `result-checked`.

Use the same folder and unchanged `sample.json` for either command.

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 --input-file invoice-worker/sample.json
```

Stop on an error or `conflict`, which exits with code 0. If it's still
`pending`, return to the invoice setup and decide whether to approve another
attempt. After `succeeded`, check the result.

```sh
node invoice-worker/first-job/worker.mjs result-checked demo-1 --input-file invoice-worker/sample.json
```

This checks the ID and input bytes before printing the answer. Expect
`{"count":3,"total":250}`.
