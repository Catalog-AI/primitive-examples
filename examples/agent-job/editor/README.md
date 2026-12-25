# Did the forecast save before my chat closed?

You can check from VS Code or ask a coding agent to check. Both options
start the [local MCP client](../../mcp-tasks/check-status.ts) once and exit.
Neither needs a permanent MCP registration.

**Already tried the forecast?** Reopen the original `agent-forecast` folder,
the one with `check-status.ts` and `forecast-worker/`. Keep it private.
If you didn't finish approving the status check, use
[Recover](../WALKTHROUGH.md#recover). Don't repeat the save.

**First run?** [Download the example](../README.md#download-the-example),
review it and follow steps 1–3 of the README inside the ZIP. The demo uses
synthetic stock data, drops the save reply and lets you approve one job for
status checks. The two files below are optional and live outside the ZIP.

## Run a task in VS Code

1. Open just that folder in VS Code. Review the code before trusting it.
   Make sure your editor can find Node 24.24 or later on 24.x.
2. Review [tasks.json](tasks.json). Copy it to a new `.vscode/tasks.json`
   under the demo root. Leave any existing configuration alone.
3. Save or discard your edits first. From the Command Palette, choose
   **Tasks: Run Task** and then **Check saved forecast**.

The task starts Node directly. It doesn't run a shell, install dependencies
or start on folder open. You can also run `node check-status.ts` yourself
in the same folder without an editor or AI account.

## Ask a coding agent

[Review the skill](https://github.com/primitivesystemsdev/examples/blob/50581c336602835e333c9edf51891a6b6efbf11e/examples/agent-job/editor/check-forecast-job/SKILL.md)
before you add it. Work in the original demo folder. Skip installation
if `.agents/skills/check-forecast-job` already exists.

With GitHub CLI 2.94.0, install the reviewed revision for GitHub Copilot.

```sh
gh skill install primitivesystemsdev/examples examples/agent-job/editor/check-forecast-job \
  --pin 50581c336602835e333c9edf51891a6b6efbf11e --scope project --agent github-copilot
```

For Codex, replace `--agent github-copilot` with `--agent codex`. Choose
one. Both put the same file at `.agents/skills/check-forecast-job/SKILL.md`
and add source metadata. You can also copy the reviewed file there by hand
if your client reads project skills from `.agents/skills`.

Start a new session in that folder and try

> I lost the reply when I saved the forecast. Use check-forecast-job to
> run node check-status.ts once. Tell me just the status.

The skill describes how to check. It can't restrict an agent's other tools.
The local client returns only status, but an agent with shell or file access
could read the demo files. Use the manual task if you want to keep the
check local. Your AI client may send chat and tool output to its provider.

## What to do next

| Status | Meaning | Next step |
| --- | --- | --- |
| `pending` | The job was saved. It might be running. | In a fresh demo with no worker running, [finish the job once](../WALKTHROUGH.md#5-finish-the-job-separately), then check again. |
| `succeeded` | The worker saved the result. | The owner can [read the answer](../WALKTHROUGH.md#6-read-the-answer-with-a-new-agent). |
| `conflict` | The bytes or job definition differ from the saved job. | Stop. Keep the original files and investigate the mismatch. |
| `unknown` | The check couldn't verify approval or the request. The job may still exist. | Stop. [Check the original job](../WALKTHROUGH.md#recover). |

The last two statuses exit with code 1. VS Code may mark the task as failed.
If the check produced no valid status, stop and keep the queue intact.

To remove the shortcuts, delete only the files you added. To revoke the
demo's status approval, remove `forecast-worker/approved-id.txt`. The
saved job stays on disk.
