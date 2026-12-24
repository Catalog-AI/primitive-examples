---
name: add-background-job
description: Help a developer add a first background worker for a slow report, export or TypeScript calculation. Try a job that survives a restart, recover a missing reply, or choose a local Node, FastAPI or Django approach. Skip migrations from existing workers.
---

# Add a first background worker

**Already submitted a job, or lost the reply?** [Check the original request](#did-the-request-save) before any setup or write.

Check the project's dependencies, processes and deployment files. Explain which option fits in a sentence, then help implement it within the user's permissions.

- If the app already has a queue or worker, use its conventions.
- Keep quick calculations inline. Fix a slow query first. A short callback that can be lost on restart can use an in-process task.
- For a calculation that must finish after the web process exits, save its input and let another process pick it up. The local example uses SQLite on a private, persistent disk shared by the app and worker on one machine.
- If the host discards files or the worker runs elsewhere, use shared durable storage. A local trial alone cannot test that deployment.
- Keep payments, email and other external effects out of this worker. A crash can cause the calculation to run again.

For [Python apps](#fastapi-or-django), start with the framework. For Node, use a synthetic sample before changing the handler. Work only in a trusted project. Check permission for downloads, writes and running code. Keep private inputs and SQLite files out of source control and images.

## Try a restart in Node

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh. Start in a fresh private directory outside the app. This downloads one package from npm on first use and creates `invoice-worker/`. Leave any existing queue alone.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.0 --init --example &&
cd invoice-worker
```

After setup succeeds, review `report.mts`, `sample.json` and the files under `first-job/`. The function runs with your normal permissions. Save one approved input.

```sh
node first-job/worker.mjs check-module &&
node first-job/worker.mjs request demo-1 < sample.json &&
node first-job/worker.mjs summary
```

Expect one pending and zero completed. The caller has exited. From a fresh shell in the same `invoice-worker/` directory, finish just that ID.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1 &&
node first-job/worker.mjs summary
```

Expect `{"count":3,"total":250}` and one completed job. The total is in cents. A sum this small belongs inline in a real app. This test shows that the request survives a process exit. It doesn't test disk loss.

## Use a function from the app

Pick a pure named export that receives and returns plain JSON, up to 256 KiB each way. An async function works too. From the package that owns the file, use its actual path and export. Use `.mts` for ESM TypeScript in a CommonJS app. For ESM packages, `.ts` works too.

To check if a single file stands alone, optionally run this before setup.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.0 --check-entry './src/report.mts#buildReport'
```

The check uses Node's experimental VM modules to link the export without running it. Static runtime imports fail the standalone check. A local worker can still load those dependencies if plain Node can resolve them. Review the source for dynamic imports, side effects and top-level code. A pass can't prove the export is callable.

In the app package, stop if `first-job/` already exists. Prepare a small synthetic `sample.json` with a known answer. Use this command once.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.0 --init --from './src/report.mts#buildReport'
```

Review the generated worker and `first-job/job.json`. The module check runs top-level code. The preview calls the function.

```sh
node first-job/worker.mjs check-module &&
node first-job/worker.mjs preview < sample.json
```

Only if the answer matches, save one approved request.

```sh
node first-job/worker.mjs request report-1 < sample.json
```

On `pending`, with no other worker running, pick up that ID. If the save reply is missing or unexpected, [confirm it first](#did-the-request-save). The two-minute limit works on macOS and Linux. Allow time for startup.

```sh
node first-job/worker.mjs work-next --id report-1 --timeout-ms 120000 &&
node first-job/worker.mjs result report-1
```

Compare with the preview. Keep the function, its dependencies and the queue together across restarts. Finish pending work before changing the function.

## Did the request save?

After a timeout or a lost reply, find the original ID, disk, job directory and exact input bytes. For the generated function worker above, replace `report-1` with the original ID. Even a trailing newline matters.

```sh
node first-job/worker.mjs confirm report-1 < sample.json
```

Read the JSON. A conflict exits successfully too.

| Reply | Next step |
| --- | --- |
| `succeeded` | Read the saved result with `node first-job/worker.mjs result report-1` using the same ID. |
| `pending` | The request exists. Check for an active worker before approving pickup. |
| `conflict` | The input or job definition differs. Stop. |
| Missing evidence or command failure | Report the outcome as unknown. Check the mount and original queue. |

For any other queue, use its read-only lookup. Never resolve uncertainty by resubmitting under a new ID or replacing the queue.

## Connect the app

Use the generated `first-job/client.mjs`. Check sign-in and access on every request. Derive the owner and stable ID on the server, store the original approved bytes and protect writes against CSRF.

- POST calls `requestJobChecked(id, bytes)` once. Return HTTP 202 only for a confirmed pending request.
- GET uses `readJobStatusChecked(id, bytes)`. For success, pass the verified receipt to `readJobResult`. Check the result before showing it. Keep responses private and uncached.
- Return 409 for a conflict. If the outcome is unknown, offer a status check. Never start work on GET.

Report what ran, which files changed, the result and any remaining operator steps.

## FastAPI or Django

For FastAPI, decide whether the callback can be lost when the app exits. If it can, consider `BackgroundTasks`. Otherwise [try the restart test](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-fastapi-worker/SKILL.md#start-an-editable-app).

For Django, check the configured task backend. `ImmediateBackend` runs the task in the caller. For a report that must wait for a successful commit, [test the handoff](https://github.com/primitivesystemsdev/examples/blob/main/skills/first-django-worker/SKILL.md).
