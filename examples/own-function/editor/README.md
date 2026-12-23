# Run one saved job from your editor

Use the same [tasks.json](tasks.json) in VS Code or Neovim with
[Overseer](https://github.com/stevearc/overseer.nvim). The tasks run only
when selected. You can close the editor after saving a request, reopen it
and finish that ID without taking an older job.

Use macOS or Linux with `sh`, Node 24.20+ on 24.x and npm 11.
Work in a trusted, private folder with synthetic data. Stop any automatic
worker for this demo queue and reserve the ID `editor-demo`.

## Choose a function

From an empty folder, generate a report that totals three invoice amounts in cents.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --example &&
cd invoice-worker
```

Already have a pure function? Start in its app directory instead, with a
`sample.json` it accepts. For the [latency report](../src/report.ts), run this
once from a fresh copy of `examples/own-function`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.0 --init --from './src/report.ts#buildReport'
```

## Add four local tasks

Run this in the folder containing `first-job/` and `sample.json`. If `.vscode`
already exists the command stops. In that case, save the file as
`.vscode/tasks.json` if absent. Otherwise, merge the four entries into
your `tasks` array after checking for duplicate labels.

```sh
mkdir .vscode &&
curl -qfsS https://raw.githubusercontent.com/primitivesystemsdev/examples/main/examples/own-function/editor/tasks.json -o .vscode/tasks.json
```

Review the file, `first-job/job.json` and your code before running a task.
Open **this folder** in VS Code and choose **Tasks: Run Task**. The tasks also
appear in the Agents run menu where supported. In Neovim, start in the same
folder and use `:OverseerRun primitive-preview`. Replace the task name for
later steps. Use `:OverseerOpen` to see the output.

| Task | What to check |
| --- | --- |
| `primitive-preview` | Runs your function with your permissions. The invoice returns `{"count":3,"total":250}` without saving a request. |
| `primitive-save` | Saves `sample.json` as `editor-demo`. Once you see `pending`, close and reopen the editor. |
| `primitive-run-saved` | Checks that ID and the original bytes, then runs only that request. Look for `succeeded`. |
| `primitive-read-saved` | Reads the stored answer. The invoice matches the preview. The latency report gives `p95Ms` of 260 and `overBudget` of 2. |

Pickup needs an existing request. It replays the same ID to compare the
input before running `work-next --id`.
If the file changed, restore the exact bytes, including whitespace. Repeating
the same tasks returns the saved result. To try different input, use a new
ID consistently across the tasks. If you edit the function, finish pending
work first and [create a separate queue](../README.md). A crash can lead to
another attempt, so keep external effects out of the calculation.
