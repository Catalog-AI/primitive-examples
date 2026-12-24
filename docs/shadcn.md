# Find a background worker with shadcn MCP

If your app already stores the approved input, [serve the report with `report-route.mjs`](../examples/own-function/INSTALL.md#serve-an-approved-report). If it must save input sent by the caller, [use the `requests.mts` handler](../examples/own-function/INSTALL.md#connect-your-app). The `report-worker` install includes both.

For a single install, [add the report directly from GitHub](../examples/own-function/README.md#install-the-report-in-an-existing-app). To let teammates and the [shadcn MCP server](https://ui.shadcn.com/docs/mcp) find the report worker and the AI SDK approval panel by description later, configure a project alias. The 1.1.0 alias below installs the same 16 report files as the direct install.

After a lost POST reply, use only GET for a job your server looks up. For input from the browser, [confirm the exact original bytes](../examples/own-function/README.md#lost-the-save-reply). You can also use [two worker routes in one app](../examples/own-function/INSTALL.md#add-a-second-job-without-replacing-the-first) and [continuous pickup](../examples/own-function/README.md#keep-a-worker-running-in-a-terminal).

## Let this project search both examples

Review the [catalog](https://github.com/primitivesystemsdev/examples/blob/4e164e83998948962394abbd6cc33561c92792ef/registry.json) and [registry release](https://github.com/primitivesystemsdev/examples/releases/tag/registry-v1.1.0). If the project owner wants to enable this search, open the app's existing `components.json`. Add this entry under `registries`. Keep the rest of the file and any other registries. The [alias](https://ui.shadcn.com/docs/registry/namespace) belongs to this project. If the name is taken, choose a different one and use it throughout.

A search can send the query to several configured registries, including GitHub. Use public search terms. Use the direct GitHub install above to leave the registry settings alone.

```json
{
  "registries": {
    "@primitive-systems": "https://github.com/primitivesystemsdev/examples/releases/download/registry-v1.1.0/{name}.json"
  }
}
```

[Release 1.0.0](https://github.com/primitivesystemsdev/examples/releases/tag/registry-v1.0.0) still works for the original sample. It lacks `report-route.mjs` and the new check. Changing an alias from 1.0.0 to 1.1.0 affects later installs. It does not upgrade files already in your app. Do not overwrite an existing `report-worker/`, other app files or SQLite stores.

## Search before installing

Open a new session with shadcn MCP and ask it to “Find a background worker in the configured registries. Show me the files before installing anything.” The tool call is `search_items_in_registries` with `{"query":"background worker"}`. Look for both names below. To search just this registry from the app root, use Node 24.24+ on 24.x and npm 11. The first call can download the CLI.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 search @primitive-systems --query "background worker"
```

- `@primitive-systems/report-worker` saves a request in SQLite, runs the report after the caller exits and serves a verified download to its owner.
- `@primitive-systems/ai-sdk-chat` adds an approval panel to an AI SDK 7 React app. Check its [required packages](https://github.com/primitivesystemsdev/examples/blob/4e164e83998948962394abbd6cc33561c92792ef/examples/ai-sdk-chat/README.md) first.

If the client can't see the registry, check that it opened the folder with the edited `components.json`. Try the CLI search there before changing any more settings.

## Try the report in three processes

Review the [16 source files](https://github.com/primitivesystemsdev/examples/blob/4e164e83998948962394abbd6cc33561c92792ef/registry.json) and [instructions](https://github.com/primitivesystemsdev/examples/blob/4e164e83998948962394abbd6cc33561c92792ef/examples/own-function/INSTALL.md) before installing. Use Node 24.24+ on 24.x, npm 11 and Bash or Zsh in the app root. The directory guard stops the install if the name is already taken.

```sh
mkdir -m 700 report-worker &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add @primitive-systems/report-worker --yes
```

If setup stops, inspect the directory before continuing. Review `report-worker/README.md` and the installed code. Before editing it, run the [approved-report check](../examples/own-function/README.md#install-the-report-in-an-existing-app) from the app root. It uses a private temporary directory and leaves your installed queues closed.

```sh
node report-worker/check-approved.mjs
```

To try the saved sample, run each command separately. You can close the terminal after the first step and finish in another one from the same app root.

```sh
node report-worker/report-demo.mjs request
node report-worker/report-demo.mjs work
node report-worker/report-demo.mjs download
```

Expect a 64-byte JSON report with a p95 of 260 ms. The sample calls the handler in process. It starts no server and needs no account. The worker needs the same private local disk as the app. Keep the generated SQLite file out of source control.

To stop including this registry in searches, remove just its entry from `components.json`. The installed files and saved requests stay on disk.
