# Run your function after the caller exits

Use a trusted local project and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Check the relative entry path, export name and entry file digest in `job.json`. Keep the function and its dependencies unchanged until the work finishes. The digest covers the entry file only. Use an ESM `.mjs`, `.mts` or `.ts` file Node can load without a build. In a CommonJS package, use `.mts` for ESM TypeScript. The worker calls the export with one JSON value and awaits the return value.

The app and the worker must share one private disk that survives restarts. A temporary disk can lose the entire queue. If you need a hosted worker, [try a separate hosted export](https://github.com/primitivesystemsdev/examples/blob/main/docs/hosted-export.md#try-the-export-without-cloning-the-repo). It uses the network and shared capacity. Get approval first. Only a fixed synthetic example runs there.

## Check the module before saving a request

Run from the app package that owns the entry. `--init` reads the entry without importing it. Plain Node ignores `tsconfig.json` paths and bundler aliases. For example, if the source file is `rows.ts`, import `./lib/rows.ts` with the extension. A Vite build can accept `./lib/rows` or `@/lib/rows` even when Node cannot load them.

Review the module and its dependencies first. Run the check below in the worker environment before saving your first request. It runs top-level code with your permissions, without calling the function or opening the queue.

```sh
node first-job/worker.mjs check-module
```

Expect `{"status":"loaded"}` and exit code 0. This checks the pinned entry and selected export. Imports inside the function can still fail when it runs. If a fix changes the entry, initialize a new named worker before saving.

For an older worker without `check-module`, use this import check with your trusted path and export from `job.json`.

```sh
node --input-type=module -e '
  const job = await import("./src/report.ts").catch(() => null)
  if (typeof job?.buildReport !== "function") {
    console.error("Check the module, imports and export name.")
    process.exitCode = 1
  }
'
```

## Preview a result before saving a request

If your generated worker supports `preview`, you can try one small synthetic input from the app root. **This executes your function.** Review the entry, its imports and their top-level code first. This is normal Node execution with your shell environment, file permissions and network access. Use only trusted code you can safely repeat.

```sh
node first-job/worker.mjs preview < sample.json
```

The worker checks the input and entry file before importing your module. It prints the JSON result when the process finishes its work. Preview itself never opens the queue or saves a receipt. A later `work-next` runs the calculation again.

- The worker reports errors without printing the input or raw exception. The result, Node warnings (including file paths) and your own logs can still reveal data.
- Preview has no timeout. Return a value instead of calling `process.exit()`. Close timers and connections or press Ctrl-C to stop. `serve` runs each pickup with a deadline and an empty environment.
- For an input check without executing code from your project, the first-worker CLI’s `--check-input` option also flags integers outside JavaScript’s safe range.

## Use a second function or change this one

Before saving a new ID, `request` checks the entry file against `job.json` without importing it. If the file changed or went missing, an exact retry of a saved request can still recover its receipt. The check covers only the entry file. Keep its dependencies stable too.

Review pending IDs before switching. Finish them only with the code intended for them. For a second function or a revised entry, review the new code and repeat the installer command with an unused label. For example, adding `--name v2` after `--init --from ./src/report.ts#buildReport` creates `first-job-v2`. Use the matching `./first-job-v2/client.mjs` and `node first-job-v2/worker.mjs`.

Installing a new worker leaves existing workers unchanged. Each directory has its own queue. Keep the directory, ID and original input bytes together for retries. The same ID in another queue starts independent work.

## Use a file in an editor task

Replace `< sample.json`
with `--input-file sample.json` for `preview`, `request`, `confirm`,
`work-checked` and `result-checked`. This also works when a task starts
Node directly with no shell. Pass each argument separately.

```json
["first-job/worker.mjs", "confirm", "demo-1", "--input-file", "sample.json"]
```

Use the directory containing `first-job/` as the working directory. Put
`--input-file` and its path last, after any timeout. The worker ignores
stdin and reads up to 256 KiB of UTF-8 JSON from a regular file. Choose
a file you trust, keep it unchanged and avoid symbolic links. Relative
paths start at the caller’s working directory. Quote paths with spaces
in a shell.

The flag applies to the generated worker. The setup CLI still reads
staging and comparison inputs from stdin. Installing a new CLI leaves
earlier workers unchanged.

## Try one request

Use small, synthetic data. From the parent directory, save a request.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Only continue after a successful receipt for `demo-1`. If you lost the reply, [check the original input](#did-my-request-save) before proceeding. For different input, use a new ID in every command.

Now count the jobs in this queue. Workers generated by 0.9.0 or later include `summary`.

```sh
node first-job/worker.mjs summary
```

In a new queue where `demo-1` is the only request, expect `{"pending":1,"completed":0}`. Earlier requests in the same queue add to these counts. Inside `first-job/`, the command is `node worker.mjs summary`. It prints no IDs, saves nothing and doesn't run a worker.

Open a new terminal in the same parent directory. Check that no other worker is running this job. Review the entry module, its dependencies and its top-level code first. `check-module` and `preview` load the module. So do `work-next`, `work-checked` and `serve` when they pick up a pending request. In the commands below, your code runs with your normal Node permissions and environment and can print its own output. Use a pure calculation without logging, credentials, network requests or outside effects.

```sh
node first-job/worker.mjs work-checked demo-1 < sample.json &&
  node first-job/worker.mjs result-checked demo-1 < sample.json
```

`work-checked` compares the file and job definition with the saved request, then runs only that request and prints its receipt. `result-checked` makes the same comparison and prints the saved JSON. Both need a worker generated with 0.20.0 or later. On a worker generated by 0.3.0 through 0.19.x, first confirm the save, then use `node first-job/worker.mjs work-next --id demo-1`, then `node first-job/worker.mjs result demo-1`.

If you only have the ID, `node first-job/worker.mjs status demo-1` and `node first-job/worker.mjs result demo-1` still work. They can't tell you whether the saved input is the one you expect.

Plain `work-next` picks the oldest pending request. The completed receipt contains the UTF-8 byte count and SHA-256 of `JSON.stringify(result)`. The final line break printed by `result-checked` or `result` is separate. Keep the input and plain JSON result within 256 KiB each. Quote identifiers that exceed JavaScript’s safe integer range.

Run `node first-job/worker.mjs summary` again. If `demo-1` is still the only request, expect `{"pending":0,"completed":1}`.

Repeat the request with the same ID and identical input bytes, including whitespace. It should return the same receipt. A different payload needs its own ID. Check `summary` to see whether anything else is waiting.

When something looks wrong, pick the command that answers your question.

- **How many jobs are waiting or done?** Use `node first-job/worker.mjs summary`. It counts every job in this queue, beyond the first page of `pending`. A job being worked on counts as pending until its result is saved, so the counts don't show whether a worker is running. If the queue is missing or the command fails, the counts are unknown.
- **Which jobs are waiting?** Use `node first-job/worker.mjs pending` to list their IDs, 20 at a time.
- **Did one request save?** [Confirm the original ID and bytes](#did-my-request-save). Counts alone cannot identify a request.

If your function calls `process.exit(0)` instead of returning JSON, the pickup fails and leaves the job pending. Check its status. For an empty input, return a value such as `[]` if that represents the correct answer. Finish or reconcile outstanding work before changing the function.

## Queue work from Node

For a web app, [accept an approved job over HTTP](#let-a-web-request-start-work).

From the app root, you can use the generated client in place of the terminal request. The client reads and writes the same local queue. Each call starts one short Node process and leaves the calculation for a separate `work-next` command. Save this as `queue.mjs` beside `sample.json`.

```js
import { readFile } from "node:fs/promises";
import { requestJob } from "./first-job/client.mjs";

const bytes = await readFile(new URL("./sample.json", import.meta.url));
const reply = await requestJob(process.argv[2], bytes);
console.log(JSON.stringify(reply));
if (!reply.ok) process.exitCode = 1;
```

The receipt from `requestJob` confirms that the request was saved. An HTTP handler can reply then without waiting for the result. Store the ID and its owner in your app before queueing. On a later GET, authorize the caller and look up that ID. A receipt does not grant access. Save the later read as `read-result.mjs` beside `queue.mjs`.

```js
import { readJobStatus, readJobResult } from "./first-job/client.mjs";

// In a GET handler, use the ID your app stored for the authorized caller.
const status = await readJobStatus(process.argv[2]);
const reply = status.ok && status.receipt.status === "succeeded"
  ? await readJobResult(status.receipt)
  : status;
console.log(JSON.stringify(reply));
if (!reply.ok) process.exitCode = 1;
```

Run the block together in a POSIX shell. Change `request_id` for new input. If submission fails, stop here. Reading by ID alone could return a previous result.

```sh
request_id=demo-1
node queue.mjs "$request_id" &&
  node first-job/worker.mjs work-next --id "$request_id" &&
  node read-result.mjs "$request_id"
```

The pickup uses only the ID because `queue.mjs` has just matched the bytes. This also suits an existing client that builds its input in memory and has no `sample.json`. Keep those exact bytes in your app so you can [check them after a lost reply](#did-my-request-save).

- Use a private local Node project with persistent disk. In a server, authorize the caller and retain the original bytes before using the helper. A pending receipt lets a handler return HTTP 202.
- A successful request or status call returns `{ ok: true, receipt }`. A failed call returns `{ ok: false, outcome }`. The helper rejects invalid arguments with `not_started`. Use `unknown` as a reason to investigate. A deadline, missing record, changed entry or conflicting input can all lead to that outcome.
- To return HTTP 409 for a confirmed mismatch, import `requestJobChecked` from the same client and use it in place of `requestJob`. It can also return `{ ok: false, outcome: "conflict" }` if this ID already belongs to different input bytes or a different job definition. The saved job stays unchanged. If the outcome is `unknown`, check the original input before retrying. A lookup by ID alone cannot prove a conflict. Keep the generated client and worker together.
- `readJobResult` accepts only a succeeded receipt and checks the saved JSON against its byte count and SHA-256. Success returns `{ ok: true, value }`. Check the shape of `value` before using it. Only newly generated workers include this helper.
- After a lost reply, [use `readJobStatusChecked`](#did-my-request-save) with the same ID and exact bytes. The helper never retries for you.
- All five calls take an optional final argument such as `{ timeoutMs: 5000 }`. The limit applies to the short helper process. It defaults to 10 seconds and does not limit calculation time.

## Let a web request start work

`createJobHandler` in `first-job/route.mjs` builds a handler that takes a Fetch `Request` and returns a JSON `Response`. POST saves an approved job. GET only reads it. The handler never runs your function or starts a server, so mount it in one you already have. Workers generated by 0.22.0 or later include this file. Keep existing queues with the worker that created them.

Run the server and worker on one host with the same private disk, and keep that disk across restarts. Don't use this handler on a serverless platform. A disposable disk can lose a job after the caller has received a 202.

Save this as `job-route.mjs` in the app root, beside `first-job/`. It refuses every request until you connect `lookup` to your app's own access checks.

```js
import { createJobHandler } from "./first-job/route.mjs";

export const handleJob = createJobHandler({
  async lookup(request, action) {
    // Return { key, input } from the approved record, or null to refuse.
    return null;
  },
  selectResult(value) {
    // Replace total with the fields your function returns.
    const { total, ...extra } = value ?? {};
    if (!Number.isSafeInteger(total) || Object.keys(extra).length) {
      throw new Error("Unexpected result");
    }
    return { total };
  },
});
```

Check that it loads and refuses access. This saves nothing.

```sh
node --input-type=module -e '
  import { handleJob } from "./job-route.mjs"
  const response = await handleJob(new Request("http://localhost/"))
  console.log(response.status, JSON.stringify(await response.json()))
'
```

Expect `404 {"status":"not_found"}`. Then write `lookup` and route both POST and GET to `handleJob`.

- **Bind the key to the record.** When your app approves a revision, store its owner, one new opaque key and the exact validated input bytes together. The key must be unique across all owners. Use 1-64 letters, digits, `.`, `_` or `-`, starting with a letter or digit. A new revision needs a new key. Never create a key inside `lookup` or accept one from the caller as proof of access.
- **Check access on every call.** Authenticate the caller on the server and confirm they own the revision. For `"save"`, also check CSRF and that the revision is approved. Treat an ID in the URL as a claim to check.
- **Expect a second lookup.** Before returning a result, the handler calls `lookup` again with `"read"`, even during a POST. It refuses if access, the key or the bytes changed. Don't change data or read the request body in `lookup`.
- **Choose what the caller sees.** In `selectResult`, check the saved value and return only the fields meant for this caller as plain JSON (up to 256 KiB). Throw if the value is unexpected. Both callbacks can be asynchronous.

Set request deadlines and rate limits in the app. After reviewing your function, [run the worker separately](#keep-a-worker-running). This command picks up all pending jobs in this queue.

```sh
node first-job/worker.mjs serve
```

Send the POST without a body, because the input comes from the approved record. If the reply is 202, poll the same record with GET every few seconds. Set a deadline, stop on any other reply and keep the original key.

| Reply | Meaning |
| --- | --- |
| 200 `succeeded` | `result` holds the value from `selectResult`. |
| 202 `pending` | The job is saved and has no result yet. A worker may not be running. |
| 400 `body_not_allowed` | The POST had a body. |
| 404 `not_found` | `lookup` refused the request. |
| 405 `method_not_allowed` | Use POST or GET. |
| 409 `conflict` | This key was saved with different input or a different job definition. Stop and investigate. |
| 503 `unknown` | The handler could not confirm the job or return its result. The job may still be saved. |

After a lost reply or a 503 from POST, send GET. Don't POST again. If GET also returns 503, stop and [check the original key and bytes](#did-my-request-save) on the original disk. A missing record also returns 503, and so does a result that `selectResult` rejects.

For a working example, [try the forecast handler](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#return-202-for-your-own-function). The demo simulates a session and opens no port.

## Did my request save?

If the app stopped before it got a receipt, check the original request without saving it again. Use the same queue, ID, job definition and exact bytes, including whitespace. For a function or invoice worker generated by 0.11.0 or later, run this from the app directory.

```sh
node first-job/worker.mjs confirm demo-1 < sample.json
```

`confirm` only reads the queue. It never runs the function or retries anything. Read the JSON `status` before continuing. A comparison can succeed even when the input conflicts.

- `pending` means the request matches and has no saved result. It does not show whether an earlier pickup is still running. Check for that process yourself.
- `succeeded` means the request matches and the result is ready. Read it with `result-checked`, or `result` on a worker older than 0.20.0.
- `conflict` means the saved input or job definition differs. Stop. The command exits successfully because the comparison finished.
- A failed command gives no confirmation. Check the queue location, its original files and the receipt before deciding whether to retry. A missing queue can make a new submission look like the first one.

To pick up only the saved request for this file, run the following from the same app root with no other worker active. For a completed request, use the second line alone.

```sh
node first-job/worker.mjs work-checked demo-1 < sample.json &&
  node first-job/worker.mjs result-checked demo-1 < sample.json
```

The first line checks the stored input and job definition before running the function. A completed match returns its receipt without running again. The second line reads the matching JSON. A mismatch, missing ID or pending result stops the corresponding command with a nonzero exit. Neither command submits work. Keep the original queue and worker path. Different queues can have the same ID and input. These commands require a worker generated with 0.20.0 or later.

A time limit is optional. On macOS or Linux, a worker generated with 0.21.0 or later can limit one checked pickup.

```sh
node first-job/worker.mjs work-checked demo-1 --timeout-ms 1200000 < sample.json
```

This allows 20 minutes, including child startup. The maximum is one hour. Stop the loop and check that no other pickup is active before you start.

- The function runs in one direct child process with an empty environment and your local permissions. The child checks the raw input and job definition again before running it. The command then checks the child's receipt against the queue.
- Use it only on one trusted local disk, with a quiet, pure calculation that needs no environment variables and starts no other processes.
- At the limit, the command tries to stop its direct child. The result may already be saved. After a timeout, an error or a lost reply, run `confirm` with the same ID and file. Nothing is retried for you. If the status is `pending`, make sure the earlier pickup has stopped before running it again.

If a Node client saved the bytes directly, you may not have a `sample.json` to pass to these commands. Don't rebuild one by formatting the JSON again, because whitespace counts. Import `readJobStatusChecked` from `./first-job/client.mjs` and call `await readJobStatusChecked(id, bytes)` with the exact bytes your app kept. It opens SQLite for reading and never runs the function. Only an `ok` reply confirms the match. For `unknown`, stop and investigate. Keep older workers with their own queues.

After an `ok` reply, check `reply.receipt.status`. For `succeeded`, pass `reply.receipt` to `readJobResult`. For `pending`, make sure no other pickup is active, then run `work-next --id` with that ID.

## Keep a worker running

For a laptop or VPS with a persistent local disk, start **one** foreground worker from the app root. Use macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Review the function first.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

While it runs, send a new request from another terminal.

```sh
node first-job/worker.mjs request demo-2 < sample.json
```

After the worker prints `Completed 1.`, check `node first-job/worker.mjs result demo-2`. Leave the worker running for the next request. Don't also run `work-next` or `work-checked` against that queue.

- Each pickup runs `work-next` in one child process with an empty environment. It uses the same local permissions as the worker. Use a quiet function that doesn't spawn other processes.
- An idle worker checks again after 1, 2, 4, 8 and then 10 seconds. A completion resets the delay. On a VPS, supervise the app and the worker separately. Both need the same private directory. The command doesn't install a service.
- Ctrl-C or SIGTERM stops new pickups and lets the active call finish within its original limit. The limit includes startup and defaults to 30 seconds. This example allows two minutes. For a trusted 15-minute calculation, try `--timeout-ms 1200000` to allow 20 minutes including startup. The maximum is one hour. At the limit the loop kills its direct child and waits for it to close. Forcibly killing the loop can leave that child running.
- An error, timeout or unexpected output stops the loop with exit code 1. Check the saved status and pending IDs before restarting. The result might already be saved. If the oldest request keeps failing, restarting blindly will repeat it.

By default, the loop has no job or idle limit. To make it stop by itself, add either or both of these optional flags. They also work with `--timeout-ms` and named workers.

```sh
node first-job/worker.mjs serve --timeout-ms 120000 --max-jobs 1 --idle-timeout-ms 60000
```

- `--max-jobs` stops the loop after 1 to 1,000,000 successful pickups. Only pickups from this run count, and empty checks don't. The loop still takes the oldest pending request first. To run one particular request, use `work-checked`.
- `--idle-timeout-ms` stops the loop after 1 to 3,600,000 milliseconds without work. The time starts at the first empty check and resets after each completed job. The loop shortens the last wait to fit. This limit never interrupts a calculation or caps the total running time. `--timeout-ms` still limits each pickup.

Use each flag once, with digits only and no leading zero. An invalid value exits with status 2 before any pickup. If an older worker rejects these flags, keep its original command for outstanding jobs.

Both limits exit with status 0. The last line is `Job limit reached. Stopped after N completed.` or `Idle limit reached. Stopped after N completed.`, where `N` is the count for this run. Leave both flags out if the worker should keep running on a VPS.

An idle stop tells you nothing about a particular request, which may have arrived after the last check. [Confirm the original ID and bytes](#did-my-request-save) and don't submit it again. If it is `pending`, make sure the earlier worker has stopped before you start another pickup.

## If the process stops

Use `status` with the original ID first, or `confirm` if you have the exact input file. A crash before saving the result leaves the request pending. So does a pickup that is still running, so make sure it has stopped before starting another. A new worker can repeat that calculation. Competing workers can compute the same request and only the first result is saved. If the entry file changed, restore the reviewed version before retrying.

Valid JSON with the wrong fields can block later requests. If a calculation throws, check the ID in the error. Use `pending` to see the first 20 waiting IDs in order, with `more` true if others are waiting. To see the next page, run `node first-job/worker.mjs pending --after LAST_ID` with the last ID on the previous page. It works even if that request has since finished. The command prints IDs and leaves the input private. Use opaque IDs without personal data.

If `bad-1` keeps failing and you know `good-2` is ready, select that request explicitly.

```sh
node first-job/worker.mjs pending
node first-job/worker.mjs status bad-1
node first-job/worker.mjs work-next --id good-2
node first-job/worker.mjs result good-2
```

For a 20-minute limit on macOS or Linux, replace the pickup command with
`node first-job/worker.mjs work-next --id good-2 --timeout-ms 1200000`.
Use a quiet function that runs with an empty environment and starts no
other processes. The limit includes child startup. Ctrl-C lets the child
finish within its limit. On timeout or a lost reply, check
`node first-job/worker.mjs status good-2` before retrying. The result
may already be saved.

`bad-1` stays pending and plain `work-next` still tries it first. Its saved input cannot be changed, so save corrected input under a new ID and run that ID the same way. Repeating `--id` for a completed request returns its receipt without loading the module. An unknown ID is an error.

Keep `requests.sqlite` in a private, persistent local directory. Anyone with access can read all inputs and results. This is a single-user demonstration. It has no authentication or automatic scheduling. `work-next` and `work-checked` have no time limit unless you add `--timeout-ms`. For an app, [check the owner and save the request before replying](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md). Review database backups and retention before using real data.
