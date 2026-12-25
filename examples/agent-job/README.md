# Did the background job finish after I closed the chat?

Try one stock forecast across three processes. TanStack AI asks for approval
and saves a request. You deliberately drop the reply. A local MCP client checks
that the job is pending. After you run the worker, a new OpenAI Agents SDK run
reads the result. Neither SDK needs a provider key.

The [walkthrough](WALKTHROUGH.md) uses a private folder with a fresh worker
and a lockfile. No account is needed. Use synthetic data. The app and worker
need to share one persistent local disk.

Using Genkit? [Try an interrupt with a local job](../genkit-approved-forecast/README.md). If that job may already be saved, [check it in its original folder](../genkit-approved-forecast/README.md#check-the-original-job) and skip the download.

## Download the example

You can try the [127 KiB ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/agent-forecast-723c8efe) without cloning this repository.
It includes the worker, source files and a lockfile. It has no saved jobs.
If you already tried it, stay in the original directory and
[check what saved](WALKTHROUGH.md#recover).

Use Bash or Zsh with Node 24.24+ on 24.x, npm 11, curl, shasum and unzip.
Start outside your app. This downloads and checks the archive in a new private
folder. Your shell stays where it is.

```sh
(
  set -eu
  umask 077
  output=$(mktemp -d "$HOME/agent-example.XXXXXXXX")
  cd "$output"
  curl -qfsSL --proto '=https' --proto-redir '=https' \
    'https://github.com/primitivesystemsdev/examples/releases/download/agent-forecast-723c8efe/agent-forecast.zip' \
    -o agent-forecast.zip
  printf '%s  agent-forecast.zip\n' fd5926b6d53fcd3ddfe8767530197695f40ae4d34136aa52cce96a05140f77ca | shasum -a 256 -c -
  unzip -qn agent-forecast.zip
  cd agent-forecast
  pwd -P
)
```

Expect `agent-forecast.zip: OK` and a path. Stop on any error. Open the printed
directory and review the files before following its README. Only the dependency
install needs the network after this step.

## Check from your editor

After step 3 of the walkthrough, [run a VS Code task or add a project skill](editor/README.md)
to check the saved job. Both use the same local MCP client.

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
