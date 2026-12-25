# Read a Strands tool result after the Node process exits

Using Strands in Python? [Check a stock forecast in a later session](../../strands-forecast/README.md).

A Strands [background task](https://github.com/strands-agents/harness-sdk/blob/d6fa718a53526f8ee96624f2cd4eaabf3c7b6ec1/site/src/content/docs/user-guide/sdk/tools/background-tasks.mdx#L447-L459)
that was still running when saved comes back as failed on restore. For a
report that must finish after the host exits, save a job and return its ID.
Here each command starts a new process. Only the worker runs the calculation.

This tiny latency report is for practice. Keep quick calculations inline.
Use a private, persistent disk on one machine. The demo calls Strands tools
directly with `invoke({})`. It needs no model, API key or hosted account.

## Try it

From the repository root in Bash or Zsh, use npm 11 and Node 24.24+ on
24.x or 26.15.1+ on 26.x. Setup downloads packages into a fresh directory.

```sh
demo=$(mktemp -d "$HOME/strands-report.XXXXXX") &&
  cp examples/own-function/strands/{request,tools}.mts "$demo/" &&
  cp examples/own-function/{src/report.ts,sample.json} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --ignore-scripts --save-exact --no-audit --no-fund \
    @strands-agents/sdk@1.30.0 zod@4.6.7 @opentelemetry/api@1.10.0 \
    @modelcontextprotocol/client@2.6.0 @primitivesystemsdev/first-worker@0.11.0 &&
  ./node_modules/.bin/primitive-first-worker --init --from './report.ts#buildReport' --separate-state &&
  node first-job/worker.mjs prepare-state &&
  pwd
```

Run `prepare-state` only once for a new queue. Review the files and keep
the printed ID with the request before approving anything.

```sh
cat report.ts sample.json first-job/job.json
id=$(env -i PATH="$PATH" node tools.mts review) && printf '%s\n' "$id"
```

Only if you approve saving those exact bytes, run the following. The first
command discards its reply to simulate a lost receipt. A fresh process
checks the original ID without saving again. Expect `pending`.

```sh
env -i PATH="$PATH" node tools.mts save "$id" >/dev/null
env -i PATH="$PATH" node tools.mts check "$id"
```

Continue only if the check returned `pending` and you approve running the
report. Run one worker for that ID, then read again. Expect `succeeded`,
`p95Ms: 260` and a summary of one completed job with none pending.

```sh
env -i PATH="$PATH" node first-job/worker.mjs work-next --id "$id" &&
  env -i PATH="$PATH" node tools.mts check "$id" &&
  node first-job/worker.mjs summary
```

## In your app

Call `reportTools(owner, key)` after checking access. Use a stable owner
from your authentication layer and a key your app saves before submission.
The ID covers both, the exact input and the job definition with its source
digest. It grants no permission. Only construct `submit(approvedId)` after
your host verifies an approval for this request. On later turns, verify
the same ID and give the agent just `check`. Both tools reject arguments.

After a lost save reply, use `check` with the original ID and files.
`readJobStatusChecked(id, input)` opens the queue read-only and matches
the input bytes and job definition before returning a receipt. Only a
matching success allows the tool to read the verified result.

- `unknown` can mean a missing ID or an unreadable queue. It cannot rule
  out a save. Check the original state and approval before any retry.
- `conflict` means different work owns this ID. Stop and investigate.
- `not_started` means the client rejected this call before starting it.
  `unavailable` means the result could not be read or verified.

Keep the entire `first-job/state/` directory and reviewed application files
together. A missing disk cannot be recovered by initializing a new queue.
Keep work safe to repeat after a crash. This restores the job result only.
Conversation history and authorization belong to your app.
