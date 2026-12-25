# Check a forecast after an OpenAI Agents SDK run ends

Say you approved a stock forecast and closed the chat. How do you find out
if it finished? Give a new agent a single read tool. It can look up the job
without the first agent’s conversation, checkpoint or tool call ID.

**Already saved a forecast or lost the reply?** Go to [Check the original job](#check-the-original-job).
Do not generate another worker.

[The TypeScript example](forecast.mts) uses the OpenAI Agents SDK with a
scripted model and tracing off. It needs no provider or API key. The SDK
pauses for approval, serializes the run and restores it with a fresh agent.
That happens in memory. Only the queued job needs to survive the process.

To read a forecast saved by a different SDK, [download the example](../agent-job/README.md#download-the-example).
TanStack AI saves the job and a fresh OpenAI agent reads the result.

## Set up

Use Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. The app
and worker must share a persistent local disk. If you already have a queue,
keep using it.

Starting from the root of this repository, review [forecast.mts](forecast.mts).
Create a private directory outside your app and install the packages there.
Save the printed path. Stop on any setup error.

```sh
project=$(mktemp -d "$HOME/agent-forecast.XXXXXXXX") &&
  cp examples/openai-agents-forecast/forecast.mts "$project" &&
  cd "$project" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --save-exact @openai/agents@0.25.0 zod@4.6.7 @primitivesystemsdev/first-worker@0.23.0 &&
  pwd -P
```

Run each remaining block from that directory.

```sh
test ! -e forecast-worker && test ! -L forecast-worker &&
./node_modules/.bin/primitive-first-worker --init --forecast
```

Read `forecast.ts`, `sample.json` and `first-job/` in `forecast-worker/`
before running them. Keep that folder out of Git. Skip the separate
`demo-1` exercise.

## See the approval pause

```sh
(cd ./forecast-worker && node ../forecast.mts save)
```

Expect `{"status":"approval_required"}` and exit code 1. No job was saved.
Only continue if you saw that response and want to save this sample.

```sh
(cd ./forecast-worker && node ../forecast.mts save --approve-save)
```

This starts a new run, pauses it and restores the checkpoint. The flag
simulates approval in the app and confirms that one SDK call. Expect
`{"status":"pending"}`. The save agent has exited. Close the terminal.

## Check the original job

Open the saved project directory in a new terminal. This command starts
an agent with only `check_forecast`. It calls the local handler once with GET.

```sh
(cd ./forecast-worker && node ../forecast.mts read)
```

| Reply | Next step |
| --- | --- |
| `succeeded` | Read the percentage and stop. |
| `pending` | The job was saved. Continue if no worker is processing it. |
| `not_found` | Stop and check access. This can also mean permission was denied. |
| `conflict`, `unknown` or any error | Keep the original directory and bytes. Investigate before doing anything else. |

A separate process does the calculation. Run this only after a pending read.

```sh
(cd ./forecast-worker &&
  node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json)
```

If it times out, wait for it to stop, then check before deciding whether to
run it again. After it finishes, check with a new agent.

```sh
(cd ./forecast-worker && node ../forecast.mts read)
```

Expect `{"status":"succeeded","result":{"stockoutPercent":6.23}}` for the sample.

### Already using another example?

The [TanStack AI walkthrough](../tanstack-ai-forecast/README.md) and
[packaged Intent exercise](../first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent)
use the same `route-demo-1` and exact bytes. If you already have that job,
keep the directory. To try the status agent, put `forecast.mts` beside
`forecast-worker/` and use the SDK and Zod versions above. Skip setup and save.
Or check the original job without installing an agent at all.

```sh
(cd ./forecast-worker && node route-demo.mjs read)
```

That prints the HTTP status and raw sample counts. The agent only gets the
status and calculated percentage. This shortcut is for the synthetic demo.

## Connect your own app

Use the server’s authenticated user and one immutable forecast revision.
The model supplies an empty object. The demo uses one fixed key for a private
sample. Never reuse that key across users or revisions.

```ts
import { forecastTools } from "./forecast.mts";

const tools = forecastTools({
  owner: session.userId,
  resolve: (action) => loadCurrentForecastGrant(request, revision, action),
});
```

Your `loadCurrentForecastGrant` has to do three things on every call.

1. Check the session and permission for this revision. Return `null` if either
   fails. The handler checks again before returning a finished result.
2. For `save`, verify CSRF and check the app’s own approval for this user
   and revision. SDK approval only resumes the tool call.
3. Return `{ owner, key, input, saveApproved }` with the current owner, the
   server’s unique key for this revision and the exact validated JSON bytes.
   Changing the input requires a fresh key and approval.

Keep pending SDK checkpoints private on the server. Authenticate the approver,
match the pending call, owner and revision and check CSRF before calling
`state.approve()`. Never accept serialized state from the browser.

Give a status agent only `tools.check`. Run the worker separately. The local
handler needs Node subprocesses and the same durable directory. If you use a
real model, it receives tool output. Display the validated result from the
tool to the user.

For a serverless app with temporary disk, [compare the saved answer and check
a hosted estimate](../bring-a-job/README.md#compare-a-forecast-saved-through-http)
before uploading anything.
