# Find a background worker with shadcn MCP

If your app already stores the approved input, [serve the report with `report-route.mjs`](../examples/own-function/INSTALL.md#serve-an-approved-report). If it must save input sent by the caller, [use the `requests.mts` handler](../examples/own-function/INSTALL.md#connect-your-app). The `report-worker` install includes both.

To try the report outside an app, [download the worker and its sample](../examples/own-function/quick-report.md). The ZIP uses the same file layout. Keep its sample queue separate from your app.

[Search both examples on GitHub](#search-github-without-changing-the-project) before you change project settings. For repeat use, [save a project alias](#let-this-project-search-both-examples). Both routes install the same files.

After a lost POST reply, use only GET with `report-route.mjs`, which checks the input snapshot stored on your server. With `requests.mts`, the browser supplies the input, so [confirm the exact original bytes](../examples/own-function/README.md#lost-the-save-reply). For the installed sample, [run `confirm`](#try-the-report-in-three-processes). You can also use [two worker routes in one app](../examples/own-function/INSTALL.md#add-a-second-job-without-replacing-the-first) and [continuous pickup](../examples/own-function/README.md#keep-a-worker-running-in-a-terminal).

## Search GitHub without changing the project

Already using the [shadcn MCP server](https://ui.shadcn.com/docs/mcp)? Ask it to look in the [GitHub registry](https://ui.shadcn.com/docs/registry/github) directly. This also works before you add a project alias.

> Find “background worker” with `search_items_in_registries`. Set `registries` to `["primitivesystemsdev/examples#5eb15900db0d14980766a952b66b09d19c23de8a"]`. Compare `report-worker` and `ai-sdk-chat`. Tell me what each adds and how many files to expect. Use `view_items_in_registries` with the full names and commit from the search. Stop before installing anything.

For the same search from a terminal, review [shadcn 4.24.1](https://www.npmjs.com/package/shadcn/v/4.24.1) first. From a TypeScript project with shadcn set up, run this with Node 24.24+ on 24.x and npm 11.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 search 'primitivesystemsdev/examples#5eb15900db0d14980766a952b66b09d19c23de8a' -q 'background worker'
```

| Item | What you get | Try it |
| --- | --- | --- |
| `report-worker` | 16 files under `report-worker/`. Save a request, close the terminal and finish the calculation in a second process. | [Install the worker](../examples/own-function/README.md#install-the-report-in-an-existing-app) |
| `ai-sdk-chat` | 8 files under `inventory-chat/`. Review an AI SDK 7 tool request before starting a stock forecast. | [Add the approval panel](../examples/ai-sdk-chat/README.md) |

The MCP summary gives you the counts. To inspect the file paths, targets and contents before installing the report, run this in the same terminal.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 view 'primitivesystemsdev/examples/report-worker#5eb15900db0d14980766a952b66b09d19c23de8a'
```

In a fresh project, an MCP search without a registry can miss both items. Pass the repository again for a one-off lookup. To keep it available to the team, use the alias below. `registry add` expects a namespace or a namespace paired with a URL.

## Let this project search both examples

Review the [catalog](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/registry.json) and [registry release](https://github.com/primitivesystemsdev/examples/releases/tag/registry-v1.2.0). Adding a [registry alias](https://ui.shadcn.com/docs/registry/namespace) changes `components.json`. Searches can send your query to several configured registries, including GitHub. Use public search terms.

With permission, open the TypeScript app root that contains `components.json` and `tsconfig.json`. Check that `@primitive-systems` is free. If it's taken, leave the existing entry alone and use the direct install above. Use Bash or Zsh with Node 24.24+ on 24.x and npm 11. npm can download the CLI.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 registry add '@primitive-systems=https://github.com/primitivesystemsdev/examples/releases/download/registry-v1.2.0/{name}.json'
```

Check the diff. You should see the new entry under `registries` and keep your existing settings. Restart shadcn MCP to pick up the change.

Already have 1.0.0 or 1.1.0? Changing an alias only affects future installs. Leave existing files and queues in place. To try 1.2.0, use another project.

## Search before installing

Open a new session with shadcn MCP and ask it to “Find a background worker in the configured registries. Show me the files before installing anything.” The tool call is `search_items_in_registries` with `{"query":"background worker"}`. Look for both names below. To search just this registry, run the following from your app root.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 search @primitive-systems --query "background worker"
```

- `@primitive-systems/report-worker` saves a request in SQLite, runs the report after the caller exits and serves a verified download to its owner.
- `@primitive-systems/ai-sdk-chat` adds an approval panel to an AI SDK 7 React app. Check its [required packages](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/examples/ai-sdk-chat/README.md) first.

If the client can't see the registry, check that it opened the folder with the edited `components.json`. Try the CLI search there before changing any more settings.

## Try the report in three processes

Review the [16 source files](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/registry.json) and [instructions](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/examples/own-function/INSTALL.md) before installing. The directory guard stops the install if the name is already taken.

```sh
mkdir -m 700 report-worker &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add @primitive-systems/report-worker --yes
```

If setup stops, inspect the directory before continuing. Review `report-worker/README.md` and the installed code. Before editing it, run the [approved-report check](../examples/own-function/README.md#install-the-report-in-an-existing-app) from the app root. It uses a private temporary directory and leaves your installed queues closed.

```sh
node report-worker/check-approved.mjs
```

Run the sample one command at a time. You can close the terminal after the first command and finish in another one from the same app root.

```sh
node report-worker/report-demo.mjs request
```

If you missed the reply, **skip `request`**. In 1.2.0, check the original queue with the same `sample.json` bytes.

```sh
node report-worker/report-demo.mjs confirm
```

This only reads the saved job. If the check fails, stop and check the original app, database and input. Releases 1.0.0 and 1.1.0 lack the sample's `confirm` command. If you lose a reply on either version, keep the original queue and stop before submitting again.

If the report is pending, run the worker once. Skip this step if it's finished.

```sh
node report-worker/report-demo.mjs work
```

Once it's finished, download the result.

```sh
node report-worker/report-demo.mjs download
```

Expect a 64-byte JSON report with a p95 of 260 ms. The sample calls the handler in process. It starts no server and needs no account. The worker needs the same private local disk as the app. Keep the generated SQLite file out of source control.

To stop including this registry in searches, remove just its entry from `components.json`. The installed files and saved requests stay on disk.
