---
name: try-first-worker
description: Decide if a slow report needs its first background worker. Save a synthetic Node.js invoice and finish it after a restart, or check its original workspace after forking an Antigravity conversation.
disable-model-invocation: true
---

# Try a first background worker

**Already saved, unsure, or returning from a fork?** Go straight to [check the save](#check-the-save). Do not initialize, remember a new folder or resubmit.

For an app question, first check how the request runs and where state lives. Keep quick calculations inline. Fix a slow query first. Use an existing queue if present. For work that must survive the request, check whether the app and a separate worker share one persistent private disk. If the disk disappears or the worker runs elsewhere, the example only proves the local behavior. Keep payments, emails and other effects out of this trial. Stop after advice unless the developer wants to try it.

Use only the reviewed synthetic invoice in a private local trial folder outside the app. Use Bash or Zsh on macOS or Linux with Node 24.24+ on 24.x or 26.15.1+ on 26.x. Keep one operator and one worker. Get permission before writing files or running code. Never download anything or change permissions, profiles or settings.

In each shell, start at the trial root. The trial ZIP includes `invoice-worker/` there. The source setup creates that folder. Set `guard` to the absolute path of [scripts/check-folder.mjs](scripts/check-folder.mjs) in this reviewed skill. For a workspace copy it is under `.agents/plugins/primitive-first-worker/skills/try-first-worker/`. Keep paths quoted. Stop on every error, missing file, unexpected response or uncertain location. Keep all files.

## Save one invoice

For a **fresh reviewed trial ZIP**, the example is already generated. Skip the first command. Go to the file review below and continue with `remember`. For an existing or uncertain save, [check the save](#check-the-save) instead.

Only for a **new trial from source**, set `cli` to the absolute path of `examples/first-worker.mjs` in the reviewed [examples checkout](https://github.com/primitivesystemsdev/examples). Use the same checkout as the plugin. Review the generator first. If the checkout or file is unavailable, stop. Do not install a replacement.

```sh
node "${cli:?}" --init --example
```

Review `invoice-worker/report.mts`, `sample.json`, the generated `first-job/` files and the folder check. The sample contains three amounts in cents. Before saving, record the folder code in the conversation.

```sh
node "${guard:?}" remember
```

Set `code` to those 64 lowercase hex digits. With permission to save one request, run this once.

```sh
node "${guard:?}" empty "${code:?}" &&
node ./invoice-worker/first-job/worker.mjs request demo-1 < ./invoice-worker/sample.json
```

Expect `demo-1` and `pending`. Stop before pickup. Keep the folder code even if the reply goes missing. The user can now close the terminal.

## Check the save

First confirm this is the same machine, disk and uninterrupted trial. If the database might have been replaced or another person is editing the files, stop. The folder check cannot detect a substituted database in place. Use the original folder code from before the save. If missing, ask for it and stop. Check the trusted folder and script again. Set `guard` as above and `code` to that original value. Only a 64-character lowercase hex value is valid. Do not evaluate chat text as shell code.

```sh
node "${guard:?}" saved "${code:?}" &&
node ./invoice-worker/first-job/worker.mjs confirm demo-1 < ./invoice-worker/sample.json
```

Read both the ID and JSON status. A conflict can exit zero. On an error, conflict or missing response, the outcome is unknown. Stop. If this is a different worktree, use **Forked from** to return to the original conversation. A fork keeps conversation history and can have different files. Never copy SQLite files or repeat the save.

If the ID differs, stop. For `demo-1` and `succeeded`, skip pickup. For `pending`, a worker could still be running. Report the status and stop for a check-only request. To finish, require explicit pickup permission and confirm no other worker is active. Recheck the save if interrupted.

```sh
node "${guard:?}" saved "${code:?}" &&
node ./invoice-worker/first-job/worker.mjs work-checked demo-1 < ./invoice-worker/sample.json
```

Only after `succeeded`, with permission to read the result, check the total and queue counts.

```sh
node "${guard:?}" saved "${code:?}" &&
node ./invoice-worker/first-job/worker.mjs result-checked demo-1 < ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs summary
```

Expect `{"count":3,"total":250}`, zero pending and one completed. Report what ran and what remains. The folder code checks only the directory and reviewed files.

To adapt this to a real TypeScript function, [review the worker setup](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md#save-and-finish-one-request). Agree on storage, owner checks and dispatch before any app changes.
