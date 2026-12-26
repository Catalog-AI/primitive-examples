---
name: add-background-job
description: Add a first background worker for a TypeScript calculation, export or report. Choose serverless approval and status routes, a local Node.js worker, FastAPI or Django. Start a worker before the first request, replay timings, try an invoice in VS Code, or check a lost reply without resubmitting. Skip migrations from existing workers.
---

# Add a first background worker

**Did you try to save the sample forecast from chat or TanStack Intent?** Skip setup and [read `route-demo-1`](#check-a-saved-forecast).

**Lost the reply?** Stop before setup, submission or pickup. For a hosted job, get permission to read its status and use the saved ID only. For an existing function’s [generated HTTP route](#connect-the-app), send only GET for that approved revision. For the [invoice handler](#lost-the-http-reply), confirm the original POST. For `editor-demo` in VS Code, [confirm the saved bytes](#lost-the-save-reply). For `wait-1`, [confirm it in its original folder](#start-the-worker-before-the-first-job). For any other CLI job, [check the original request](#did-the-request-save).

**How many workers?** [Replay timings locally](#will-one-worker-be-enough) before setting one up.

**Adding your first worker?** If there's an app, look for an existing queue or worker first. If there is none, take the first match below. Ask a question only if the answer changes the path.

- For [FastAPI or Django](#fastapi-or-django), start with the framework.
- For serverless TypeScript, [try approval and status routes or a local forecast](#start-without-a-persistent-disk).
- To start a TypeScript worker before the first job arrives, [use `demo --wait` or two terminals](#start-the-worker-before-the-first-job).
- To see a job survive a process exit with no app or files to keep and GitHub CLI available, [run the `gh` demo](#see-a-job-survive-an-exit).
- With a pure TypeScript function, [finish one synthetic request](#use-a-function-from-the-app) before adding an HTTP route.
- For VS Code, [run the five invoice tasks](#start-in-vs-code-or-with-gh).
- For an editable Node trial, including without `gh`, [try the invoice in a terminal](#try-a-restart-in-node).

For an app, check the project's dependencies, processes and deployment files. Explain which option fits in a sentence, then help implement it within the user's permissions.

- If the app already has a queue or worker, use its conventions.
- Keep quick calculations inline. Fix a slow query first. A short callback that can be lost on restart can use an in-process task.
- For a calculation that must finish after the web process exits, save its input and let another process pick it up. The local example uses SQLite on a private, persistent disk shared by the app and worker on one machine.
- If the host discards files or the worker runs elsewhere, use shared durable storage. A local trial alone cannot test that deployment.
- Keep payments, email and other external effects out of this worker. A crash can cause the calculation to run again.

For Node, use a synthetic sample before changing the handler. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and Bash or Zsh. Only the npx commands require npm 11. Work only in a trusted project. Confirm permission before downloads, writes or running code. Get separate approval before any upload, deployment or paid run. Keep private inputs and SQLite files out of source control and images.

## See a job survive an exit

This demo saves the job first. To start the worker first, [use `demo --wait`](#start-the-worker-before-the-first-job).

This needs macOS or Linux, a supported Node and [extension v1.4.0 through v1.7.0](#check-the-extension). Without `gh` or with an older extension, use the [terminal trial](#try-a-restart-in-node), which keeps its files. Check that the system temporary directory is writable and outside the project. Ask before installing the extension and running this example.

```sh
gh first-worker demo
```

One process saves three invoice amounts in SQLite and exits. The demo discards the reply, checks the same ID and input from another process, then starts a worker to total the amounts in cents.

```json
{"id":"demo-1","before":"pending","after":"succeeded","result":{"count":3,"total":250},"queue":{"pending":0,"completed":1}}
```

Compare the output, then tell the user what it covers. The demo runs only its bundled calculation on this machine. Their function, app, disk and deployment are untested.

The input, queue and result disappear with a temporary folder before the output prints. There is nothing to reopen or confirm. If interrupted, the demo can leave a `gh-first-worker-demo-*` folder in the system temporary directory. Report that it didn't finish and ask before deleting the folder or running it again.

Never use this command to check a saved job. The terminal trial has its own `demo-1`. To keep the files, use [VS Code](#start-in-vs-code-or-with-gh) or the [terminal trial](#try-a-restart-in-node). For a real project, [start with its function](#use-a-function-from-the-app).

## Start the worker before the first job

On macOS or Linux with a supported Node and [extension v1.7.0](#check-the-extension), ask before running this offline demo. Use a writable temporary directory outside the project.

```sh
gh first-worker demo --wait
```

The worker is ready before another process saves `wait-1`. It checks the queue itself.

```json
{"id":"wait-1","workerReadyBeforeRequest":true,"after":"succeeded","result":{"count":3,"total":250},"queue":{"pending":0,"completed":1}}
```

Check that `workerReadyBeforeRequest` is `true`, `after` is `succeeded` and the result and queue counts match. Otherwise report a failed demo and don't rerun it automatically. It removes its temporary queue. Never use it to check a saved job.

Keep older extensions. Only v1.7.0 here supports `--wait`. Without it, use two terminals below or [the original demo](#see-a-job-survive-an-exit) on v1.4.0 through v1.6.0.

**To keep the files**, use two terminals on macOS or Linux. Already tried to save `wait-1`? Skip to `confirm` in its original folder.

Otherwise, choose a fresh private folder outside the project. **Never serve an existing or nonempty queue here.** With permission, run only the [npm setup block](#try-a-restart-in-node) for 0.28.0. Stop on failure. Review the files and skip `demo-1`. If `invoice-worker/` existed before setup, stop.

Ask before running the code. In terminal A, start a worker that stops after one job or a minute without work.

```sh
node ./invoice-worker/first-job/worker.mjs serve --max-jobs 1 --idle-timeout-ms 60000
```

If it prints usage and exits with status 2, stop. After `Ready. Press Ctrl-C to stop.`, save once from terminal B in the same folder.

```sh
node ./invoice-worker/first-job/worker.mjs request wait-1 --input-file ./invoice-worker/sample.json
```

Pickup can take ten seconds. Terminal A should print `Completed 1.` and `Job limit reached. Stopped after 1 completed.` Check the exact ID and bytes in terminal B, even if the reply was lost.

```sh
node ./invoice-worker/first-job/worker.mjs confirm wait-1 --input-file ./invoice-worker/sample.json
```

Read `status`, since `conflict` also exits with code 0. Only after `succeeded`, read the result.

```sh
node ./invoice-worker/first-job/worker.mjs result-checked wait-1 --input-file ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs summary
```

Expect `{"count":3,"total":250}`, zero pending and one completed.

After `Idle limit reached. Stopped after 0 completed.`, a late request may still be saved. Run `confirm` and never submit again. If it's `pending`, make sure terminal A's worker has exited and no other pickup is active. Ask before finishing that job once.

```sh
node ./invoice-worker/first-job/worker.mjs work-checked wait-1 --input-file ./invoice-worker/sample.json
```

Run `confirm` again before reading the result. Stop on `conflict`, a missing request or any error. Recheck the folder, ID and input. Don't retry automatically.

## Will one worker be enough?

If the question is about capacity, try a timing replay before creating files. Use [extension v1.3.0 through v1.7.0](#check-the-extension). With permission, run this in place of the invoice trial.

```sh
gh first-worker size 60000 4 --demo
```

This simulates six reports with a one-minute deadline. It starts no workers. Expect `firstOnTimeSlots` of 3. The longest response takes 62 seconds on two slots and 45 seconds on three.

For real timings, get permission to read a local file with only two integers per row. Use elapsed arrival time and execution time in milliseconds, ordered by arrival. Exclude queue wait from execution time. Use no header or identifiers. With a one-minute deadline and up to four slots, run `gh first-worker size 60000 4 < timings.csv`. On an older extension, keep it and [use the npm command](https://github.com/primitivesystemsdev/examples/blob/fb45144eec3a28daaca860682dd626c4e725a45d/docs/how-many-background-workers.md#use-your-own-timings) with approval.

A positive `lateEvenWithoutWaiting` means at least one run took longer than the deadline by itself. Adding slots can't fix that. An empty queue, instant startup and constant run times are assumptions. Load-test under real contention before choosing capacity. Keep a single worker on the example SQLite queue.

## Start in VS Code or with gh

### Check the extension

Run `gh extension list` and look for `primitivesystemsdev/gh-first-worker`. If the installed version has the command you need, skip installation.

| Version | Commands |
| --- | --- |
| v1.7.0 (`c5898314`) | `demo --wait`, `demo`, `size`, `check`, `init`, `invoice` |
| v1.5.0 through v1.6.0 | `demo`, `size`, `check`, `init`, `invoice` |
| v1.4.0 (`04ccee6a`) | `demo`, `size`, `check`, `init`, `invoice` |
| v1.3.0 (`9624a51b`) | `size`, `check`, `init`, `invoice` |
| v1.2.0 (`e8d89355`) | `check`, `init`, `invoice` |

If the source is different or the version is unknown, leave it alone and skip its commands. If you lack a supported command, use the npm alternative with permission. Replace it only if the user asks, after checking its source and pin.

If missing, [review v1.7.0](https://github.com/primitivesystemsdev/gh-first-worker/tree/c5898314fbe5a21f2b78366edaea517e7485e34d). With permission, run `gh extension install primitivesystemsdev/gh-first-worker --pin v1.7.0`, then `gh first-worker --help`. Return to the section that sent you here.

### Run the invoice in VS Code

This needs macOS or Linux and a supported `node` on the `PATH` VS Code uses. Without a suitable extension, run only the [npm setup block](#try-a-restart-in-node) in a new folder, [add the five tasks](https://github.com/primitivesystemsdev/examples/blob/fb45144eec3a28daaca860682dd626c4e725a45d/examples/own-function/editor/README.md#add-five-local-tasks) and go to step 2.

1. With permission to create files, run `gh first-worker invoice --vscode` from an empty private parent folder outside the app. This only creates the files in `invoice-worker/`. It doesn't save or run a job. Stop if it fails.
2. Review `report.mts`, `sample.json`, `first-job/` and `.vscode/tasks.json`. Then open the `invoice-worker` folder itself in VS Code. Trust the folder only after that review.

Choose **Tasks: Run Task** and work down this table. Keep all five tasks manual. Ask before running code or saving, and make sure no other worker is using this queue. Every saved-job task uses `editor-demo`.

| Task | What to check |
| --- | --- |
| `primitive-preview` | Runs the function with your permissions and saves nothing. Expect `{"count":3,"total":250}`. |
| `primitive-save` | Saves `sample.json` without running it. After `pending`, close and reopen the editor. |
| `primitive-confirm` | Checks that `editor-demo` was saved with these exact bytes. It saves and runs nothing. |
| `primitive-run-saved` | Runs `editor-demo` only if it matches and is pending. Expect `succeeded`. |
| `primitive-read-saved` | Prints the saved answer if the input matches. Compare it with the preview. |

Once they match, [use a function from the app](#use-a-function-from-the-app).

### Lost the save reply?

Never use `primitive-save` to check. In the original `invoice-worker` folder, run `primitive-confirm` or this terminal command.

```sh
node first-job/worker.mjs confirm editor-demo --input-file sample.json
```

Read the JSON `status`. Exit code 0 only means the comparison finished.

| Reply | Next step |
| --- | --- |
| `succeeded` | The request matches and its result is saved. Run `primitive-read-saved`. |
| `pending` | The request matches and has no saved result. Make sure no earlier pickup is running, then ask before `primitive-run-saved`. |
| `conflict` | The input bytes or job definition differ. **This also exits with code 0.** Adding or removing the final newline is enough. Don't save or run. Restore the original bytes, then confirm again. |
| Nonzero exit | Nothing was confirmed. Stop and check the original folder, disk and `sample.json`. |

If the reply from `primitive-run-saved` is lost, confirm first too. The result may already be saved.

## Check a saved forecast

Use this only for `route-demo-1`, the sample from [TanStack AI](https://github.com/primitivesystemsdev/examples/blob/0253e2cce277f2431bbb886bd6905b6e18d46b34/examples/tanstack-ai-forecast/README.md#check-a-save), the [OpenAI Agents SDK](https://github.com/primitivesystemsdev/examples/blob/0253e2cce277f2431bbb886bd6905b6e18d46b34/examples/openai-agents-forecast/README.md#check-the-original-job) or the [TanStack Intent exercise](https://github.com/primitivesystemsdev/examples/blob/ea19487a93ff49d1274226fb2b259f86128733c7/examples/first-worker-package/forecast-skill.md#check-with-get). For `demo-1`, the separate CLI exercise, [confirm the CLI request](#did-the-request-save). For your app's own jobs, [use its signed-in GET route](#connect-the-app).

Wait for the save process to exit. In the new shell, `cd` to the original project root, the folder that **contains** `forecast-worker/`. Use the path printed during setup. If it is missing, ask for it. The worker needs its original `route-demo.mjs`, `sample.json` and `first-job/`. Confirm this is the trusted sample, review the files and check permission to run them. If any are missing, stop. Don't reinstall or regenerate them.

```sh
(cd ./forecast-worker && node route-demo.mjs read)
```

This sends GET to a local handler. It opens no port, needs no network, credentials or model call, and doesn't submit or run the job.

| Output | Next step |
| --- | --- |
| `200 succeeded` | Finished. Report the result and stop. |
| `202 pending` | Saved, with no result yet. A worker may already have it. Report this and stop unless pickup is approved below. |
| `409 conflict` | The saved request doesn't match. Stop. |
| `503 unknown` or any other error | The outcome is unknown. This doesn't prove the save failed. Stop. |

The command prints the HTTP status and a JSON body. Read the `status` field as well as the code. On any stop, keep the directory and original input bytes. Don't save again.

Knowing a job key never grants permission to read or run it. After `202 pending`, ask separately before running the calculation. Continue only if `sample.json` is verified as the original, unchanged bytes and no worker is assigned to or processing this job. If either is uncertain, stop. From the same project root on macOS or Linux, finish only this request.

```sh
(cd ./forecast-worker &&
  node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json &&
  node route-demo.mjs read)
```

Expect `200 succeeded` with 623 stockouts in 10,000 trials. After a timeout, wait for the worker to stop, then run only the read command. Ask again before another pickup.

## Start without a persistent disk

If `forecast-worker/` exists, keep it. For a known `route-demo-1` save, [check that forecast](#check-a-saved-forecast). Otherwise identify the existing worker and request before running anything.

For bounded, offline calculations on serverless, [try the two routes](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/routes.md#run-it-offline). Ask before downloading the SDK. In a reviewed checkout on macOS or Linux with Node 24.24+ on 24.x, run `sh examples/check-routes.sh`. Two approvals start one simulated job. A lost reply stays unresolved. The sample reserves 360 seconds including startup. Use app auth and durable storage. Get separate approval for edits, hosted reads, deployment and paid runs.

For a local comparison before choosing a host, offer a stock forecast. Skip the invoice trial. Ask before downloading the CLI or writing files. Start in a new private folder outside the app.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.28.0 --init --forecast &&
cat forecast-worker/forecast.ts forecast-worker/sample.json forecast-worker/package.json forecast-worker/first-job/job.json
```

Stop if setup fails. Show the files and ask before running the code. From the same folder, [continue after setup](https://github.com/primitivesystemsdev/examples/blob/fb45144eec3a28daaca860682dd626c4e725a45d/examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app). Stop after the local comparison. Keep the queue on this machine. Get separate approval for any upload, deployment or paid run.

## Try a restart in Node

This terminal trial uses `demo-1`. Keep it in a separate folder from `editor-demo`. Start in a fresh private folder outside the app. Record its path with `pwd -P` and run **each** command block in this trial from there, even in a fresh shell.

**Returning to a saved request? Stop here.** Skip setup and use `confirm` below in the original folder. For an HTTP invoice, [confirm it over HTTP](#lost-the-http-reply).

```sh
test ! -e ./invoice-worker &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.28.0 --init --example
```

If `invoice-worker/` already exists, keep it and inspect its queue. npm downloads one package on first use. With a [suitable extension](#check-the-extension), you can run `gh first-worker invoice` instead of the npx command. Choose one setup. Stop if setup fails. In the new `invoice-worker/`, review `report.mts`, `sample.json` and `first-job/`. The function runs with your normal permissions. From the trial folder, save one approved input.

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

Review `route.mjs`, `route.test.mjs` and `route.md` in `invoice-worker/`. From the trial folder, test the unedited example with `node --test ./invoice-worker/route.test.mjs`. The tests open no port and leave `demo-1` untouched.

For a new app queue on the worker's private persistent disk, run only the [setup block](#try-a-restart-in-node) once. Adjust the import and replace `authenticate` with your server's session check.

```js
import { handleInvoiceRequest } from "./invoice-worker/route.mjs";

export async function invoices(request) {
  const user = await authenticate(request);
  if (!user) return new Response(null, { status: 401 });
  return handleInvoiceRequest(request, user.id);
}
```

For TypeScript, annotate `request: Request`, keep `route.d.mts` beside `route.mjs` and check the built server can resolve the `.mjs` import. Use a stable, nonempty string `user.id` from the session. Never trust an owner in a header, query or body. Pass a Web `Request` with its body unread. For Node, [adapt node:http](https://github.com/primitivesystemsdev/examples/blob/main/examples/invoice-http/README.md#use-it-in-an-existing-node-server). Protect both POST routes against CSRF and add rate limits before real traffic.

| Send to this function | Reply |
| --- | --- |
| `POST /invoices` | `202` with `Location` once saved, even if the job has finished. `400` for repeated `id` or `cents` fields. `409` for a mismatch. `503` if the save is unconfirmed. |
| `GET /invoices/:id` | `202` while pending. `200` with the answer in `result`. |
| `POST /invoices/requests/confirm` | `200` with `status` and `statusUrl`, never the total. `409` for a mismatch. `503` if unconfirmed. |

As a signed-in test user, send `{"id":"november","cents":[50,75,125]}` to `POST /invoices` with `Content-Type: application/json`. Expect `202` and `Location: /invoices/november`. Stop the app.

Don't use `--id november`. The public ID is scoped to the owner and could name an unrelated CLI job. Only if this is the sole pending job and no worker is running, run `node ./invoice-worker/first-job/worker.mjs work-next` from the folder containing the app's `invoice-worker/`. It takes the oldest pending job.

Restart the app and send `GET /invoices/november` as the same user. Expect `200` with `{"count":3,"total":250}` in `result`. Check that a second user can't read it. For ongoing work on macOS or Linux, supervise one `node ./invoice-worker/first-job/worker.mjs serve --timeout-ms 120000` process separately from the app.

### Lost the HTTP reply?

Pause setup and retries. Switching queues or owners can duplicate work. As the same user, send the original JSON to `POST /invoices/requests/confirm`. This only reads the queue.

| Reply | Next step |
| --- | --- |
| `200` | Match `Location` and `statusUrl` to your original ID (here `/invoices/november`), then GET that URL. |
| `409` | The saved amounts or job definition differ. Stop. |
| `503` or no reply | The save is unknown. Stop and check the account, disk and original queue. |

A GET alone can't show which amounts were saved. Handlers generated before 0.12.0 lack this route, and a newer CLI doesn't add it. HTTP confirmation compares the amounts in order for the signed-in owner. CLI `confirm` needs the queue ID and exact input bytes, including the final newline. Don't pass `november` to CLI commands.

## Use a function from the app

Pick a pure named export that receives and returns plain JSON, up to 256 KiB each way. An async function works too. Run each command below from the package that owns the file, with your actual file and export. Use `.mts` for ESM TypeScript in a CommonJS app. For ESM packages, `.ts` works too.

With the [GitHub CLI extension](#check-the-extension), check whether the file stands alone.

```sh
gh first-worker check './src/report.mts#buildReport'
```

This links a single `.ts` or `.mts` export without importing your module, running code or writing files. Without the extension, ask before using `npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.28.0 --check-entry './src/report.mts#buildReport'`. The check is for a file without static runtime imports. A local worker can still load them if plain Node can resolve them. Review the source for dynamic imports, side effects and top-level code. A pass can't prove the export is callable.

Check where the app will run before creating files. The app and worker need the same private persistent disk on one machine. If they won't share one, choose shared durable storage first. You can still try a synthetic job locally with permission.

In the app package, stop if `first-job/` already exists. Keep it and [check for a saved request](#did-the-request-save). With permission to write files, prepare a small synthetic `sample.json` with a known answer. If that name is taken, choose a new one and use it in every command below. If the function fits, ask before creating the worker, then run this once.

```sh
gh first-worker init './src/report.mts#buildReport'
```

Without the extension, use `npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.28.0 --init --from './src/report.mts#buildReport'` instead. Don't run both. Review the generated worker and `first-job/job.json`. The module check runs top-level code. The preview calls the function. Ask before running them.

```sh
node first-job/worker.mjs check-module &&
node first-job/worker.mjs preview < sample.json
```

Stop unless the preview matches the expected answer. **If an HTTP route comes next, finish one synthetic request here first.** Use only one of these paths.

- In VS Code, [add the five tasks](https://github.com/primitivesystemsdev/examples/blob/fb45144eec3a28daaca860682dd626c4e725a45d/examples/own-function/editor/README.md#add-five-local-tasks) to a worker created by 0.26.0 or later and use `editor-demo`.
- In a terminal, use `report-1` below.

Reserve both IDs for local trials. For the terminal path only, save once with approval.

```sh
node first-job/worker.mjs request report-1 < sample.json
```

If the save or pickup reply is missing or unexpected, [confirm it first](#did-the-request-save). Never save again to check. On `pending`, let the save process exit. With no other worker running and approval to run the job, pick up that request from a new process with the same file. The 20-minute limit includes startup and works on macOS and Linux. Elsewhere, omit `--timeout-ms 1200000`. Both commands stop if the input or job definition differs. A timed pickup has an empty environment and your local permissions. Use a quiet function that starts no other processes.

```sh
node first-job/worker.mjs work-checked report-1 --timeout-ms 1200000 < sample.json &&
node first-job/worker.mjs result-checked report-1 < sample.json
```

Compare with the preview. A match shows that the saved request outlived the process that sent it. The deployed disk is still untested. Keep the function, its dependencies and the queue together across restarts. Finish pending work before changing the function.

Once the result matches, [connect the app](#connect-the-app) if the user wants an HTTP route.

## Did the request save?

After a timeout, closed terminal or lost reply, find the original ID, disk, job directory and exact input bytes. For `editor-demo`, [use `primitive-confirm`](#lost-the-save-reply). For the `demo-1` invoice trial, [use its own confirm command](#try-a-restart-in-node). For `wait-1`, [use its confirm command](#start-the-worker-before-the-first-job). For an invoice sent to the app, [confirm it over HTTP](#lost-the-http-reply). For a forecast saved as `route-demo-1`, [read it with GET](#check-a-saved-forecast). For the forecast's CLI exercise, start each block inside the original `forecast-worker/` and replace `report-1` with `demo-1`. For your own function, run from the original app package using its request ID. Even a trailing newline matters.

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

A newer CLI or `gh` extension leaves existing workers unchanged. Workers before 0.26.0 may not accept `--input-file`. Keep their existing `.vscode/tasks.json` and use `< sample.json` in a terminal. Check all `work-checked` commands in the `README.md` beside `worker.mjs`. Ignore timeouts on `serve` or `work-next`.

- If one command has both `work-checked` and `--timeout-ms`, use the timed command above on macOS and Linux. Elsewhere, omit `--timeout-ms 1200000`.
- If every `work-checked` command is untimed (0.20.x), omit `--timeout-ms 1200000`. Checked pickup has no time limit.
- If there's no `work-checked` command, use `work-next --id report-1` only for a confirmed pending match. After confirming success, read `result report-1`. Use the original queue ID in both.

First `confirm` a pending match with no other worker running, because `work-next --id` checks only the ID. On macOS or Linux, 0.17.0 through 0.20.x can add `--timeout-ms 1200000` to it. Workers before 0.11.0 lack `confirm`. Stop if the save is uncertain.

## Connect the app

For the invoice, [use its own handler](#connect-the-invoice-handler). For a new worker, [finish one synthetic request](#use-a-function-from-the-app) before adding a route. If that trial already succeeded, don't repeat it. Ask before editing app files.

For an existing function, keep the app and worker on one private persistent disk and follow the generated guide. A serverless instance can lose that disk. A worker created with 0.22.0 or later includes `first-job/route.mjs` and `route.d.mts`. If they’re missing, keep the old worker and queue together. Follow its existing integration or [use the earlier client](https://github.com/primitivesystemsdev/examples/blob/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/examples/first-worker-plugin/skills/add-background-job/SKILL.md#connect-the-app).

1. When the user approves a revision, store its owner, one globally unique key and the exact validated JSON bytes. Use an opaque key such as a UUID. Keep that key and input together for the life of the approval.
2. In the server, import `createJobHandler` from `./first-job/route.mjs`. Give it a `lookup(request, action)` that checks the current session and permission for that revision. For `"save"`, verify approval and CSRF. Deny with `null`. Otherwise return the stored `{ key, input }` with input as a Uint8Array. Never take the key or bytes from the request.
3. Supply `selectResult(value)` to validate the saved answer and select only the fields this user can see. The handler checks read access again before it returns the result. Pass it a Fetch Request and return its Response. Set request deadlines and rate limits.
4. An empty POST saves the job. Run a separate worker with permission. After a lost reply, send GET as the same owner. Expect 202 for pending or 200 with a result. On 404, check access. On 409 or 503, stop and check the original approval, queue and disk. Never POST to check.

[Try it with Hono and React](https://github.com/primitivesystemsdev/examples/tree/451e33c8f28cf6185a53a934642c9b08487a3c53/examples/hono-forecast). The command-line demo discards the POST reply. Expect one pending job, then 6.23% stockout risk after pickup. Before using real data, confirm a second owner cannot read it and a late response stays out of a new session.

Report what ran, which files changed, the result and any remaining operator steps.

## FastAPI or Django

For FastAPI, decide whether the callback can be lost when the app exits. If it can, consider `BackgroundTasks`. Otherwise [try the restart test](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-fastapi-worker/SKILL.md#start-an-editable-app). [View the FastAPI replay](https://primitivesystemsdev.github.io/examples/fastapi/).

For Django, check the configured task backend. `ImmediateBackend` runs the task in the caller. For a report that must wait for a successful commit, [test the handoff](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-django-worker/SKILL.md).
