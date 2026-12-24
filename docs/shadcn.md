# Find a background worker with shadcn MCP

For a single install, [add the report directly from GitHub](../examples/own-function/README.md#install-the-report-in-an-existing-app). To let teammates and the [shadcn MCP server](https://ui.shadcn.com/docs/mcp) find both examples by description later, configure a project alias.

Use the direct install for [checking a lost reply](../examples/own-function/README.md#lost-the-save-reply), [two worker routes in one app](../examples/own-function/INSTALL.md#add-a-second-job-without-replacing-the-first) or [continuous pickup](../examples/own-function/README.md#keep-a-worker-running-in-a-terminal). The alias below installs the original 1.0.0 release.

## Let this project search both examples

Review the [catalog](https://github.com/primitivesystemsdev/examples/blob/d68a9359ea761b5bf7f2d790d9453c328c61e644/registry.json) and [registry release](https://github.com/primitivesystemsdev/examples/releases/tag/registry-v1.0.0). If the project owner wants to enable this search, open the app's existing `components.json`. Add this entry under `registries`. Keep the rest of the file and any other registries. The [alias](https://ui.shadcn.com/docs/registry/namespace) belongs to this project. If the name is taken, choose a different one and use it throughout.

A search can send the query to several configured registries, including GitHub. Use public search terms. Use the direct GitHub install above to leave the registry settings alone.

```json
{
  "registries": {
    "@primitive-systems": "https://github.com/primitivesystemsdev/examples/releases/download/registry-v1.0.0/{name}.json"
  }
}
```

## Search before installing

In an editor running shadcn MCP, start a new session and call `search_items_in_registries` with `{"query":"background worker"}`. Look for both names below. To search just this registry from the app root, use Node 24.20+ on 24.x and npm 11. The first call can download the CLI.

```sh
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 search @primitive-systems --query "background worker"
```

- `@primitive-systems/report-worker` saves a request in SQLite, runs the report after the caller exits and serves a verified download to its owner.
- `@primitive-systems/ai-sdk-chat` adds an approval panel to an AI SDK 7 React app. Check its [required packages](https://github.com/primitivesystemsdev/examples/blob/d68a9359ea761b5bf7f2d790d9453c328c61e644/examples/ai-sdk-chat/README.md) first.

If the client can't see the registry, check that it opened the folder with the edited `components.json`. Try the CLI search there before changing any more settings.

## Try the report in three processes

Review the [13 source files](https://github.com/primitivesystemsdev/examples/blob/d68a9359ea761b5bf7f2d790d9453c328c61e644/registry.json) and [instructions](https://github.com/primitivesystemsdev/examples/blob/d68a9359ea761b5bf7f2d790d9453c328c61e644/examples/own-function/INSTALL.md) before installing. Use Bash or Zsh in the app root. The directory guard stops the install if the name is already taken.

```sh
mkdir -m 700 report-worker &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add @primitive-systems/report-worker --yes
```

If setup stops, inspect the directory before continuing. Review `report-worker/README.md` and the installed code. Run each command separately. You can close the terminal after the first step and finish in another one from the same app root.

```sh
node report-worker/report-demo.mjs request
node report-worker/report-demo.mjs work
node report-worker/report-demo.mjs download
```

Expect a 64-byte JSON report with a p95 of 260 ms. The sample calls the handler in process. It starts no server and needs no account. The worker needs the same private local disk as the app. Keep the generated SQLite file out of source control.

To stop including this registry in searches, remove just its entry from `components.json`. The installed files and saved requests stay on disk.
