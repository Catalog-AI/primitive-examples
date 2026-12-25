# Save a forecast from TanStack AI chat

A shop's stockout forecast can outlast its chat. These two server tools let chat
save an approved forecast and check it later. A separate worker process runs it.

| Tool | Handler call | Chat confirmation |
| --- | --- | --- |
| `save_forecast` | `POST` | Yes |
| `get_forecast_status` | `GET` | No |

Both accept only `{}`. The model cannot choose an owner, key, revision or input.
If you already have a job queue, use that instead.

**Already saved `route-demo-1`, or lost a reply?** Skip setup and go to
[Check a save](#check-a-save).

Want to try a lost reply first? [Download the example](../agent-job/README.md#download-the-example)
and check the same job over MCP before you start the worker.

## First run

Use Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. The app
and worker share one persistent disk. Running the web process on an ephemeral
filesystem can lose the queue.

This uses [TanStack AI’s test adapter](https://tanstack.com/ai/latest/docs/advanced/testing).
It scripts the model’s replies. The SDK handles the tool call, pauses for approval
and resumes with the returned interrupt ID. It runs locally without a provider
or API key.

Review [the server tools](tools.mts) and [the demo](demo.mts) first. From the
root of this repository, use an empty private directory outside your app. The
install downloads packages. Stop if a command fails.

```sh
project=$(mktemp -d "$HOME/chat-forecast.XXXXXXXX") &&
  cp examples/tanstack-ai-forecast/{tools,demo}.mts "$project" &&
  cd "$project" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --save-exact @tanstack/ai@1.16.0 zod@4.6.7 @primitivesystemsdev/first-worker@0.23.0 &&
  pwd -P
```

Save the path. From there, generate the worker once.

```sh
test ! -e forecast-worker && test ! -L forecast-worker &&
./node_modules/.bin/primitive-first-worker --init --forecast
```

Review `forecast.ts`, `sample.json` and `first-job/` inside `forecast-worker/`
before running them. Keep that directory out of Git. Skip the separate
`demo-1` exercise. Run every block below from the printed project path.

### See a denial

```sh
(cd ./forecast-worker && node ../demo.mts save)
```

Expect `{"status":"not_available"}` and exit code 1. The scripted chat confirms
the call, but the app has no approval on file. The queue stays empty. Continue
only if you saw this refusal.

### Approve and save

```sh
(cd ./forecast-worker && node ../demo.mts save --approve)
```

On a new worker, expect `{"status":"pending"}`. The request is saved, but
the worker hasn’t started. `--approve` simulates the app’s stored approval.
Close this terminal now.

## Check a save

Closed the terminal or missed the response? Once the save process has exited,
check from the same project root. Do not save again to find out.

```sh
(cd ./forecast-worker && node ../demo.mts status)
```

| Status | What to do |
| --- | --- |
| `pending` | Saved. Run the worker if no other worker has it. |
| `succeeded` | Done. The output includes `stockoutPercent`. |
| `not_available` | Check access and approval. A refusal does not tell you whether a job exists. |
| `unknown` | Stop. Keep the directory and original input bytes, then investigate. |

`unknown` also covers a key conflict. It does not tell you whether a save happened.

## Finish it in another process

After a `pending` read, finish just that ID if no other worker is processing it.

```sh
(cd ./forecast-worker &&
  node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json)
```

Then check from a new process:

```sh
(cd ./forecast-worker && node ../demo.mts status)
```

Expect `{"status":"succeeded","stockoutPercent":6.23}`. The same command works
after a restart. If the worker times out, wait for it to stop and check status
before deciding whether to run it again.

## Coming from the TanStack Intent guide

If you or your agent followed the `primitive-local-forecast` skill, you may already
have a `forecast-worker/` with `route-demo-1` saved. Keep it. Do not run `--init`
or `save` again.

Copy `tools.mts` and `demo.mts` beside that directory, make sure `@tanstack/ai`
and `zod` are installed at the versions above, then run only the status command.

```sh
(cd ./forecast-worker && node ../demo.mts status)
```

This demo uses the same key and bytes as the guide's `route-demo.mjs`, so either
one can check the other's save. You can also [check the same job with
the OpenAI Agents SDK](../openai-agents-forecast/README.md#already-using-another-example).

## Wire up your app

The server checks two decisions.

- **Chat confirmation** comes from `needsApproval`. The answer is sent by the
  client, so it does not prove who approved what.
- **App authorization** is a record your server writes. `save_forecast` requires
  it even when called directly.

First, add an approval route outside chat. Check the session and CSRF, show the
user the forecast settings, then store the following for that owner and revision.

- a unique key issued by your server
- the exact validated JSON bytes
- the approval

Never change the key or bytes for that revision. A changed forecast needs a new
revision, key and approval. One button can approve in the app and confirm in chat,
but wait for the app's approval to succeed before answering the chat prompt.

Create the tools for each authenticated chat request. This sketch assumes your app
supplies `shop` and `adapter`. Use the SDK to parse the request. Its client-supplied
IDs and history still need to match a conversation and pending approval that
belong to this user on your server.

```ts
import { chat, chatParamsFromRequest, toServerSentEventsResponse } from "@tanstack/ai";
import { createForecastTools } from "./tools.mts";

export async function POST(request: Request) {
  const session = await shop.getSession(request);
  if (!session) return new Response(null, { status: 401 });

  if (!(await shop.validCsrf(request, session))) return new Response(null, { status: 403 });
  const params = await chatParamsFromRequest(request);
  // Bind the thread, run and any resume to the same user and original approval.
  const revision = await shop.authorizedRevision(session.userId, params);
  if (!revision) return new Response(null, { status: 404 });

  const forecast = createForecastTools(async (action) => {
    // This runs on every lookup. Do not cache the session or record.
    const current = await shop.getSession(request);
    if (!current || current.userId !== session.userId) return null;
    if (action === "save" && !(await shop.validCsrf(request, current))) return null;

    const record = await shop.findForecast(current.userId, revision);
    if (!record) return null;
    return {
      owner: current.userId,
      key: record.key,
      input: record.input,
      saveApproved: record.saveApproved === true,
    };
  });

  const stream = chat({
    adapter,
    messages: params.messages,
    threadId: params.threadId,
    runId: params.runId,
    ...(params.parentRunId && { parentRunId: params.parentRunId }),
    ...(params.resume && { resume: params.resume }),
    tools: [forecast.save, forecast.status],
  });
  return toServerSentEventsResponse(stream);
}
```

`findForecast` must filter by both owner and revision, and return `null` when the
user can no longer read the forecast. The generated handler calls the resolver
again before returning a finished result.

An [approval pause](https://tanstack.com/ai/latest/docs/tools/tool-approval)
continues in a fresh request. Forward the SDK’s resume data. Recreate the
tools with a new session check for the same stored revision. Use header or
cookie checks that still work after the body has been read. If your framework
doesn’t handle thrown responses, catch the parser’s 400 response and return it.

For a new session that only checks an existing forecast, register one tool.

```ts
tools: [forecast.status]
```

Run the worker separately, using the stored key and exact bytes. Do not start it
from a tool. These tools do not retry or poll, and chat gets only a status and
percentage. If `save_forecast` returns `unknown`, use `get_forecast_status`.

Keep the generated directory together. The handler starts a short-lived Node
process beside the worker to save or read the job. It needs Node subprocesses
and access to the same local queue. It never runs the forecast itself.

Finished the sample and considering a serverless host? [Compare the same saved
answer and check a cost estimate](../bring-a-job/README.md#compare-a-forecast-saved-through-http)
before uploading anything.

If you type-check these files with `tsc`, enable `noEmit` and
`allowImportingTsExtensions` and include `ESNext` in `lib` for `Array.fromAsync`.
