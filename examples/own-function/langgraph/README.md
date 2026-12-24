# Resume a LangGraph.js tool after a lost reply

Keep fast tools inline. When a report can outlast an agent turn, let the graph
save the inputs, pause and pick up the result later. Here the report is tiny so
you can see every step. No model, API key or server is needed.

Use one trusted user and one private, persistent disk. From the repository root
in Bash or Zsh, use Node 24.24+ on 24.x or 26.15.1+ on 26.x
and npm 11. This creates a fresh directory.

```sh
demo=$(mktemp -d "$HOME/latency-graph.XXXXXX") &&
  cp examples/own-function/langgraph/{report,demo,check}.mjs "$demo/" &&
  cp examples/own-function/{src/report.ts,sample.json} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --ignore-scripts --save-exact --no-audit --no-fund \
    @langchain/langgraph@1.8.2 @langchain/core@1.5.7 zod@4.6.7 @primitivesystemsdev/first-worker@0.11.0 &&
  ./node_modules/.bin/primitive-first-worker --init --from './report.ts#buildReport' &&
  pwd
```

Review `first-job/job.json`, `report.ts` and `sample.json`. Save the printed path.
Start the graph with a clean environment to leave tracing settings behind.

```sh
env -i PATH="$PATH" node demo.mjs
```

1. Type `approve` to save `latency-1`. Any other answer stops before saving.
   The demo records the exact input in `latency-1.input.json`, submits once and
   deliberately drops the successful reply.
2. Type `check`. This reads the queue with the original ID and bytes and finds
   one pending request. It never saves. Leave this terminal open.
3. In a second terminal, change to the printed directory. Only if you approve
   running the reviewed report, run these commands once.

```sh
node first-job/worker.mjs summary &&
  node first-job/worker.mjs work-next --id latency-1 &&
  node first-job/worker.mjs summary
```

Expect one pending job before and one completed job after. Back in the first
terminal, type `check` again. Look for `latency-1` and `p95Ms: 260`. Now run the
checks, then count the jobs once more.

```sh
env -i PATH="$PATH" node check.mjs &&
  node first-job/worker.mjs summary
```

`check.mjs` recovers the real result on a fresh thread from the recorded bytes,
without a submit. It also confirms that an extra newline causes a conflict.
Scripted replies cover a refused approval, a missing queue, and a conflict after
a lost reply or a pending result. The summary should still show one completed job.

## What survives

[Resuming an interrupt](https://docs.langchain.com/oss/javascript/langgraph/interrupts)
restarts that node, so only the decision runs there. A separate node makes the
one approved submit. Every later check calls `readJobStatusChecked` with the
original ID and bytes, and the graph reads a result only after they match.
Only the separate worker runs the calculation.

`MemorySaver` keeps the graph thread in this process. If it exits, rerun
`demo.mjs` in the same directory. It finds `latency-1.input.json`, starts a new
thread and offers only `check`. It uses the recorded bytes even if `sample.json`
has changed. To try this, press Enter at a `check` prompt and run the demo again.

## When a check stops

Press Enter to stop voluntarily. If the demo encounters one of the following
problems, it exits with code 1.

- `not_started` means the demo could not record this attempt or the client
  could not start it. Another process may already have recorded an attempt.
  Check the original directory and input record before taking any action.
- `conflict` means the saved input or job definition differs. Leave that job
  alone and find out which request owns the ID.
- `unavailable` means the request could not be confirmed or its result could not
  be read. The ID or queue may be missing or unreadable. This does not prove that
  nothing was saved. Check the directory and restore the original queue, then
  rerun the demo.
- `mismatch` means the receipt had another ID or an unexpected status. No result
  was read.

The demo stops without submitting again. If you decide to start over, treat it as a new
request with a new ID, a new input record and a new approval. The old job may
still run, so settle that first if running both would matter.

## Bind the approval

The graph pauses with the ID and the input's SHA-256. The answer must return both
values with `approve`, or nothing is saved. That catches an answer meant for
other input. Your app still needs to verify the person who answered.

- Before showing the prompt, store the ID, exact input bytes, digest, owner,
  thread and queue. Show the approver the input and the reviewed job.
- When the answer arrives, authenticate the approver and compare it with that
  stored record. Rebuild the graph from the stored bytes. Don't trust an ID,
  digest or input just because the browser sent it.
- Mark the approval as used in durable storage before submitting, and let only
  one process do so. The demo uses an exclusive file create. The graph's own
  guard lasts only as long as the process, and a durable checkpointer can run an
  interrupted node again.
- If the approval is already used, start at `uncertain` and check. Don't submit.

Keep the queue and input records private, and authorize every check in a shared
app. Keep the calculation safe to repeat, since a worker can crash before saving
its result.
