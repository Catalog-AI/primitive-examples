# Did the background job finish after I closed the chat?

Try one stock forecast across three processes. TanStack AI asks for approval
and saves a request. You deliberately drop the reply. A local MCP client checks
that the job is pending. After you run the worker, a new OpenAI Agents SDK run
reads the result. Neither SDK needs a provider key.

The [walkthrough](WALKTHROUGH.md) uses a private folder with a fresh worker
and a lockfile. No account is needed. Use synthetic data. The app and worker
need to share one persistent local disk.

## Build the ZIP from a checkout

Use Bash or Zsh, Python 3.11+, Node 24.24+ on 24.x and npm 11.
Review [the builder](bundle.py), [the dependency versions](package.json)
and [the worker generator](../first-worker.mjs). From the repository root,
run

```sh
(
  set -eu
  umask 077
  output=$(mktemp -d "$HOME/agent-example.XXXXXXXX")
  python3 -IB examples/agent-job/bundle.py "$output/agent-forecast.zip"
  cd "$output"
  unzip -qn agent-forecast.zip
  cd agent-forecast
  pwd -P
)
```

The build prints the ZIP’s SHA-256 and the path to the unpacked example.
Open that directory and follow its README. Installation downloads the
dependencies. After that you can run the walkthrough offline.

The ZIP includes [the chat tools](../tanstack-ai-forecast/tools.mts),
[the read agent](../openai-agents-forecast/forecast.mts), [the status
server](../mcp-tasks/status.ts) and a new worker. It contains no queue or
approval files. If you already tried this, use the original directory and
[check the job you saved](WALKTHROUGH.md#recover).

## Check the build

```sh
(cd examples/agent-job && python3 -B -m unittest test_bundle)
```

The [tests](test_bundle.py) build twice, check the file list and exercise
the refusal to replace an existing ZIP.
