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
    @langchain/langgraph@1.8.2 @langchain/core@1.5.7 zod@4.6.7 @primitivesystemsdev/first-worker@0.10.0 &&
  ./node_modules/.bin/primitive-first-worker --init --from './report.ts#buildReport' &&
  pwd
```

Review `first-job/job.json`, `report.ts` and `sample.json`. Save the printed path.
Start the graph with a clean environment to leave tracing settings behind.

```sh
env -i PATH="$PATH" node demo.mjs
```

1. Type `approve` to save `latency-1`. Any other answer stops before saving.
   The demo deliberately drops the first successful reply.
2. Type `retry`. The same ID and exact JSON bytes recover one pending request.
   Leave this terminal open. Stopping now leaves the request saved.
3. In a second terminal, change to the printed directory. Only if you approve
   running the reviewed report, run these commands once.

```sh
node first-job/worker.mjs summary &&
  node first-job/worker.mjs work-next --id latency-1 &&
  node first-job/worker.mjs summary
```

Expect one pending job before and one completed job after. Back in the first
terminal, type `check`. Look for `latency-1` and `p95Ms: 260`. Now test recovery
in a new process, including a retry with an extra newline that must conflict.

```sh
env -i PATH="$PATH" node check.mjs
```

## What survives

[Resuming an interrupt](https://docs.langchain.com/oss/javascript/langgraph/interrupts)
restarts that node. Only the decision runs there. The next node saves the
approved request or repeats that save on an explicit retry. A status lookup
alone cannot prove which input was saved. Once the original bytes are confirmed,
`check` only reads from that same queue. An unavailable queue stops the graph.
Only the separate worker runs the calculation.

`MemorySaver` keeps the graph thread in this process. If it exits, rerun
`demo.mjs` in the same directory with unchanged files and approve the same
request again. The SQLite queue survives, so a completed report skips the worker
step. If the queue is missing or was replaced, stop and restore the original
before retrying. A new queue can accept the same ID again.
Use a new ID for new input, authorize
each caller in a shared app, and keep the calculation safe to repeat if a worker
crashes before saving its result.
