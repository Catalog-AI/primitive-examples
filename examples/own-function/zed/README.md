# Run a saved invoice from the active file in Zed

Keep one set of [Zed tasks](https://zed.dev/docs/tasks) for a monorepo.
Open `apps/web/invoice-worker/report.mts` to select its queue even when
`apps/docs` has a request with the same ID.

Use a trusted worktree in its own Zed window. If you rely on Zed importing
`.vscode/tasks.json`, stick with those tasks. A local `.zed/tasks.json`
takes precedence.

With Node 24.20+ on the 24.x line, run this in the app directory where you
want a new `invoice-worker/` folder.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --example
```

Review `report.mts`, `sample.json`, `first-job/job.json` and the worker before
running anything. Use synthetic data. Preview and Run saved execute the report
with your permissions.

1. At the root you open in Zed, copy [invoice.mjs](invoice.mjs) and
   [tasks.json](tasks.json) into `.zed/`. Review both files first. Keep any
   existing files. If you have tasks already, merge the four entries into
   the array. Stop if `.zed/invoice.mjs` is taken.
2. Open the generated `invoice-worker/report.mts` directly, without symlinks.
   Save your files to disk.
   Choose **task: spawn** and type **Invoice**. Check the relative folder
   in the label. Hover over a shortened label for the full text.
   After changing apps or worktrees, choose a fresh task. [Rerun keeps the
   previous file and folder](https://zed.dev/docs/tasks#more-task-rerun-control).
3. Check the full folder printed by Preview. Spawn each step from the same
   report. You can close Zed after Save, reopen the report and pick up at
   Run saved.

| Task | What to expect |
| --- | --- |
| Preview | `{"count":3,"total":250}` in cents. Nothing is queued. |
| Save | `zed-invoice` is pending in that folder's `first-job/requests.sqlite`. |
| Run saved | Checks the saved ID, input bytes and job definition, then finishes only that request. Look for `succeeded`. |
| Read saved | Prints the original result without executing the report. |

Use one worker at a time. If Run saved stops after an edit, restore the
original files, including whitespace in `sample.json`. The worker checks the
entry file digest before calculation. Keep imports unchanged too.
For a different input, choose a fresh ID in `.zed/invoice.mjs` first.
For a different function, follow the generated `first-job/README.md`.
