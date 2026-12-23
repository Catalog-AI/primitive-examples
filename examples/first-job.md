# Run your function after the caller exits

Use a trusted local project and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Check the relative entry path, export name and entry file digest in `job.json`. Keep the function and its dependencies unchanged until the work finishes. The digest covers the entry file only. Use an ESM `.mjs`, `.mts` or `.ts` file Node can load without a build. In a CommonJS package, use `.mts` for ESM TypeScript. The worker calls the export with one JSON value and awaits the return value.

## Check the module before saving a request

Run from the app package that owns the entry. `--init` reads the entry without importing it. Plain Node ignores `tsconfig.json` paths and bundler aliases. For example, if the source file is `rows.ts`, import `./lib/rows.ts` with the extension. A Vite build can accept `./lib/rows` or `@/lib/rows` even when Node cannot load them.

Review the module and its dependencies first. This optional check runs their top-level code with your normal permissions. It does not call the function or queue work. Substitute your trusted path and export from `job.json`.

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

## Try one request

Use small, synthetic data. From the parent directory, save a request.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Only continue after a successful receipt for `demo-1`. If you lost the reply, repeat the request with the same ID and exact bytes. For different input, use a new ID in every command.

Close the terminal and reopen that directory in a new one. Review the entry module, its dependencies and its top-level code first. Of the worker commands, only `preview` and `work-next` load the module. Your code runs with your normal Node permissions and environment and can print its own output. Use a pure calculation without logging, credentials, network requests or outside effects.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
  node first-job/worker.mjs status demo-1 &&
  node first-job/worker.mjs result demo-1
```

`--id` selects just this request. Plain `work-next` picks the oldest pending request. The completed receipt contains the UTF-8 byte count and SHA-256 of `JSON.stringify(result)`. The final line break printed by `result` is separate. Keep the input and plain JSON result within 256 KiB each. Quote identifiers that exceed JavaScript’s safe integer range.

Repeat the request with the same ID and identical input bytes, including whitespace. It should return the same receipt. A different payload needs its own ID. A final `work-next` should print `{"status":"idle"}` if nothing else is waiting.

## Queue work from Node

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

- Use a private local Node project with persistent disk. In a server, authorize the caller and retain the original bytes before using the helper. A pending receipt lets a handler return HTTP 202.
- A successful request or status call returns `{ ok: true, receipt }`. A failed call returns `{ ok: false, outcome }`. The helper rejects invalid arguments with `not_started`. Use `unknown` as a reason to investigate. A deadline, missing record, changed entry or conflicting input can all lead to that outcome.
- To return HTTP 409 for a confirmed mismatch, import `requestJobChecked` from the same client and use it in place of `requestJob`. It can also return `{ ok: false, outcome: "conflict" }` if this ID already belongs to different input bytes or a different job definition. The saved job stays unchanged. With `unknown`, retry the same ID and bytes. Never infer a conflict from a status lookup. Keep the generated client and worker together.
- `readJobResult` accepts only a succeeded receipt and checks the saved JSON against its byte count and SHA-256. Success returns `{ ok: true, value }`. Check the shape of `value` before using it. Only newly generated workers include this helper.
- If a request reply was lost, check by repeating the same ID and bytes. Status alone does not establish what input was saved. The helper never retries for you.
- All four calls take an optional final argument such as `{ timeoutMs: 5000 }`. The limit applies to the short helper process. It defaults to 10 seconds and does not limit calculation time.

## Keep a worker running

For a laptop or VPS with a persistent local disk, start **one** foreground worker from the app root. Use macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Review the function first.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

While it runs, send a new request from another terminal.

```sh
node first-job/worker.mjs request demo-2 < sample.json
```

After the worker prints `Completed 1.`, check `node first-job/worker.mjs result demo-2`. Leave the worker running for the next request. Don't also run `work-next` against that queue.

- Each pickup runs `work-next` in one child process with an empty environment. It uses the same local permissions as the worker. Use a quiet function that doesn't spawn other processes.
- An idle worker checks again after 1, 2, 4, 8 and then 10 seconds. A completion resets the delay. On a VPS, supervise the app and the worker separately. Both need the same private directory. The command doesn't install a service.
- Ctrl-C or SIGTERM stops new pickups and lets the active call finish within its original limit. The limit includes startup and defaults to 30 seconds. This example allows two minutes. The maximum is one hour. At the limit the loop kills its direct child and waits for it to close. Forcibly killing the loop can leave that child running.
- An error, timeout or unexpected output stops the loop with exit code 1. Check the saved status and pending IDs before restarting. The result might already be saved. If the oldest request keeps failing, restarting blindly will repeat it.

## If the process stops

Use `status` with the original ID first. A crash before saving the result leaves the request pending. A new worker can repeat that calculation. Competing workers can compute the same request and only the first result is saved. If the entry file changed, restore the reviewed version before retrying.

Valid JSON with the wrong fields can block later requests. If a calculation throws, check the ID in the error. Use `pending` to see the first 20 waiting IDs in order, with `more` true if others are waiting. To see the next page, run `node first-job/worker.mjs pending --after LAST_ID` with the last ID on the previous page. It works even if that request has since finished. The command prints IDs and leaves the input private. Use opaque IDs without personal data.

If `bad-1` keeps failing and you know `good-2` is ready, select that request explicitly.

```sh
node first-job/worker.mjs pending
node first-job/worker.mjs status bad-1
node first-job/worker.mjs work-next --id good-2
node first-job/worker.mjs result good-2
```

`bad-1` stays pending and plain `work-next` still tries it first. Its saved input cannot be changed, so save corrected input under a new ID and run that ID the same way. Repeating `--id` for a completed request returns its receipt without loading the module. An unknown ID is an error.

Keep `requests.sqlite` in a private, persistent local directory. Anyone with access can read all inputs and results. This is a single-user demonstration. It has no authentication, automatic scheduling or job time limit. For an app, [check the owner and save the request before replying](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md). Review database backups and retention before using real data.
