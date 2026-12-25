---
name: add-background-job
description: Help a developer add a first background worker for a slow report, export or TypeScript calculation. Try a job that survives a restart, connect the invoice HTTP handler to a signed-in app, recover a missing reply, or choose a local Node, FastAPI or Django approach. Skip migrations from existing workers.
---

# Add a first background worker

**Lost the reply?** Stop before setup, submission or pickup. For an existing function’s [generated HTTP route](#connect-the-app), send only GET for that approved revision. For the [invoice handler](#lost-the-http-reply), confirm the original POST. For a CLI job, [check the original request](#did-the-request-save).

Check the project's dependencies, processes and deployment files. Explain which option fits in a sentence, then help implement it within the user's permissions.

- If the app already has a queue or worker, use its conventions.
- Keep quick calculations inline. Fix a slow query first. A short callback that can be lost on restart can use an in-process task.
- For a calculation that must finish after the web process exits, save its input and let another process pick it up. The local example uses SQLite on a private, persistent disk shared by the app and worker on one machine.
- If the host discards files or the worker runs elsewhere, use shared durable storage. A local trial alone cannot test that deployment.
- Keep payments, email and other external effects out of this worker. A crash can cause the calculation to run again.

For [Python apps](#fastapi-or-django), start with the framework. For Node, use a synthetic sample before changing the handler. Commands need Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh. Work only in a trusted project. Confirm permission before downloads, writes or running code. Get separate approval before any upload, deployment or paid run. Keep private inputs and SQLite files out of source control and images.

## Start without a persistent disk

If a stateless app has no worker or function yet, offer a local stock forecast. Skip the invoice trial. Ask before downloading the CLI or writing files. Start in a new private folder outside the app.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --init --forecast &&
cat forecast-worker/forecast.ts forecast-worker/sample.json forecast-worker/package.json forecast-worker/first-job/job.json
```

Stop if setup fails. Show the files and ask before running the code. From the same folder, [continue after setup](https://github.com/primitivesystemsdev/examples/blob/a31e532dd430c9e6b9b672ef0161ad21f4f010a0/examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app). Stop after the local comparison. Keep the queue on this machine. Get separate approval for any upload, deployment or paid run.

## Try a restart in Node

Start in a fresh private folder outside the app. Record its path with `pwd -P` and run **each** command block in this trial from there, even in a fresh shell.

**Returning to a saved request? Stop here.** Skip setup and use `confirm` below in the original folder. For an HTTP invoice, [confirm it over HTTP](#lost-the-http-reply).

```sh
test ! -e ./invoice-worker &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --init --example
```

If `invoice-worker/` already exists, keep it and inspect its queue. npm downloads one package on first use. Stop if setup fails. In the new `invoice-worker/`, review `report.mts`, `sample.json` and `first-job/`. The function runs with your normal permissions. From the trial folder, save one approved input.

```sh
node ./invoice-worker/first-job/worker.mjs check-module &&
node ./invoice-worker/first-job/worker.mjs request demo-1 < ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs summary
```

Expect one pending and zero completed. If you lose the reply, check the same ID and bytes before doing anything else.

```sh
node ./invoice-worker/first-job/worker.mjs confirm demo-1 < ./invoice-worker/sample.json
```

Read the JSON even if the exit code is zero. Stop on a conflict or an unknown outcome. If the job already succeeded, run only `result-checked`. For a pending job with no other worker running, finish just that request in a fresh shell. For a worker before 0.20.0, use [older commands](#older-workers).

```sh
node ./invoice-worker/first-job/worker.mjs work-checked demo-1 < ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs result-checked demo-1 < ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs summary
```

Expect `{"count":3,"total":250}` and one completed job. The total is in cents. This tests a process exit. It doesn't test disk loss.

## Connect the invoice handler

Review `route.mjs`, `route.test.mjs` and `route.md` in `invoice-worker/`. Test the unedited example from the trial folder.

```sh
node --test ./invoice-worker/route.test.mjs
```

The tests open no port and leave `demo-1` untouched.

For a new app queue on the worker's private persistent disk, run only the [setup block](#try-a-restart-in-node) once. Adjust the import and replace `authenticate` with your server's session check.

```js
import { handleInvoiceRequest } from "./invoice-worker/route.mjs";

export async function invoices(request) {
  const user = await authenticate(request);
  if (!user) return new Response(null, { status: 401 });
  return handleInvoiceRequest(request, user.id);
}
```

For TypeScript, annotate `request: Request`, keep `route.d.mts` beside `route.mjs` and check the built server can resolve the `.mjs` import.

Use a stable, nonempty string `user.id` from the session. Never trust an owner in a header, query or body. Pass a Web `Request` with its body unread. For Node, [adapt node:http](https://github.com/primitivesystemsdev/examples/blob/main/examples/invoice-http/README.md#use-it-in-an-existing-node-server). Protect both POST routes against CSRF and add rate limits before real traffic.

| Send to this function | Reply |
| --- | --- |
| `POST /invoices` | `202` with `Location` once saved, even if the job has finished. `400` for repeated `id` or `cents` fields. `409` for a mismatch. `503` if the save is unconfirmed. |
| `GET /invoices/:id` | `202` while pending. `200` with the answer in `result`. |
| `POST /invoices/requests/confirm` | `200` with `status` and `statusUrl`, never the total. `409` for a mismatch. `503` if unconfirmed. |

As a signed-in test user, send this to `POST /invoices` with `Content-Type: application/json`.

```json
{"id":"november","cents":[50,75,125]}
```

Expect `202` and `Location: /invoices/november`. Stop the app. Don't use `--id november`. The public ID is scoped to the owner and could name an unrelated CLI job. The command below takes the oldest pending job. Run it from the folder containing the app's `invoice-worker/` only if this is the sole pending job and no worker is running.

```sh
node ./invoice-worker/first-job/worker.mjs work-next
```

Restart the app and send `GET /invoices/november` as the same user. Expect `200` with `{"count":3,"total":250}` in `result`. Check that a second user can't read it.

For ongoing work on macOS or Linux, supervise one `node ./invoice-worker/first-job/worker.mjs serve --timeout-ms 120000` process separately from the app.

### Lost the HTTP reply?

Pause setup and retries. Switching queues or owners can duplicate work. As the same user, send the original JSON to `POST /invoices/requests/confirm`. This only reads the queue.

| Reply | Next step |
| --- | --- |
| `200` | Match `Location` and `statusUrl` to your original ID (here `/invoices/november`), then GET that URL. |
| `409` | The saved amounts or job definition differ. Stop. |
| `503` or no reply | The save is unknown. Stop and check the account, disk and original queue. |

A GET alone can't show which amounts were saved. Handlers generated before 0.12.0 lack this route, and a newer CLI doesn't add it.

HTTP confirmation compares the amounts in order for the signed-in owner. CLI `confirm` needs the queue ID and exact input bytes, including the final newline. Don't pass `november` to CLI commands.

## Use a function from the app

Pick a pure named export that receives and returns plain JSON, up to 256 KiB each way. An async function works too. Run each command below from the package that owns the file, with your actual file and export. Use `.mts` for ESM TypeScript in a CommonJS app. For ESM packages, `.ts` works too.

Optionally check whether the file stands alone.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --check-entry './src/report.mts#buildReport'
```

This links the export without running it and fails on static runtime imports. A local worker can still load them if plain Node can resolve them. Review the source for dynamic imports, side effects and top-level code. A pass can't prove the export is callable.

In the app package, stop if `first-job/` already exists. Prepare a small synthetic `sample.json` with a known answer. Use this command once.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.22.0 --init --from './src/report.mts#buildReport'
```

Review the generated worker and `first-job/job.json`. The module check runs top-level code. The preview calls the function.

```sh
node first-job/worker.mjs check-module &&
node first-job/worker.mjs preview < sample.json
```

Stop unless the preview matches the expected answer. For a web request, [connect the app](#connect-the-app). For a CLI trial, save one approved request below. Pick one path.

```sh
node first-job/worker.mjs request report-1 < sample.json
```

On `pending`, with no other worker running, pick up that request with the same file. If the save or pickup reply is missing or unexpected, [confirm it first](#did-the-request-save). The 20-minute limit includes startup and works on macOS and Linux. Elsewhere, omit `--timeout-ms 1200000`. Both commands stop if the input or job definition differs. A timed pickup has an empty environment and your local permissions. Use a quiet function that starts no other processes.

```sh
node first-job/worker.mjs work-checked report-1 --timeout-ms 1200000 < sample.json &&
node first-job/worker.mjs result-checked report-1 < sample.json
```

Compare with the preview. Keep the function, its dependencies and the queue together across restarts. Finish pending work before changing the function.

## Did the request save?

After a timeout, closed terminal or lost reply, find the original ID, disk, job directory and exact input bytes. For the invoice trial, [use its own confirm command](#try-a-restart-in-node). For an invoice sent to the app, [confirm it over HTTP](#lost-the-http-reply). For the forecast, start each block inside the original `forecast-worker/` and replace `report-1` with `demo-1`. For your own function, run from the original app package using its request ID. Even a trailing newline matters.

```sh
node first-job/worker.mjs confirm report-1 < sample.json
```

Read the JSON. A conflict exits successfully too. For workers before 0.21.0, or if unsure, [check the original worker](#older-workers) before pickup. The timed command below requires macOS or Linux.

| Reply | Next step |
| --- | --- |
| `succeeded` | Read the result with `node first-job/worker.mjs result-checked report-1 < sample.json`. |
| `pending` | An earlier pickup may still be running. Make sure it and its child have stopped, then run `confirm` again. If still pending, ask before `node first-job/worker.mjs work-checked report-1 --timeout-ms 1200000 < sample.json`. |
| `conflict` | The input or job definition differs. Stop. |
| Missing evidence or command failure | Report the outcome as unknown. Check the mount and original queue. |

Without the exact bytes, `status` and `result` can't prove a match. Stop before pickup. For any other queue, use its read-only lookup. Never resolve uncertainty by resubmitting under a new ID or replacing the queue.

### Older workers

A newer CLI leaves existing workers unchanged. Check all `work-checked` commands in the `README.md` beside `worker.mjs`. Ignore timeouts on `serve` or `work-next`.

- If one command has both `work-checked` and `--timeout-ms`, use the timed command above on macOS and Linux. Elsewhere, omit `--timeout-ms 1200000`.
- If every `work-checked` command is untimed (0.20.x), omit `--timeout-ms 1200000`. Checked pickup has no time limit.
- If there's no `work-checked` command, use `work-next --id report-1` only for a confirmed pending match. After confirming success, read `result report-1`. Use the original queue ID in both.

First `confirm` a pending match with no other worker running, because `work-next --id` checks only the ID. On macOS or Linux, 0.17.0 through 0.20.x can add `--timeout-ms 1200000` to it. Workers before 0.11.0 lack `confirm`. Stop if the save is uncertain.

## Connect the app

For the invoice, [use its own handler](#connect-the-invoice-handler). For an existing function, keep the app and worker on one private persistent disk and follow the generated guide. A serverless instance can lose that disk.

A worker created with 0.22.0 includes `first-job/route.mjs` and `route.d.mts`. If they’re missing, keep the old worker and queue together. Follow its existing integration or [use the earlier client](https://github.com/primitivesystemsdev/examples/blob/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/examples/first-worker-plugin/skills/add-background-job/SKILL.md#connect-the-app).

1. When the user approves a revision, store its owner, one globally unique key and the exact validated JSON bytes. Use an opaque key such as a UUID. Keep that key and input together for the life of the approval.
2. In the server, import `createJobHandler` from `./first-job/route.mjs`. Give it a `lookup(request, action)` that checks the current session and permission for that revision. For `"save"`, verify approval and CSRF. Deny with `null`. Otherwise return the stored `{ key, input }` with input as a Uint8Array. Never take the key or bytes from the request.
3. Supply `selectResult(value)` to validate the saved answer and select only the fields this user can see. The handler checks read access again before it returns the result. Pass it a Fetch Request and return its Response. Set request deadlines and rate limits.
4. An empty POST saves the job. Run a separate worker with permission. After a lost reply, send GET as the same owner. Expect 202 for pending or 200 with a result. On 404, check access. On 409 or 503, stop and check the original approval, queue and disk. Never POST to check.

[Try it with Hono and React](https://github.com/primitivesystemsdev/examples/tree/451e33c8f28cf6185a53a934642c9b08487a3c53/examples/hono-forecast). The command-line demo discards the POST reply. Expect one pending job, then 6.23% stockout risk after pickup. Before using real data, confirm a second owner cannot read it and a late response stays out of a new session.

Report what ran, which files changed, the result and any remaining operator steps.

## FastAPI or Django

For FastAPI, decide whether the callback can be lost when the app exits. If it can, consider `BackgroundTasks`. Otherwise [try the restart test](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-fastapi-worker/SKILL.md#start-an-editable-app). [View the FastAPI replay](https://primitivesystemsdev.github.io/examples/fastapi/).

For Django, check the configured task backend. `ImmediateBackend` runs the task in the caller. For a report that must wait for a successful commit, [test the handoff](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-django-worker/SKILL.md).
