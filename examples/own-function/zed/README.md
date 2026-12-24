# Run a saved invoice from the active file in Zed

Keep one set of [Zed tasks](https://zed.dev/docs/tasks) for a monorepo.
Open `apps/web/invoice-worker/report.mts` to select its queue even when
`apps/docs` has a request with the same ID.

Use a trusted worktree in its own Zed window. If you rely on Zed importing
`.vscode/tasks.json`, stick with those tasks. A local `.zed/tasks.json`
takes precedence.

Use Node 24.24.0+ on 24.x or 26.15.1+ on 26.x with npm 11. Run this in
an app directory such as `apps/web` to create a fresh `invoice-worker/`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.9.0 --init --example
```

Review `report.mts`, `sample.json`, `first-job/job.json` and the worker before
running a task. Use synthetic data. Preview and Run saved execute the report
with your permissions.

1. At the root you open in Zed, copy [invoice.mjs](invoice.mjs) and
   [tasks.json](tasks.json) into `.zed/`. Review both files first. Keep any
   existing files. If you have tasks already, merge the entries into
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
| Count saved | Counts all pending and completed requests in this folder without running any jobs. |

Use one worker at a time. If Run saved stops after an edit, restore the
original files, including whitespace in `sample.json`. The worker checks the
entry file digest before calculation. Keep imports unchanged too.
For a different input, choose a fresh ID in `.zed/invoice.mjs` first.
For a different function, follow the generated `first-job/README.md`.

## Find the worker skill in Zed

You can run every task without an agent. To add the Node guide, start at the
root you opened in Zed, one level above `apps/`. Follow the
[skills-v1.11.0 ZIP instructions](https://github.com/primitivesystemsdev/examples/blob/e31b22f306c205d4ee3768a3e0f5f58274a8ce9f/docs/offline-skills.md#choose-one-guide)
for `first-node-csv-worker`. Keep `SKILL.md` and `LICENSE` together in
`.agents/skills/first-node-csv-worker/`. Zed won't find a copy under
`apps/web/` when you open the whole repo.

In [Zed's Skills settings](https://zed.dev/docs/ai/skills), select your
project under **AI → Skills** and open the guide. Only trusted worktrees load
project skills. For SSH, WSL or a dev container, use the remote worktree.

After Save, type `/` in the message editor and select `first-node-csv-worker`.
Review any permission prompt. Try asking “In `apps/web/invoice-worker`, how
many jobs are pending? Check `zed-invoice` by ID. Leave the queue unchanged.”

To check the answer yourself, spawn **Invoice Count saved** from that report.
With only this invoice, expect `{"pending":1,"completed":0}` after Save and
`{"pending":0,"completed":1}` after Run saved. Counts can't identify a job
or tell you whether it's running. If counting fails, the counts are unknown.

If you generated the worker with 0.8.1 or earlier, keep the original files
and queue. Skip Count saved. Run `node first-job/worker.mjs status zed-invoice`
from that `invoice-worker/` directory to check the saved ID.
