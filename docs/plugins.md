# Use Primitive Systems from a coding agent

[Choose a worker skill for your project](https://primitivesystemsdev.github.io/examples/skills/). Get the GitHub CLI commands for Codex, Claude Code, GitHub Copilot, Cursor, OpenCode, Amp, Kiro CLI, Junie, Devin Local (Windsurf), Cline or Gemini CLI. You can also [build the page offline](../worker-pilot/skills/README.md#run-the-page-locally).

**Using TanStack Intent?** [Read the packaged forecast skill](https://tanstack.com/intent/registry/%40primitivesystemsdev%2Ffirst-worker/primitive-local-forecast) before installing, then [try it in a new project](../examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent). Already finished it? [Compare your saved result](../examples/bring-a-job/README.md#compare-a-forecast-saved-through-http) without saving again.

**Already in a reviewed checkout of this repository?** Copy one worker guide into a trusted project and check it offline. Run this from the checkout root, replacing `../my-app` with your project.

```sh
project=../my-app
skill=first-node-csv-worker
check=--worker-source
test -d "$project" &&
mkdir -p "$project/.agents/skills" &&
mkdir "$project/.agents/skills/$skill" &&
cp "skills/$skill/SKILL.md" "$project/.agents/skills/$skill/" &&
node examples/verify-skills.mjs --offline "$check" "$project" codex
```

Expect `codex first-node-csv-worker matches`. For [Pydantic AI](../python/CHAT.md), use `skill=first-pydantic-ai-worker` and `check=--pydantic-source`. For Django, use `skill=first-django-worker` and `check=--django-source`. For FastAPI, set `skill=first-fastapi-worker` and `check=--fastapi-source`. For Claude Code, use `.claude` in place of `.agents` and `claude-code` in place of `codex`. The commands stop if the project already has that guide. Copying it starts no worker. For Vercel AI SDK, [copy the approval guide with its acceptance checks](#did-the-approved-job-start).

**No checkout?** [Try a first background job in Claude Code](#build-a-worker-in-claude-code), [add one guide with the skills CLI](../README.md#install-the-first-nodejs-worker-skill-in-your-project) or install the [Node](#build-a-first-csv-export-worker), [FastAPI](#try-a-first-fastapi-worker), [Django](#try-a-first-django-worker) or [Pydantic AI](#try-a-first-pydantic-ai-worker) guide in a trusted project with GitHub CLI. If the project machine has no GitHub login, [transfer one reviewed skill offline](offline-skills.md).

[Connect just the public documentation server to one project](mcp-clients.md#connect-one-project) in Codex or Claude Code to compare a slow TypeScript job with your current worker. No Primitive account or plugin is required. If you prefer to stay offline, [add the two checklists](#compare-workers-inside-a-project) instead.

The optional `primitive-systems` plugin bundles [two read-only skills](../plugins/primitive-systems/skills/) and [the same documentation server](https://primitivesystems.dev/agents#documentation-mcp). Its five read-only tools can search and fetch public guides, check limits, retrieve examples and estimate compute. The server cannot read a project, submit work or buy credit. A client can still have its own shell and network permissions. Review the [plugin files](../plugins/primitive-systems/) before installing. Keep private data, credentials, source code and actual job inputs out of documentation queries.

See [what your client sends and how long data is kept](documentation-privacy.md).

[Try the public tools in a terminal](mcp.md) to check an estimate or watch eight example conversations before installing.

The two checklists help with workload selection and retry analysis using public tools or sanitized evidence. They contain no installation commands, hooks or executable downloads. The standalone versions of those two checklists work from the conversation alone, including a small synthetic ledger for manual review. Run `node examples/verify-skills.mjs --offline` to check the guidance or omit the flag to compare both live aliases and public digests. The two distributions have different contents and digests.

## Did the chat save my forecast?

If you already ran the [Genkit](../examples/genkit-approved-forecast/README.md#check-the-original-job), [TanStack AI](../examples/tanstack-ai-forecast/README.md#check-a-save), [OpenAI Agents SDK](../examples/openai-agents-forecast/README.md#check-the-original-job) or [TanStack Intent](../examples/first-worker-package/forecast-skill.md#check-with-get) sample, keep that directory. You can [check it without installing a plugin](../examples/first-worker-package/forecast-skill.md#check-with-get).

With First Worker 1.0.11 installed, open the project that contains `forecast-worker/`. In Claude Code the plugin is named `worker-quickstart`. Ask your agent to check just the sample.

> I closed the terminal after trying to save the stock forecast. Check route-demo-1 in this project using the local read command. Tell me whether it's pending or finished. Don't install anything, save it again or run the calculation.

Reading the status never starts the calculation. A finished sample returns 623 stockouts in 10,000 trials. If the agent can't confirm the status, keep the original files and investigate before doing anything else.

## Try a first worker in Antigravity

[Try the ZIP](../examples/antigravity/README.md) or [open the workspace plugin](../examples/antigravity/primitive-first-worker/README.md) in a reviewed checkout. Save the sample invoice with `/try-first-worker` and stop before running it. Close the terminal. In a fresh conversation, use the original folder code to check the save. If you forked into a new worktree, the check stops even if the report, input and request ID look identical.

[Review the folder check](../examples/antigravity/primitive-first-worker/skills/try-first-worker/scripts/check-folder.mjs) or run `node --test examples/antigravity/trial.test.mjs` from the checkout root on macOS or Linux. The test runs the guide in two local folders without installing anything. To reproduce the ZIP from a reviewed checkout with Python 3.11+ and Node, run `python3 -ISB examples/antigravity/bundle.py first-worker-trial-1.0.0.zip`. This runs the local invoice generator in a temporary directory.

### Did you install try-first-worker with GitHub CLI?

The [manual skill](../examples/antigravity/primitive-first-worker/skills/try-first-worker/SKILL.md) includes a folder check. You need the invoice example too. For a new trial, [review and extract the ZIP](../examples/antigravity/README.md#start-from-the-zip). Stop after step 2 if you already installed the skill. One copy is enough.

Start in `first-worker-trial/`. Open the skill you installed and follow **Save one invoice** for a fresh ZIP. Skip the generator. Keep the folder code. In a new terminal, use the same folder and [check the save](../examples/antigravity/primitive-first-worker/skills/try-first-worker/SKILL.md#check-the-save). A finished invoice has three items totaling 250 cents and one completed job.

If you might have sent the request already, leave setup alone. Go back to the original folder and use the code you saved before the request. Stop if the code is missing or the folder check fails.

## Try a TypeScript function with GitHub CLI

> Can my report run outside the request? Check `./src/report.ts#buildReport` without executing it. Tell me which files it needs and ask before running any code or installing anything.

Use this [project skill](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/skills/typescript-background-worker/SKILL.md) for one TypeScript export. If the app may already have accepted a job, [check the original request](first-worker.md#did-my-request-save) first.

With GitHub CLI 2.94.0, preview the guide on GitHub.

```sh
gh skill preview primitivesystemsdev/gh-first-worker typescript-background-worker@v1.7.0
```

In a trusted Git project, check `gh skill list` for an existing copy. If you want a new project skill, run these commands for Codex. For Claude Code, replace `codex` with `claude-code` in both commands.

```sh
gh skill install primitivesystemsdev/gh-first-worker typescript-background-worker --pin v1.7.0 --agent codex --scope project
gh skill list --scope project --agent codex --json skillName,version,pinned
```

Look for `typescript-background-worker`, version `v1.7.0` and `"pinned":true`. The skill adds instructions. To run the [sample with GitHub CLI](first-worker.md#try-your-function-before-setup), review and install the extension separately. The sample runs the entire module with your local permissions. If you have a saved result and need a serverless host, [compare the finished job locally](first-worker.md#stage-and-compare-with-github-cli).

Want to start with a synthetic invoice? After checking the extension is v1.7.0, try this request.

> Can a worker be ready before the first request comes in? Use the [waiting worker demo](first-worker.md#start-a-worker-before-the-first-request) in a temporary folder. Show me the result and how many jobs finished. Leave my app alone.

## Can a forecast finish after the tab closes?

> My TypeScript app runs on serverless functions. Can a shop approve a forecast on one device and read it on another? Show me an offline example before changing my app.

In First Worker 1.0.11, start with [the two routes](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/routes.md#run-it-offline). Run `sh examples/check-routes.sh` from a reviewed SDK checkout with Node 24.24+ on 24.x on macOS or Linux. Two approvals race, one simulated job starts and the owner gets a forecast of 199 units after the app reopens. If the receipt never arrives, the app leaves the request unresolved.

If you copied an earlier example, review [the reservation calculation](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/review.md). Each 120-second attempt adds 60 seconds for startup. The sample reserves 360 seconds across two attempts. An older copy expecting 240 can reject a valid quote. Update both handlers together and keep existing requests. If an approval reply went missing, look up its saved ID before doing anything else.

When the app has temporary disk, [save the request in PostgreSQL](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/postgres.md) and [show the input and price before approval](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/review.md). The job takes small JSON inputs and cannot call external services. Keep a calculation that needs live data on a worker with network access.

## Try a worker in VS Code or replay your timings

First Worker 1.0.11 includes [one guide](../examples/first-worker-plugin/skills/add-background-job/SKILL.md) for [Codex](#try-a-first-worker-in-codex), [Copilot CLI](#try-a-first-worker-in-copilot-cli) and [Claude Code](#try-one-job-after-a-restart). With the plugin installed, try one of these requests.

> Can I start a TypeScript worker before the first request arrives? Show me one invoice. Leave my project alone and ask before installing or running anything.

[Start the worker first](first-worker.md#start-a-worker-before-the-first-request) with `gh first-worker demo --wait` on v1.7.0. Look for `workerReadyBeforeRequest` set to `true` and one completed invoice worth 250 cents. To keep the files, ask for [the two-terminal version](../examples/first-worker-plugin/skills/add-background-job/SKILL.md#start-the-worker-before-the-first-job). It uses a fresh queue so the worker can't pick up someone else's report.

> Can a job finish if the app misses the reply? With my permission, use GitHub CLI to try one invoice in a temporary folder. Leave my app alone and show me the queue counts.

With [gh-first-worker v1.4.0 through v1.7.0](first-worker.md#recover-a-lost-reply-with-github-cli), `gh first-worker demo` shows the request pending after the caller exits, then one completed job worth 250 cents. It removes the temporary queue. To keep an editable worker, try this instead.

> I want to run my first background job in VS Code. Use GitHub CLI in a new private folder and show me how to confirm the same invoice after closing the editor. Ask before installing anything or saving a job.

After reopening the generated folder, use the [confirmation task](../examples/own-function/editor/README.md#if-you-lose-the-save-reply) for `editor-demo`. The terminal example uses a different ID.

> Two reports arrive five seconds apart. Each needs 30 seconds. Can one worker return both results within 45 seconds of their requests? Use the First Worker timing replay. Leave my project unchanged.

A single worker makes the second user wait 55 seconds. [Replay the pair](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#will-one-worker-be-enough) before choosing how many slots to test.

## Try a first worker in Codex

To see whether a report can finish after the web process exits, [read the short guide](../examples/first-worker-plugin/skills/add-background-job/SKILL.md). The First Worker plugin adds that one skill, with no servers, hooks or credentials. Installing it leaves your app alone. For the terminal example, npm downloads first-worker 0.28.0. You can also use the [GitHub CLI extension](https://github.com/primitivesystemsdev/gh-first-worker/tree/c5898314fbe5a21f2b78366edaea517e7485e34d) without npm on macOS or Linux.

If your route already calls a slow TypeScript function, [run it once with a synthetic request](../examples/first-worker-plugin/skills/add-background-job/SKILL.md#use-a-function-from-the-app). Check that a new process gets the same answer as the preview before you [connect the generated handler](../examples/first-worker-plugin/skills/add-background-job/SKILL.md#connect-the-app). [Try the same pattern in Hono and React](../examples/hono-forecast/README.md).

Use a Codex CLI with `codex plugin` support. The commands below install from a [local marketplace](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually) and change the Codex settings and plugin cache for your user account. Keep the reviewed checkout available. For a single project, add the [individual guide](#build-a-first-csv-export-worker) to its `.agents/skills/` instead. That is a separate skill with its own pinned version.

From the root of this checkout, inspect [the marketplace](../.agents/plugins/marketplace.json) and [the manifest](../examples/first-worker-plugin/plugin.json). Check your existing sources with `codex plugin marketplace list`. If `primitive-tools` already points here, skip the add command. If it points elsewhere, check the source before proceeding.

```sh
codex plugin marketplace add "$PWD"
codex plugin list --marketplace primitive-tools --available --json
```

Look for `first-worker@primitive-tools` version `1.0.11`. The separate `primitive-systems` plugin connects to the public docs. To install just First Worker, run

```sh
codex plugin add first-worker@primitive-tools
codex plugin list --marketplace primitive-tools --json
```

To upgrade from an earlier version, review the new files and rerun the add command above. Existing workers stay unchanged. Check that the installed entry is enabled and shows 1.0.11. In a new Codex session, select `first-worker:add-background-job` and try this request.

> Can a report finish after I close the terminal? Use the editable invoice sample in a new private directory and keep it so I can inspect the result. Keep my app unchanged. Show me the pending count, the total in cents and the final count.

Expect one pending request, then a total of 250 cents and one completed job. If you lose the reply, ask the agent to confirm the saved bytes before it picks up that job. Run every command from the trial folder and keep the full `./invoice-worker/` paths.

For an app with a shared private disk, try this with a synthetic invoice in development.

> Use first-worker:add-background-job to add our first background job. Check that the app and worker can share a persistent disk. If there's a queue, show me how it works first. Keep existing files and routes intact. Ask before adding settings. Save one synthetic invoice with `POST /invoices`. From a new process, send the same JSON as the same owner to `POST /invoices/requests/confirm`. Don't repeat `POST /invoices`.

The first POST returns `202`. Confirmation returns `200` with `pending` or `succeeded` and the invoice's `statusUrl`. Stop on `409` or `503`. The server must derive the owner from the signed-in session on every request. A GET by ID can't show which amounts were saved. [Review the HTTP checks](first-worker.md#recover-a-lost-http-reply).

To remove the plugin, use `codex plugin remove first-worker@primitive-tools`. To remove a marketplace you added just for this test, use `codex plugin marketplace remove primitive-tools`. Removing the plugin leaves any worker files and saved requests on disk.

## Add a first worker in OpenCode V2

Use the [standalone guide](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/examples/first-worker-plugin/skills/add-background-job/SKILL.md) to save a request and finish the job after the caller exits. Still deciding where the work should run? The optional [OpenCode plugin](check-job-input.md#choose-a-worker-in-opencode) can compare options from seven answers or [check a sample JSON file](check-job-input.md#check-a-sample-in-opencode).

Review the guide before installing. In a new trusted project, run this in Bash or Zsh with `curl` and `shasum` before opening OpenCode. It installs one [project skill](https://opencode.ai/docs/skills/#discovery) and stops if `.opencode` exists. Check for [another copy](https://opencode.ai/docs/skills/#precedence) in parent directories or your user settings first.

```sh
(
  mkdir -m 700 .opencode &&
  cd .opencode &&
  rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba &&
  curl -qfsS "https://raw.githubusercontent.com/primitivesystemsdev/examples/$rev/examples/first-worker-plugin/skills/add-background-job/SKILL.md" -o guide.part &&
  printf '%s  guide.part\n' 8020af4a4f4752870fd6ec7e7d698d5621066a8001010942f94cf812f7008485 | shasum -a 256 -c - &&
  mkdir -p skills/add-background-job &&
  mv guide.part skills/add-background-job/SKILL.md
)
```

Continue only after `guide.part: OK` and a successful move. If the download or check fails, discard the partial file and remove the empty directory you just created before retrying.

With a reviewed checkout, you can instead add the absolute path to `examples/first-worker-plugin/skills` to the [`skills` array](https://opencode.ai/docs/skills/#sources) in the project's `opencode.json`. Keep that checkout pinned.

Open a new session in that project. Once OpenCode has loaded its skills, type `@add-background-job` and check the skill before sending the prompt. In OpenCode 2.6.7 the first API response can show an empty list while the server starts. Check again in the same session before reinstalling.

> @add-background-job Show me how to save a sample invoice, close the terminal and pick up that same invoice without submitting it again.

Keep the agent’s [skill permissions](https://opencode.ai/docs/skills/#permissions) in place. Review downloads, writes and code execution before approving them.

The invoice needs Node 24.24+ on 24.x or 26.15.1+ on 26.x. For the terminal example, the pinned guide uses npm 11 and first-worker 0.28.0. Confirm the original input in a fresh process, then finish just that pending job. Expect `{"count":3,"total":250}` in cents.

For a VS Code project, ask for the five manual invoice tasks instead. If you're still deciding how many workers to run, ask to [replay six report timings](how-many-background-workers.md#run-the-demo) with GitHub CLI and skip the invoice. The replay creates no queue.

To remove the guide, remove only `.opencode/skills/add-background-job/SKILL.md` or the single source entry you added. Keep any saved queue.

<a id="load-the-four-worker-guides-in-opencode-v2"></a>

## Load the five worker guides in OpenCode V2

For a single example, [install just the invoice guide](#add-a-first-worker-in-opencode-v2). If you want to compare a first worker in Node.js, FastAPI, Django or Pydantic AI, OpenCode can load all four guides and a fifth for a Vercel AI SDK tool that asks for approval. This installs no tools or servers.

Review the [catalog](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/index.json) and its files. Use a trusted project and check for [duplicate IDs](https://opencode.ai/docs/skills/#precedence). OpenCode downloads the listed files. In the project’s `opencode.json`, add the [catalog URL](https://opencode.ai/docs/skills/#catalogs) to `skills`. Keep existing settings.

```json
{
  "skills": ["https://raw.githubusercontent.com/primitivesystemsdev/examples/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/"]
}
```

Start a new session and wait for skills to load. Try one of these prompts.

- `@first-node-csv-worker` Save an invoice and show me how to finish it from a new terminal without submitting it twice.
- `@first-fastapi-worker` Return a job ID from my route and check the same request if the client loses its reply.
- `@first-django-worker` Queue an invoice only after the transaction commits.
- `@first-pydantic-ai-worker` Finish an approved forecast after I close the chat and let me read it from a new one.
- `@approved-job-receipt` Keep one calculation per approval and let me see its result after I close the chat.

Review proposed downloads and commands before running them. Keep your project’s skill permissions in place.

The catalog loads the Pydantic AI guide as instructions for your agent. The [forecast demo](../python/CHAT.md) has the Python code to run and is a separate download.

**Working offline?** OpenCode 2.6.7 requests the index at startup even when it has the files cached. On a connected machine, [verify the guide ZIPs](offline-skills.md) from [the same release](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.34.0). Remove the URL and follow the [local copy steps](offline-skills.md#add-the-reviewed-copy) for each guide you need. OpenCode discovers the project’s `.agents/skills/` folder. If you keep the extracted guides elsewhere, use their parent folder’s absolute path in `skills`. The examples can still need packages on first use.

To remove the source, delete only the entry you added and start a fresh session. No worker or queue files need to change.

## Try a first worker in Copilot CLI

Review the [catalog](../.github/plugin/marketplace.json) and [add-background-job skill](../examples/first-worker-plugin/skills/add-background-job/SKILL.md). This plugin adds one skill and no hooks or MCP servers. Installation downloads files from GitHub.

Run `copilot plugin marketplace list`. If `primitive-tools` is missing, run `copilot plugin marketplace add primitivesystemsdev/examples`. If it already points to this repository, run `copilot plugin marketplace update primitive-tools`. Stop if the name points elsewhere.

```sh
copilot plugin marketplace browse primitive-tools
```

Look for `first-worker`. For a first install, run the following commands.

```sh
copilot plugin install first-worker@primitive-tools
copilot plugin list
```

Already installed First Worker? After refreshing the marketplace and reviewing the change, use `copilot plugin update first-worker@primitive-tools` instead of installing again. Check `copilot plugin list` for 1.0.11. Your existing app and worker keep their files.

In a new session, open `/skills` and look for `add-background-job` from `first-worker`. Check the source if another skill has the same name. Copilot can use the skill when you ask about your first background job. Review the proposed steps before allowing downloads, writes or execution. The optional local restart test saves one request, then returns 250 cents in a fresh process.

Remove the plugin with `copilot plugin uninstall first-worker@primitive-tools`. This leaves saved jobs on disk.

## Choose the check for your copy

Use the check that matches how the worker guide reached your project. Run the source checks from the root of an examples checkout.

| Copy | Check |
| --- | --- |
| Unmodified Node `SKILL.md` copied from the checkout | `--worker-source PATH CLIENT` |
| Unmodified Django `SKILL.md` copied from the checkout | `--django-source PATH CLIENT` |
| Unmodified FastAPI `SKILL.md` copied from the checkout | `--fastapi-source PATH CLIENT` |
| Unmodified Pydantic AI `SKILL.md` copied from the checkout | `--pydantic-source PATH CLIENT` |
| [Vercel AI SDK guide and acceptance checks](#did-the-approved-job-start) copied from the checkout | `--approval-source PATH CLIENT` |
| A worker guide installed with `gh skill install` | `--gh-installed PATH SKILL@REVISION CLIENT` |
| A worker guide from a release ZIP | [Compare every file with the ZIP](offline-skills.md#add-the-reviewed-copy) |

For a [pinned `skills add --copy` install](../README.md#install-the-first-nodejs-worker-skill-in-your-project), use the source check for that guide from an examples checkout at the same revision. For example, run this for Django after replacing `../my-app` with your project directory.

```sh
node examples/verify-skills.mjs --offline --django-source ../my-app codex
```

Expect `codex first-django-worker matches`. Check `skills-lock.json` separately.

The source checks compare your copy byte for byte with the guide in the checkout. They also stop if the checkout's own guide has changed from the reviewed version. They accept `codex` for `.agents/skills/` and `claude-code` for `.claude/skills/`. Compare an older source copy with the checkout it came from.

GitHub CLI adds metadata to the file, so its copies fail the source checks. `--gh-installed` checks the whole file, including that metadata, against the revision you name.

### Check which worker guide Amp sees

For either GitHub CLI install below, change `client=codex` to `client=amp`. If you already have the shared project copy, verify it first. The offline check covers the file on disk.

From your project, run `amp skills list` to check discovery. [Amp uses the first matching skill name](https://ampcode.com/docs/customize/skills#skill-sources-and-precedence). A copy under `~/.config/agents/skills/`, `~/.agents/skills/` or `~/.config/amp/skills/` takes priority over `.agents/skills/` in the project. Listing skills in another shell doesn't refresh an open session.

## Find the guide in your editor

GitHub CLI 2.94.0 uses the same folders for the [FastAPI](#try-a-first-fastapi-worker), [Django](#try-a-first-django-worker), [Pydantic AI](#try-a-first-pydantic-ai-worker) and [Node.js](#build-a-first-csv-export-worker) guides. Set `client` in the example you choose.

| Coding agent | Set this value | Where GitHub CLI installs the guide |
| --- | --- | --- |
| [JetBrains Junie](https://junie.jetbrains.com/docs/agent-skills.html) | `client=junie` | `.junie/skills/` |
| [Devin Local](https://docs.devin.ai/desktop/devin-local/customizations) | `client=windsurf` | `.windsurf/skills/` |
| [Cline](https://github.com/cline/cline/pull/9074) | `client=cline` | `.agents/skills/` |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/) | `client=gemini-cli` | `.agents/skills/` |

If you already use a shared copy in `.agents/skills/`, check what the editor loads before installing another copy. Junie also reads that directory by default in trusted projects. Devin Local still reads the older Windsurf path. Check `.devin/skills/` too if you use Devin.

After installation, start a fresh session and ask the agent to show the guide’s path before it runs anything. If you see two copies, compare their contents and keep the one you reviewed. The offline `--gh-installed` check verifies the file in the table. It can’t tell you which file the editor chose.

## Try a first Django worker

If `enqueue()` still blocks your view, check the configured task backend first.
Django's `ImmediateBackend` runs inline. If the project already has a worker,
use it. For a new queue on one private machine, [review the Django guide](../skills/first-django-worker/SKILL.md).
[Follow four requests](../skills/first-django-worker/SKILL.md#if-the-view-still-waits) to see which one returns before the worker finishes. The example uses Django 6.1.4 and synthetic invoices.

In a trusted project, preview the guide with GitHub CLI 2.94.0. Use `client=claude-code` for Claude Code or [look up your editor](#find-the-guide-in-your-editor).

```sh
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
skill=first-django-worker
client=codex
gh skill preview primitivesystemsdev/examples "skills/$skill@$rev"
```

Review **Run a first Django task outside the request**. If the project already has a copy, check it before changing anything. Otherwise, install just this guide.

```sh
gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project --agent "$client"
gh skill list --scope project --agent "$client"
```

Check the installed file from the latest examples checkout in the same shell. Replace `../my-app` with the project path.

```sh
node examples/verify-skills.mjs --offline --gh-installed ../my-app "$skill@$rev" "$client"
```

If GitHub CLI chose `refs/tags/skills-v1.34.0` automatically and the file has no `github-pinned` field, use `"first-django-worker@skills-v1.34.0"` in place of `"$skill@$rev"`. [For a plain copy](#choose-the-check-for-your-copy), use `--django-source`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/cc412ece945e0d97b95ef4268c59c0c6e9ca9896/skills/first-django-worker), use `"first-django-worker@cc412ece945e0d97b95ef4268c59c0c6e9ca9896"` for that exact pin or `"first-django-worker@skills-v1.33.0"` for an automatic tag install with `refs/tags/skills-v1.33.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/0ed9f8dd3c554dc2d35420c3a279f4fceecbd982/skills/first-django-worker), use `"first-django-worker@0ed9f8dd3c554dc2d35420c3a279f4fceecbd982"` for that exact pin or `"first-django-worker@skills-v1.32.0"` for an automatic tag install with `refs/tags/skills-v1.32.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/99ba210e9deef9ef9806b7b00c817ae5c70b77cf/skills/first-django-worker), use `"first-django-worker@99ba210e9deef9ef9806b7b00c817ae5c70b77cf"` for that exact pin or `"first-django-worker@skills-v1.31.0"` for an automatic tag install with `refs/tags/skills-v1.31.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/fb180ff9bdf385f9ad094418c2cef8fc50155b56/skills/first-django-worker), use `"first-django-worker@fb180ff9bdf385f9ad094418c2cef8fc50155b56"` for that exact pin or `"first-django-worker@skills-v1.30.0"` for an automatic tag install with `refs/tags/skills-v1.30.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/fceb35aa7c98e2a50b927c4b143e514a0c793ff1/skills/first-django-worker), use `"first-django-worker@fceb35aa7c98e2a50b927c4b143e514a0c793ff1"` for that exact pin or `"first-django-worker@skills-v1.29.0"` for an automatic tag install with `refs/tags/skills-v1.29.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/d60d3f115d0c3ddbb2736867ce381280052f75ac/skills/first-django-worker), use `"first-django-worker@d60d3f115d0c3ddbb2736867ce381280052f75ac"` for that exact pin or `"first-django-worker@skills-v1.28.0"` for an automatic tag install with `refs/tags/skills-v1.28.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/ae46968be765a4577c1ed9eb2e9374cc815ded3f/skills/first-django-worker), use `"first-django-worker@ae46968be765a4577c1ed9eb2e9374cc815ded3f"` for that exact pin or `"first-django-worker@skills-v1.27.0"` for an automatic tag install with `refs/tags/skills-v1.27.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/fb45144eec3a28daaca860682dd626c4e725a45d/skills/first-django-worker), use `"first-django-worker@fb45144eec3a28daaca860682dd626c4e725a45d"` for that exact pin or `"first-django-worker@skills-v1.26.0"` for an automatic tag install with `refs/tags/skills-v1.26.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/63222517eca4e6791fbdef9304efe8ff0d26ed83/skills/first-django-worker), use `"first-django-worker@63222517eca4e6791fbdef9304efe8ff0d26ed83"` for that exact pin or `"first-django-worker@skills-v1.25.0"` for an automatic tag install with `refs/tags/skills-v1.25.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/1d4ca290eee96e4ee0a0c4acefd8422429becc4a/skills/first-django-worker), use `"first-django-worker@1d4ca290eee96e4ee0a0c4acefd8422429becc4a"` for that exact pin or `"first-django-worker@skills-v1.24.0"` for an automatic tag install with `refs/tags/skills-v1.24.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/a6fbdea1405ff03a424fd40a59d3da83f0041d4f/skills/first-django-worker), use `"first-django-worker@a6fbdea1405ff03a424fd40a59d3da83f0041d4f"` for that exact pin or `"first-django-worker@skills-v1.23.0"` for an automatic tag install with `refs/tags/skills-v1.23.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/a6fbdea1405ff03a424fd40a59d3da83f0041d4f/skills/first-django-worker), use `"first-django-worker@a6fbdea1405ff03a424fd40a59d3da83f0041d4f"` for that exact pin or `"first-django-worker@skills-v1.23.0"` for an automatic tag install with `refs/tags/skills-v1.23.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/2051452c2abb4de0364ffe7305ead19b773d03f9/skills/first-django-worker), use `"first-django-worker@2051452c2abb4de0364ffe7305ead19b773d03f9"` for that exact pin or `"first-django-worker@skills-v1.22.0"` for an automatic tag install with `refs/tags/skills-v1.22.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/2051452c2abb4de0364ffe7305ead19b773d03f9/skills/first-django-worker), use `"first-django-worker@2051452c2abb4de0364ffe7305ead19b773d03f9"` for that exact pin or `"first-django-worker@skills-v1.22.0"` for an automatic tag install with `refs/tags/skills-v1.22.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/e9fb9639b8a8b7717fdd76c36bb5f99cda22e191/skills/first-django-worker), use `"first-django-worker@e9fb9639b8a8b7717fdd76c36bb5f99cda22e191"` for that exact pin or `"first-django-worker@skills-v1.21.0"` for an automatic tag install with `refs/tags/skills-v1.21.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/e9fb9639b8a8b7717fdd76c36bb5f99cda22e191/skills/first-django-worker), use `"first-django-worker@e9fb9639b8a8b7717fdd76c36bb5f99cda22e191"` for that exact pin or `"first-django-worker@skills-v1.21.0"` for an automatic tag install with `refs/tags/skills-v1.21.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/skills/first-django-worker), use `"first-django-worker@0519b5bfbf3d85bc0c60209a27fa8f81e899cce5"` for that exact pin or `"first-django-worker@skills-v1.20.0"` for an automatic tag install with `refs/tags/skills-v1.20.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/skills/first-django-worker), use `"first-django-worker@0519b5bfbf3d85bc0c60209a27fa8f81e899cce5"` for that exact pin or `"first-django-worker@skills-v1.20.0"` for an automatic tag install with `refs/tags/skills-v1.20.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/177b74af27e7db37629fa8f1ee4560218b68e738/skills/first-django-worker), use `"first-django-worker@177b74af27e7db37629fa8f1ee4560218b68e738"` for that exact pin or `"first-django-worker@skills-v1.19.0"` for an automatic tag install with `refs/tags/skills-v1.19.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/177b74af27e7db37629fa8f1ee4560218b68e738/skills/first-django-worker), use `"first-django-worker@177b74af27e7db37629fa8f1ee4560218b68e738"` for that exact pin or `"first-django-worker@skills-v1.19.0"` for an automatic tag install with `refs/tags/skills-v1.19.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/8800d7122cbdd03a14dc673cb9f4a569fc12303a/skills/first-django-worker), use `"first-django-worker@8800d7122cbdd03a14dc673cb9f4a569fc12303a"` for that exact pin or `"first-django-worker@skills-v1.18.0"` for an automatic tag install with `refs/tags/skills-v1.18.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/8800d7122cbdd03a14dc673cb9f4a569fc12303a/skills/first-django-worker), use `"first-django-worker@8800d7122cbdd03a14dc673cb9f4a569fc12303a"` for that exact pin or `"first-django-worker@skills-v1.18.0"` for an automatic tag install with `refs/tags/skills-v1.18.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d/skills/first-django-worker), use `"first-django-worker@bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d"` for that exact pin or `"first-django-worker@skills-v1.17.0"` for an automatic tag install with `refs/tags/skills-v1.17.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d/skills/first-django-worker), use `"first-django-worker@bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d"` for that exact pin or `"first-django-worker@skills-v1.17.0"` for an automatic tag install with `refs/tags/skills-v1.17.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/79c181cd83125861446784131e7aca853a30f7d7/skills/first-django-worker), use `"first-django-worker@79c181cd83125861446784131e7aca853a30f7d7"` for that exact pin or `"first-django-worker@skills-v1.16.0"` for an automatic tag install with `refs/tags/skills-v1.16.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/79c181cd83125861446784131e7aca853a30f7d7/skills/first-django-worker), use `"first-django-worker@79c181cd83125861446784131e7aca853a30f7d7"` for that exact pin or `"first-django-worker@skills-v1.16.0"` for an automatic tag install with `refs/tags/skills-v1.16.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/e468c1d48883b3864a82cbc10b29fec8a86ce637/skills/first-django-worker), use `"first-django-worker@e468c1d48883b3864a82cbc10b29fec8a86ce637"` for that exact pin or `"first-django-worker@skills-v1.15.0"` for an automatic tag install with `refs/tags/skills-v1.15.0`.

For an older [Django guide](https://github.com/primitivesystemsdev/examples/tree/e468c1d48883b3864a82cbc10b29fec8a86ce637/skills/first-django-worker), use `"first-django-worker@e468c1d48883b3864a82cbc10b29fec8a86ce637"` for that exact pin or `"first-django-worker@skills-v1.15.0"` for an automatic tag install with `refs/tags/skills-v1.15.0`.

After the check passes, open a new session in your project and ask this.

> Show me where my Django view commits. Can a worker finish the task if I close the app? Keep the existing task backends. Show me the plan before downloading or changing anything.

[See when the view returns](../python/django_invoice/request.md) with each backend. Try a rollback, discard a reply
and read the original receipt before considering another submission.
[Download the request test](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0) to run both backends without a checkout or coding assistant.

## Did the approved job start?

You click Approve in a Vercel AI SDK chat and close the tab. There are two things to check when you come back. Did the app save your decision? Did it already try to send the job? A saved yes on its own doesn't tell you whether you were charged.

[Choose your coding agent](https://primitivesystemsdev.github.io/examples/skills/#approved-job-receipt) or review the [guide](../skills/approved-job-receipt/SKILL.md) and [acceptance checks](../skills/approved-job-receipt/references/acceptance.md). The checks cover an exit just after approval and a lost reply after dispatch. [Run the four-process demo](../ai-sdk-worker/README.md#what-if-the-app-stops-after-approval) with synthetic inputs to see both cases without paying for a run.

### Copy both files from a checkout

From the examples checkout that contains these instructions, set `project` to a trusted directory. This stops if the skill directory already exists.

```sh
project=../my-app
skill=approved-job-receipt
dest="$project/.agents/skills/$skill"
test -d "$project" &&
mkdir -p "$project/.agents/skills" &&
mkdir "$dest" &&
mkdir "$dest/references" &&
cp "skills/$skill/SKILL.md" "$dest/" &&
cp "skills/$skill/references/acceptance.md" "$dest/references/" &&
node examples/verify-skills.mjs --offline --approval-source "$project" codex
```

Expect `codex approved-job-receipt matches`. The check includes the contents of both files. For Claude Code, use `.claude` instead of `.agents` and `claude-code` instead of `codex`.

### Install the approval guide with GitHub CLI

Already copied the guide? Skip this install. For a fresh project, start in the examples checkout and use GitHub CLI 2.94.0. Review the pinned guide and the [separate checks](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/approved-job-receipt/references/acceptance.md) before installing.

```sh
project=../my-app
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
skill=approved-job-receipt
gh skill preview "primitivesystemsdev/examples" "skills/$skill@$rev"
```

```sh
(
  cd "$project" &&
  gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project --agent codex
) &&
node examples/verify-skills.mjs --offline --gh-installed "$project" "$skill@$rev" codex
```

If the installed guide has `github-ref: refs/tags/skills-v1.34.0` with no `github-pinned` field, replace `"$skill@$rev"` in the check with `"approved-job-receipt@skills-v1.34.0"`. A GitHub CLI install includes metadata. A [ZIP copy](offline-skills.md) includes the license.

For the previous version use `"approved-job-receipt@cc412ece945e0d97b95ef4268c59c0c6e9ca9896"` for a pinned install or `"approved-job-receipt@skills-v1.33.0"` for an install from that release tag.

For 1.32.0 use `"approved-job-receipt@0ed9f8dd3c554dc2d35420c3a279f4fceecbd982"` for a pinned install or `"approved-job-receipt@skills-v1.32.0"` for an install from that release tag.

For 1.31.0 use `"approved-job-receipt@99ba210e9deef9ef9806b7b00c817ae5c70b77cf"` for a pinned install or `"approved-job-receipt@skills-v1.31.0"` for an install from that release tag.

For 1.30.0 use `"approved-job-receipt@fb180ff9bdf385f9ad094418c2cef8fc50155b56"` for a pinned install or `"approved-job-receipt@skills-v1.30.0"` for an install from that release tag.

For 1.29.0 use `"approved-job-receipt@fceb35aa7c98e2a50b927c4b143e514a0c793ff1"` for a pinned install or `"approved-job-receipt@skills-v1.29.0"` for an install from that release tag.

In a fresh agent session, try asking this.

> I approved a calculation and lost the reply. Check the saved decision, claim and run ID for my request. Show what you can confirm without resubmitting it.

If the app claimed the job and lost the receipt, keep that attempt unresolved until you can reconcile it. Sending another job could charge the owner twice.

## Try a first Pydantic AI worker

For a FastAPI app, [start a calculation from chat and check it from the app](../python/INVOICE-CHAT.md). The tool has no arguments. Your app selects the invoices and asks for approval.

To let an approved forecast finish after the chat closes, [review the Pydantic AI guide](../skills/first-pydantic-ai-worker/SKILL.md). It covers reading the result from a new chat and resuming the same paused turn. If your app already has a worker, reuse its queue.

The guide is one Markdown file that helps your agent plan the change in your app. The [forecast demo](../python/CHAT.md) is a separate download with Python code you can run locally on synthetic data.

In a trusted project, preview the guide with GitHub CLI 2.94.0. Use `client=claude-code` for Claude Code or [look up your editor](#find-the-guide-in-your-editor).

```sh
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
skill=first-pydantic-ai-worker
client=codex
gh skill preview primitivesystemsdev/examples "skills/$skill@$rev"
```

Review **Run a Pydantic AI calculation after the chat closes**. If the project already has a copy, check it before changing anything. Otherwise, install just this guide.

```sh
gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project --agent "$client"
gh skill list --scope project --agent "$client"
```

Check the installed file from the latest examples checkout in the same shell. Replace `../my-app` with the project path.

```sh
node examples/verify-skills.mjs --offline --gh-installed ../my-app "$skill@$rev" "$client"
```

If GitHub CLI chose `refs/tags/skills-v1.34.0` automatically and the file has no `github-pinned` field, use `"first-pydantic-ai-worker@skills-v1.34.0"` in place of `"$skill@$rev"`. [For a plain copy](#choose-the-check-for-your-copy), use `--pydantic-source`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/cc412ece945e0d97b95ef4268c59c0c6e9ca9896/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@cc412ece945e0d97b95ef4268c59c0c6e9ca9896"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.33.0"` for the automatic tag `refs/tags/skills-v1.33.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/0ed9f8dd3c554dc2d35420c3a279f4fceecbd982/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@0ed9f8dd3c554dc2d35420c3a279f4fceecbd982"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.32.0"` for the automatic tag `refs/tags/skills-v1.32.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/99ba210e9deef9ef9806b7b00c817ae5c70b77cf/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@99ba210e9deef9ef9806b7b00c817ae5c70b77cf"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.31.0"` for the automatic tag `refs/tags/skills-v1.31.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/fb180ff9bdf385f9ad094418c2cef8fc50155b56/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@fb180ff9bdf385f9ad094418c2cef8fc50155b56"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.30.0"` for the automatic tag `refs/tags/skills-v1.30.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/fceb35aa7c98e2a50b927c4b143e514a0c793ff1/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@fceb35aa7c98e2a50b927c4b143e514a0c793ff1"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.29.0"` for the automatic tag `refs/tags/skills-v1.29.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/d60d3f115d0c3ddbb2736867ce381280052f75ac/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@d60d3f115d0c3ddbb2736867ce381280052f75ac"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.28.0"` for the automatic tag `refs/tags/skills-v1.28.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/ae46968be765a4577c1ed9eb2e9374cc815ded3f/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@ae46968be765a4577c1ed9eb2e9374cc815ded3f"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.27.0"` for the automatic tag `refs/tags/skills-v1.27.0`.

For an older [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/fb45144eec3a28daaca860682dd626c4e725a45d/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@fb45144eec3a28daaca860682dd626c4e725a45d"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.26.0"` for the automatic tag `refs/tags/skills-v1.26.0`.

For the original [Pydantic AI guide](https://github.com/primitivesystemsdev/examples/tree/63222517eca4e6791fbdef9304efe8ff0d26ed83/skills/first-pydantic-ai-worker), use `"first-pydantic-ai-worker@63222517eca4e6791fbdef9304efe8ff0d26ed83"` for the exact pin or `"first-pydantic-ai-worker@skills-v1.25.0"` for the automatic tag `refs/tags/skills-v1.25.0`.

After the check passes, open a new session in your project and ask this.

> A buyer approves a forecast and closes the chat. Show me where our app saves that approval and how a new chat can read the result. Reuse our queue if we have one. Show me the plan before downloading or changing anything.

## Try a first FastAPI worker

[Install the GitHub CLI extension](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#install) separately to try the Python worker offline with `gh fastapi-worker demo`. The caller can exit as soon as it saves the job. The worker matches invoices of 50 and 75 cents to a payment of 125 cents. With extension v1.2.0 through v1.5.0, [start the worker before the first request](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#try-it-in-two-terminals) and check the saved answer in a second terminal. In v1.4.0 or v1.5.0, [`gh fastapi-worker recover`](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#recover-one-report-after-a-lost-202) creates a fresh trial. Two customers send identical requests. Only the report with the lost reply should finish. In a v1.5.0 terminal sample, an operator can [read one saved invoice](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#read-the-sample-receipt) in the original folder without picking up the next job. Use the router below when you want to call it over HTTP.

If you are choosing between `BackgroundTasks` and a worker, [stop the app after 202](../skills/first-fastapi-worker/SKILL.md#compare-backgroundtasks-locally). For a download that has to survive the restart, [build a PDF of the match result](../skills/first-fastapi-worker/SKILL.md#build-an-invoice-pdf).

Starting the worker before your first request? [Run the FastAPI starter](../skills/first-fastapi-worker/SKILL.md#start-an-editable-app). Give it an empty queue and choose a single pickup if you only want to try one payment. The worker can take approved work for any owner in that queue.

[Open the FastAPI worker skill](../skills/first-fastapi-worker/SKILL.md) to test a calculation after the API stops. Choose one path.

- Starting from scratch? [Run an editable app](../skills/first-fastapi-worker/SKILL.md#start-an-editable-app). Drop a reply, restart and check the result.
- Using the [Full Stack FastAPI Template](../skills/first-fastapi-worker/SKILL.md#use-the-full-stack-fastapi-template)? Keep its sign-in and test the same report ID with two users.
- [Add a worker to an app with its own sign-in](../skills/first-fastapi-worker/SKILL.md#add-a-worker-to-an-existing-fastapi-app). Generate the router directly from the verified 0.0.4 wheel. Keep the original worker for jobs saved by an earlier calculation. It accepts different inputs on each request. Try its two synthetic tests first. Two owners both use `march` and get different invoice counts. No account is needed. Before connecting it to your app, agree on the changes. Authenticate every read and submission and require approval for the exact request.
- Already store approved invoices? [Keep your handlers](../python/first_worker/README.md#already-have-the-approved-invoices-on-your-server). Commit the payment request before sending the batch to the worker.
- Run [your own Python function](../python/first_worker/README.md#run-your-own-function) on one fixed batch.
- Use the stock forecast.

Each path saves an approved request in SQLite. Keep the guide separate from the read-only checklists.

If your team already uses uv, [share the worker in a dependency group](../python/first_worker/uv-project.md). The example keeps its SQLite database outside the app and runs in a separate environment.

For an [editable app](../python/first_worker/README.md#create-an-editable-project), choose uvx for a one-off copy or [Copier](../python/first_worker/README.md#keep-local-edits-with-copier) to merge later template changes into a project.

In a trusted project, preview the skill using GitHub CLI 2.94.0. Set `client` to `codex`, `github-copilot`, `cursor`, `opencode`, [`amp`](#check-which-worker-guide-amp-sees), `claude-code`, [`kiro-cli`](#use-a-worker-in-kiro-cli) or the [value for your editor](#find-the-guide-in-your-editor).

```sh
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
skill=first-fastapi-worker
client=codex
gh skill preview primitivesystemsdev/examples "skills/$skill@$rev"
```

Review **Finish a FastAPI calculation after the server stops**. If the project has no copy, install the guide once. Claude Code uses `.claude/skills/` and Kiro CLI uses `.kiro/skills/`. Check the path for your editor before adding another copy. The install copies the guide without starting a server or installing Python packages.

```sh
gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project --agent "$client"
gh skill list --scope project --agent "$client"
```

To verify the whole file, including GitHub's metadata, keep the same shell and switch to the latest examples checkout. Replace `../my-app` with the path to your project.

```sh
node examples/verify-skills.mjs --offline --gh-installed ../my-app "$skill@$rev" "$client"
```

If you installed without `--pin` and the file has no `github-pinned` field, replace `"$skill@$rev"` in the check above with the selector for its `github-ref`.

| `github-ref` | Selector |
| --- | --- |
| `refs/tags/skills-v1.34.0` | `"first-fastapi-worker@skills-v1.34.0"` |
| `refs/tags/skills-v1.33.0` | `"first-fastapi-worker@skills-v1.33.0"` |
| `refs/tags/skills-v1.32.0` | `"first-fastapi-worker@skills-v1.32.0"` |
| `refs/tags/skills-v1.31.0` | `"first-fastapi-worker@skills-v1.31.0"` |
| `refs/tags/skills-v1.30.0` | `"first-fastapi-worker@skills-v1.30.0"` |
| `refs/tags/skills-v1.29.0` | `"first-fastapi-worker@skills-v1.29.0"` |
| `refs/tags/skills-v1.28.0` | `"first-fastapi-worker@skills-v1.28.0"` |
| `refs/tags/skills-v1.27.0` | `"first-fastapi-worker@skills-v1.27.0"` |
| `refs/tags/skills-v1.26.0` | `"first-fastapi-worker@skills-v1.26.0"` |
| `refs/tags/skills-v1.25.0` | `"first-fastapi-worker@skills-v1.25.0"` |
| `refs/tags/skills-v1.24.0` | `"first-fastapi-worker@skills-v1.24.0"` |
| `refs/tags/skills-v1.23.0` | `"first-fastapi-worker@skills-v1.23.0"` |
| `refs/tags/skills-v1.22.0` | `"first-fastapi-worker@skills-v1.22.0"` |
| `refs/tags/skills-v1.21.0` | `"first-fastapi-worker@skills-v1.21.0"` |
| `refs/tags/skills-v1.20.0` | `"first-fastapi-worker@skills-v1.20.0"` |
| `refs/tags/skills-v1.19.0` | `"first-fastapi-worker@skills-v1.19.0"` |
| `refs/tags/skills-v1.18.0` | `"first-fastapi-worker@skills-v1.18.0"` |
| `refs/tags/skills-v1.17.0` | `"first-fastapi-worker@skills-v1.17.0"` |
| `refs/tags/skills-v1.16.0` | `"first-fastapi-worker@skills-v1.16.0"` |
| `refs/tags/skills-v1.15.0` | `"first-fastapi-worker@skills-v1.15.0"` |
| `refs/tags/skills-v1.14.0` | `"first-fastapi-worker@skills-v1.14.0"` |
| `refs/tags/skills-v1.13.0` | `"first-fastapi-worker@skills-v1.13.0"` |
| `refs/tags/skills-v1.12.0` | `"first-fastapi-worker@skills-v1.12.0"` |
| `refs/tags/skills-v1.11.0` | `"first-fastapi-worker@skills-v1.11.0"` |
| `refs/tags/skills-v1.10.0` | `"first-fastapi-worker@skills-v1.10.0"` |

For a previous install, keep `rev` set to its original full commit. Open the relevant revision below to review it. For a pending request, keep the project that created it. [Check how the calculation is saved](../python/first_worker/PROJECT.md#if-the-calculation-changes) before upgrading.

| Earlier FastAPI guide | Commit |
| --- | --- |
| Pinned guide for `skills-v1.33.0` | [`cc412ece`](https://github.com/primitivesystemsdev/examples/tree/cc412ece945e0d97b95ef4268c59c0c6e9ca9896/skills/first-fastapi-worker) · `"first-fastapi-worker@cc412ece945e0d97b95ef4268c59c0c6e9ca9896"` |
| Pinned guide for `skills-v1.32.0` | [`0ed9f8dd`](https://github.com/primitivesystemsdev/examples/tree/0ed9f8dd3c554dc2d35420c3a279f4fceecbd982/skills/first-fastapi-worker) · `"first-fastapi-worker@0ed9f8dd3c554dc2d35420c3a279f4fceecbd982"` |
| Pinned guide for `skills-v1.31.0` | [`99ba210e`](https://github.com/primitivesystemsdev/examples/tree/99ba210e9deef9ef9806b7b00c817ae5c70b77cf/skills/first-fastapi-worker) · `"first-fastapi-worker@99ba210e9deef9ef9806b7b00c817ae5c70b77cf"` |
| Pinned guide for `skills-v1.30.0` | [`fb180ff9`](https://github.com/primitivesystemsdev/examples/tree/fb180ff9bdf385f9ad094418c2cef8fc50155b56/skills/first-fastapi-worker) · `"first-fastapi-worker@fb180ff9bdf385f9ad094418c2cef8fc50155b56"` |
| Pinned guide for `skills-v1.29.0` | [`fceb35aa`](https://github.com/primitivesystemsdev/examples/tree/fceb35aa7c98e2a50b927c4b143e514a0c793ff1/skills/first-fastapi-worker) · `"first-fastapi-worker@fceb35aa7c98e2a50b927c4b143e514a0c793ff1"` |
| Pinned guide for `skills-v1.28.0` | [`d60d3f11`](https://github.com/primitivesystemsdev/examples/tree/d60d3f115d0c3ddbb2736867ce381280052f75ac/skills/first-fastapi-worker) · `"first-fastapi-worker@d60d3f115d0c3ddbb2736867ce381280052f75ac"` |
| Pinned guide for `skills-v1.27.0` | [`ae46968b`](https://github.com/primitivesystemsdev/examples/tree/ae46968be765a4577c1ed9eb2e9374cc815ded3f/skills/first-fastapi-worker) · `"first-fastapi-worker@ae46968be765a4577c1ed9eb2e9374cc815ded3f"` |
| Pinned guide for `skills-v1.26.0` | [`fb45144e`](https://github.com/primitivesystemsdev/examples/tree/fb45144eec3a28daaca860682dd626c4e725a45d/skills/first-fastapi-worker) · `"first-fastapi-worker@fb45144eec3a28daaca860682dd626c4e725a45d"` |
| Pinned guide for `skills-v1.25.0` | [`63222517`](https://github.com/primitivesystemsdev/examples/tree/63222517eca4e6791fbdef9304efe8ff0d26ed83/skills/first-fastapi-worker) · `"first-fastapi-worker@63222517eca4e6791fbdef9304efe8ff0d26ed83"` |
| Pinned guide for `skills-v1.24.0` | [`1d4ca290`](https://github.com/primitivesystemsdev/examples/tree/1d4ca290eee96e4ee0a0c4acefd8422429becc4a/skills/first-fastapi-worker) · `"first-fastapi-worker@1d4ca290eee96e4ee0a0c4acefd8422429becc4a"` |
| Pinned guide for `skills-v1.23.0` | [`a6fbdea1`](https://github.com/primitivesystemsdev/examples/tree/a6fbdea1405ff03a424fd40a59d3da83f0041d4f/skills/first-fastapi-worker) · `"first-fastapi-worker@a6fbdea1405ff03a424fd40a59d3da83f0041d4f"` |
| Pinned guide for `skills-v1.22.0` | [`2051452c`](https://github.com/primitivesystemsdev/examples/tree/2051452c2abb4de0364ffe7305ead19b773d03f9/skills/first-fastapi-worker) · `"first-fastapi-worker@2051452c2abb4de0364ffe7305ead19b773d03f9"` |
| Pinned guide for `skills-v1.21.0` | [`e9fb9639`](https://github.com/primitivesystemsdev/examples/tree/e9fb9639b8a8b7717fdd76c36bb5f99cda22e191/skills/first-fastapi-worker) · `"first-fastapi-worker@e9fb9639b8a8b7717fdd76c36bb5f99cda22e191"` |
| Pinned guide for `skills-v1.20.0` | [`0519b5bf`](https://github.com/primitivesystemsdev/examples/tree/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/skills/first-fastapi-worker) · `"first-fastapi-worker@0519b5bfbf3d85bc0c60209a27fa8f81e899cce5"` |
| Pinned guide for `skills-v1.19.0` | [`177b74af`](https://github.com/primitivesystemsdev/examples/tree/177b74af27e7db37629fa8f1ee4560218b68e738/skills/first-fastapi-worker) · `"first-fastapi-worker@177b74af27e7db37629fa8f1ee4560218b68e738"` |
| Pinned guide for `skills-v1.18.0` | [`8800d712`](https://github.com/primitivesystemsdev/examples/tree/8800d7122cbdd03a14dc673cb9f4a569fc12303a/skills/first-fastapi-worker) · `"first-fastapi-worker@8800d7122cbdd03a14dc673cb9f4a569fc12303a"` |
| Pinned guide for `skills-v1.17.0` | [`bf1c6ba7`](https://github.com/primitivesystemsdev/examples/tree/bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d/skills/first-fastapi-worker) · `"first-fastapi-worker@bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d"` |
| Pinned guide for `skills-v1.16.0` | [`79c181cd`](https://github.com/primitivesystemsdev/examples/tree/79c181cd83125861446784131e7aca853a30f7d7/skills/first-fastapi-worker) · `"first-fastapi-worker@79c181cd83125861446784131e7aca853a30f7d7"` |
| Pinned guide for `skills-v1.15.0` | [`e468c1d4`](https://github.com/primitivesystemsdev/examples/tree/e468c1d48883b3864a82cbc10b29fec8a86ce637/skills/first-fastapi-worker) · `"first-fastapi-worker@e468c1d48883b3864a82cbc10b29fec8a86ce637"` |
| Pinned guide for `skills-v1.14.0` | [`9151a0cc`](https://github.com/primitivesystemsdev/examples/tree/9151a0cc2e337bb39be06ed833c7dce0af6264a2/skills/first-fastapi-worker) · `"first-fastapi-worker@9151a0cc2e337bb39be06ed833c7dce0af6264a2"` |
| Pinned guide for `skills-v1.13.0` | [`a4062eed`](https://github.com/primitivesystemsdev/examples/tree/a4062eed725394187d71ed4c7b79816a1f7a12ce/skills/first-fastapi-worker) |
| Pinned guide for `skills-v1.12.0` | [`9e70ede4`](https://github.com/primitivesystemsdev/examples/tree/9e70ede4eef3ab1567b36ca0240359aa7f45ee0a/skills/first-fastapi-worker) |
| Pinned guide for `skills-v1.11.0` | [`c0c98865`](https://github.com/primitivesystemsdev/examples/tree/c0c98865c6935b6dadf50b9fca12bc23000b610f/skills/first-fastapi-worker) |
| Forecast and PDF with local receipt recovery | [`534e444b`](https://github.com/primitivesystemsdev/examples/tree/534e444b6ec5ee6e6693484d974293cac0628af3/skills/first-fastapi-worker) |
| Editable Python project from Git | [`25fed65c`](https://github.com/primitivesystemsdev/examples/tree/25fed65ceb413ca22fd320588ea12ecb456d1f66/skills/first-fastapi-worker) |
| Worker that waits for approval and an optional PDF | [`148c67dd`](https://github.com/primitivesystemsdev/examples/tree/148c67ddc86b4c6aad49a8094ce1ce98913b7b82/skills/first-fastapi-worker) |
| Standalone Python worker | [`6c2f9ded`](https://github.com/primitivesystemsdev/examples/tree/6c2f9ded1c57ded2e94e6a9c85f4452219f444d8/skills/first-fastapi-worker) |
| Bounded status wait | [`6a5f6e8a`](https://github.com/primitivesystemsdev/examples/tree/6a5f6e8ae0cab8fb157c0d2899f8afd0b7b78ff3/skills/first-fastapi-worker) |
| Release `skills-v1.3.0` | [`fd1b5684`](https://github.com/primitivesystemsdev/examples/tree/fd1b56840aad172ef34a35e027b53aaaa49294f1/skills/first-fastapi-worker) |
| First FastAPI guide | [`50db53f8`](https://github.com/primitivesystemsdev/examples/tree/50db53f8d287480c61f5c3dd571ea19a34c8548e/skills/first-fastapi-worker) |

Try asking “Start the worker before I approve the forecast. Can I stop FastAPI after the 202 and still download the PDF? Show the steps before installing anything.” On a status check, HTTP 200 can still mean `pending`. Check the body for `succeeded` and compare the result with the direct call.

If the approval reply is lost, [check the local receipt](../skills/first-fastapi-worker/SKILL.md#recover-without-a-second-request) in the original project. Keep the revision you saved before approval. Stop if it changed or if you cannot confirm approval.

## Build a first CSV export worker

For a serverless app with temporary disk, [start with two routes](#can-a-forecast-finish-after-the-tab-closes). The [standalone Node guide](../skills/first-node-csv-worker/SKILL.md#approve-a-forecast-and-check-it-later) uses an offline example. Keep the local CSV queue below on persistent disk.

Before you choose a queue, [try six reports in your browser](https://primitivesystemsdev.github.io/examples/). Then ask your agent to [replay your own timings](how-many-background-workers.md#use-your-own-timings) and explain which report misses its deadline. Test the proposed worker count with the real calculation.

Check the app and worker runtimes before following a pinned guide. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, even if an older copy allows an earlier version. [Node 26 security update](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).

Have a function already? [Try one known input](../skills/first-node-csv-worker/SKILL.md#use-an-existing-typescript-or-javascript-function). Save it, exit and [check the answer in a second terminal](../skills/first-node-csv-worker/SKILL.md#finish-after-the-caller-exits) before wiring up HTTP. For a request your app already sent, [check the original route](../skills/first-node-csv-worker/SKILL.md#check-a-job-or-a-lost-http-reply).

Using VS Code? [Try five manual tasks](../skills/first-node-csv-worker/SKILL.md#run-a-first-typescript-worker-in-vs-code) with GitHub CLI. Open the generated `invoice-worker/` folder itself. If you closed VS Code after saving, reopen that folder and run `primitive-confirm` to check `editor-demo`. The terminal example uses a different ID.

**Need the result after the tab closes?** [Try one approval POST and a separate status GET](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/next.md) in Next.js. The [Node guide](../skills/first-node-csv-worker/SKILL.md#approve-a-forecast-and-check-it-later) includes the offline check. An app with temporary disk needs a durable store before it can promise a saved result.

Use [this skill](../skills/first-node-csv-worker/SKILL.md) for [a first worker in an empty folder](first-worker.md#start-without-a-function), a CSV export or an [existing TypeScript or JavaScript calculation](../examples/own-function/README.md). Try a [temporary CSV retry](../skills/first-node-csv-worker/SKILL.md#try-a-csv-retry-before-changing-the-project) before you create a project. Guides 1.32.0 through 1.34.0 use first-worker 0.29.0 for this trial. Guides 1.33.0 and 1.34.0 use 0.30.0 to [stage and compare a report from a named queue](../skills/first-node-csv-worker/SKILL.md#recover-or-change-the-function). In 1.34.0, [check where a job can run](../skills/first-node-csv-worker/SKILL.md) with 0.32.0. All other npm commands in guides 1.26.0 through 1.34.0 use 0.26.0. Versions 1.24.0 and 1.25.0 use 0.25.0. In 1.23.0, the function uses 0.23.0, invoices use 0.21.0, separate data directories use 0.20.0, and forecasts and CSV exports use 0.19.3.

[Save an invoice and close the terminal](../skills/first-node-csv-worker/SKILL.md#start-with-an-editable-typescript-example). Open a new one, confirm the original input and finish just that job. With 1.24.0 or later you can then [compare the 250-cent result](../skills/first-node-csv-worker/SKILL.md#compare-the-invoice-offline) without changing the input or uploading it.

Before saving work, [check that Node can load the function](../skills/first-node-csv-worker/SKILL.md#use-an-existing-typescript-or-javascript-function) outside your app.

Choosing a worker for a serverless app? [Try the stock forecast](../skills/first-node-csv-worker/SKILL.md#forecast-stock-for-a-serverless-app) on your machine. Check the staged copy against the saved answer before deploying anything.

Save a SQLite request, close the caller and check the stored result before retrying. If a request fails, stop. An older result can still exist under that ID. Choose a fresh ID for different input. In a new project, you can [test an invoice API](first-worker.md#recover-a-lost-http-reply) by dropping the POST reply. Confirm the original ID and ordered amounts before polling. A GET by ID alone can return an earlier total. Keep 0.6.x queues on Node 24. Installing the skill copies one guide. You decide when to [create the worker](first-worker.md#keep-a-worker-you-can-edit).

If you lose the reply to a command-line request, [check whether it saved](../skills/first-node-csv-worker/SKILL.md#did-the-request-save) before submitting again. Function and invoice workers generated by 0.11.0 or later have a `confirm` command that compares the ID, exact input bytes and job definition without saving anything. Read the JSON `status`. Continue only on `pending` or `succeeded`. A `conflict` also exits 0, so never chain `confirm` to another command with `&&`. Older workers have no `confirm`, and installing this guide or a newer CLI won't add it. Keep their original files and queue.

Using Docker? [Keep the queue on a volume](../skills/first-node-csv-worker/SKILL.md#keep-the-queue-when-a-container-is-replaced) before replacing a container. Check for saved jobs first. The `--separate-state` option works only for new function or invoice workers. Run `prepare-state` once for a verified new queue, never to recover a request.

Using Factory Droid? [Pin the guide in your project manifest](#pin-the-node-guide-in-packagejson).

Using Copilot CLI? [Install the Node guide from a checkout or verify the copy Copilot sees](#check-the-node-guide-in-copilot-cli).

From a trusted project, preview the guide with [GitHub CLI](https://cli.github.com/manual/gh_skill_preview). Use version 2.94.0 for the metadata check. Set `client` to match your editor.

- [Cursor](https://cursor.com/docs/context/skills) (`cursor`), [OpenCode](https://opencode.ai/docs/skills/) (`opencode`), [Amp](#check-which-worker-guide-amp-sees) (`amp`), Codex (`codex`) and GitHub Copilot (`github-copilot`) share one project copy in `.agents/skills/first-node-csv-worker/`.
- Claude Code (`claude-code`) uses `.claude/skills/first-node-csv-worker/`.
- [Kiro CLI](#use-a-worker-in-kiro-cli) (`kiro-cli`) uses `.kiro/skills/first-node-csv-worker/`.
- [Junie, Devin Local, Cline and Gemini CLI](#find-the-guide-in-your-editor) use the directory shown in the table.

```sh
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
skill=first-node-csv-worker
client=codex
gh skill preview primitivesystemsdev/examples "skills/$skill@$rev"
```

Look for **Run a Node.js calculation or CSV export after a restart**. GitHub CLI 2.94.0 can wrap the preview at 80 columns, even inside `first-worker`. Copy commands from the [reviewed source](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/first-node-csv-worker/SKILL.md).

[Install](https://cli.github.com/manual/gh_skill_install) once per directory. If the guide is already there, skip installation and verify the existing copy below.

```sh
gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --scope project --agent "$client"
```

Run `gh skill list --scope project --agent "$client"` to check placement. If your editor shows a different guide, check for another `first-node-csv-worker` in `.cursor/skills`, `.opencode/skills` or `.claude/skills`. For the [Grok Build terminal UI](#use-the-node-guide-in-grok-build), check discovery with `grok inspect`.

Try the TypeScript example in an empty project. The guide covers one job, a worker that keeps running while the app restarts and reading the result from a later request. With `--pin`, `gh skill update` skips this skill. In a new session, try “I have an empty folder and Node.js. Build a first TypeScript worker. Use the invoice example, show me the preview and check the same answer after restarting. Ask before downloading or running code.”

To check the installed guide and GitHub metadata, run this from an up-to-date checkout of the examples, replacing `../my-app` with your project. Keep the same shell for the variables above. To remove a fresh install, undo just the directory it created.

```sh
node examples/verify-skills.mjs --offline --gh-installed ../my-app "$skill@$rev" "$client"
```

For [OpenCode V2](https://opencode.ai/docs/skills/#precedence), use `client=opencode` in the check above. OpenCode can load another file even when the GitHub copy matches. Look for `.opencode/skills/first-node-csv-worker.md` or `.opencode/skills/team/first-node-csv-worker/SKILL.md`. Both use the same ID regardless of the display name. Review conflicting paths with your team before replacing anything. Keep one definition.

The verifier checks this project’s `.agents/skills` and `.opencode/skills` without following links. It cannot tell which guide is active. Check ancestor projects, `~/.config/opencode/skills`, explicit `skills` sources and the agent’s permissions separately. To load the reviewed guide in OpenCode V2, mention `@first-node-csv-worker`.

If you installed without `--pin` and the file has no `github-pinned` field, replace `"$skill@$rev"` in the check above with the selector for its `github-ref`.

| `github-ref` | Selector |
| --- | --- |
| `refs/tags/skills-v1.34.0` | `"first-node-csv-worker@skills-v1.34.0"` |
| `refs/tags/skills-v1.33.0` | `"first-node-csv-worker@skills-v1.33.0"` |
| `refs/tags/skills-v1.32.0` | `"first-node-csv-worker@skills-v1.32.0"` |
| `refs/tags/skills-v1.31.0` | `"first-node-csv-worker@skills-v1.31.0"` |
| `refs/tags/skills-v1.30.0` | `"first-node-csv-worker@skills-v1.30.0"` |
| `refs/tags/skills-v1.29.0` | `"first-node-csv-worker@skills-v1.29.0"` |
| `refs/tags/skills-v1.28.0` | `"first-node-csv-worker@skills-v1.28.0"` |
| `refs/tags/skills-v1.27.0` | `"first-node-csv-worker@skills-v1.27.0"` |
| `refs/tags/skills-v1.26.0` | `"first-node-csv-worker@skills-v1.26.0"` |
| `refs/tags/skills-v1.25.0` | `"first-node-csv-worker@skills-v1.25.0"` |
| `refs/tags/skills-v1.24.0` | `"first-node-csv-worker@skills-v1.24.0"` |
| `refs/tags/skills-v1.23.0` | `"first-node-csv-worker@skills-v1.23.0"` |
| `refs/tags/skills-v1.22.0` | `"first-node-csv-worker@skills-v1.22.0"` |
| `refs/tags/skills-v1.21.0` | `"first-node-csv-worker@skills-v1.21.0"` |
| `refs/tags/skills-v1.20.0` | `"first-node-csv-worker@skills-v1.20.0"` |
| `refs/tags/skills-v1.19.0` | `"first-node-csv-worker@skills-v1.19.0"` |
| `refs/tags/skills-v1.18.0` | `"first-node-csv-worker@skills-v1.18.0"` |
| `refs/tags/skills-v1.17.0` | `"first-node-csv-worker@skills-v1.17.0"` |
| `refs/tags/skills-v1.16.0` | `"first-node-csv-worker@skills-v1.16.0"` |
| `refs/tags/skills-v1.15.0` | `"first-node-csv-worker@skills-v1.15.0"` |
| `refs/tags/skills-v1.14.0` | `"first-node-csv-worker@skills-v1.14.0"` |
| `refs/tags/skills-v1.13.0` | `"first-node-csv-worker@skills-v1.13.0"` |
| `refs/tags/skills-v1.12.0` | `"first-node-csv-worker@skills-v1.12.0"` |
| `refs/tags/skills-v1.11.0` | `"first-node-csv-worker@skills-v1.11.0"` |
| `refs/tags/skills-v1.10.0` | `"first-node-csv-worker@skills-v1.10.0"` |

For an earlier GitHub CLI install, check its original selector in place of `"$skill@$rev"` before upgrading.

| Installed from | Selector |
| --- | --- |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/cc412ece945e0d97b95ef4268c59c0c6e9ca9896/skills/first-node-csv-worker/SKILL.md) for `skills-v1.33.0` | `"first-node-csv-worker@cc412ece945e0d97b95ef4268c59c0c6e9ca9896"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/0ed9f8dd3c554dc2d35420c3a279f4fceecbd982/skills/first-node-csv-worker/SKILL.md) for `skills-v1.32.0` | `"first-node-csv-worker@0ed9f8dd3c554dc2d35420c3a279f4fceecbd982"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/99ba210e9deef9ef9806b7b00c817ae5c70b77cf/skills/first-node-csv-worker/SKILL.md) for `skills-v1.31.0` | `"first-node-csv-worker@99ba210e9deef9ef9806b7b00c817ae5c70b77cf"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/fb180ff9bdf385f9ad094418c2cef8fc50155b56/skills/first-node-csv-worker/SKILL.md) for `skills-v1.30.0` | `"first-node-csv-worker@fb180ff9bdf385f9ad094418c2cef8fc50155b56"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/fceb35aa7c98e2a50b927c4b143e514a0c793ff1/skills/first-node-csv-worker/SKILL.md) for `skills-v1.29.0` | `"first-node-csv-worker@fceb35aa7c98e2a50b927c4b143e514a0c793ff1"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/d60d3f115d0c3ddbb2736867ce381280052f75ac/skills/first-node-csv-worker/SKILL.md) for `skills-v1.28.0` | `"first-node-csv-worker@d60d3f115d0c3ddbb2736867ce381280052f75ac"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/ae46968be765a4577c1ed9eb2e9374cc815ded3f/skills/first-node-csv-worker/SKILL.md) for `skills-v1.27.0` | `"first-node-csv-worker@ae46968be765a4577c1ed9eb2e9374cc815ded3f"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/fb45144eec3a28daaca860682dd626c4e725a45d/skills/first-node-csv-worker/SKILL.md) for `skills-v1.26.0` | `"first-node-csv-worker@fb45144eec3a28daaca860682dd626c4e725a45d"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/63222517eca4e6791fbdef9304efe8ff0d26ed83/skills/first-node-csv-worker/SKILL.md) for `skills-v1.25.0` | `"first-node-csv-worker@63222517eca4e6791fbdef9304efe8ff0d26ed83"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/1d4ca290eee96e4ee0a0c4acefd8422429becc4a/skills/first-node-csv-worker/SKILL.md) for `skills-v1.24.0` | `"first-node-csv-worker@1d4ca290eee96e4ee0a0c4acefd8422429becc4a"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/a6fbdea1405ff03a424fd40a59d3da83f0041d4f/skills/first-node-csv-worker/SKILL.md) for `skills-v1.23.0` | `"first-node-csv-worker@a6fbdea1405ff03a424fd40a59d3da83f0041d4f"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/2051452c2abb4de0364ffe7305ead19b773d03f9/skills/first-node-csv-worker/SKILL.md) for `skills-v1.22.0` | `"first-node-csv-worker@2051452c2abb4de0364ffe7305ead19b773d03f9"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/e9fb9639b8a8b7717fdd76c36bb5f99cda22e191/skills/first-node-csv-worker/SKILL.md) for `skills-v1.21.0` | `"first-node-csv-worker@e9fb9639b8a8b7717fdd76c36bb5f99cda22e191"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/0519b5bfbf3d85bc0c60209a27fa8f81e899cce5/skills/first-node-csv-worker/SKILL.md) for `skills-v1.20.0` | `"first-node-csv-worker@0519b5bfbf3d85bc0c60209a27fa8f81e899cce5"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/177b74af27e7db37629fa8f1ee4560218b68e738/skills/first-node-csv-worker/SKILL.md) for `skills-v1.19.0` | `"first-node-csv-worker@177b74af27e7db37629fa8f1ee4560218b68e738"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/8800d7122cbdd03a14dc673cb9f4a569fc12303a/skills/first-node-csv-worker/SKILL.md) for `skills-v1.18.0` | `"first-node-csv-worker@8800d7122cbdd03a14dc673cb9f4a569fc12303a"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d/skills/first-node-csv-worker/SKILL.md) for `skills-v1.17.0` | `"first-node-csv-worker@bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/79c181cd83125861446784131e7aca853a30f7d7/skills/first-node-csv-worker/SKILL.md) for `skills-v1.16.0` | `"first-node-csv-worker@79c181cd83125861446784131e7aca853a30f7d7"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/e468c1d48883b3864a82cbc10b29fec8a86ce637/skills/first-node-csv-worker/SKILL.md) for `skills-v1.15.0` | `"first-node-csv-worker@e468c1d48883b3864a82cbc10b29fec8a86ce637"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/9151a0cc2e337bb39be06ed833c7dce0af6264a2/skills/first-node-csv-worker/SKILL.md) for `skills-v1.14.0` | `"first-node-csv-worker@9151a0cc2e337bb39be06ed833c7dce0af6264a2"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/a4062eed725394187d71ed4c7b79816a1f7a12ce/skills/first-node-csv-worker/SKILL.md) for `skills-v1.13.0` | `"$skill@a4062eed725394187d71ed4c7b79816a1f7a12ce"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/9e70ede4eef3ab1567b36ca0240359aa7f45ee0a/skills/first-node-csv-worker/SKILL.md) for `skills-v1.12.0` | `"$skill@9e70ede4eef3ab1567b36ca0240359aa7f45ee0a"` |
| The [pinned Node guide](https://github.com/primitivesystemsdev/examples/blob/68d77cadbb8e95343736f5e047e7ab6310befa3d/skills/first-node-csv-worker/SKILL.md) for `skills-v1.10.0` and `skills-v1.11.0` | `"$skill@68d77cadbb8e95343736f5e047e7ab6310befa3d"` |
| The Node guide in `skills-v1.9.0` | `"$skill@534e444b6ec5ee6e6693484d974293cac0628af3"` |
| The Node guide in `skills-v1.8.0` | `"$skill@3a580cbc86d1ae1593cc221f2b6396f962a45d27"` |
| The Node guide in `skills-v1.7.0` | `"$skill@dc3d891089a99230e4cf12d26c458ae566381e9a"` |
| The Node guide in `skills-v1.6.1` | `"$skill@d92ffdf158c1d4b8489da6ce2666380d10ac131e"` |
| The Node guide in `skills-v1.6.0` | `"$skill@6f426ade07cccdab13e992e48a5dd99c4f54a741"` |
| The Node guide in `skills-v1.5.0` | `"$skill@b96c2c8d94c9c7cdaf73ae0279e6864da6e80b3a"` |
| The Node guide in `skills-v1.4.0` | `"$skill@3ef71ca704c01729cf5f52e17029252ef7c1c2fc"` |
| The Node guide in `skills-v1.2.0` and `skills-v1.3.0` | `"$skill@264ef394656c39d15d70ad373f37b7743a7a31be"` |
| The commit in the `skills-v1.1.0` guide | `"$skill@8f6e0a1c22a05813a5874589dac04fca12fd3eb0"` |
| The commit in the `skills-v1.0.1` guide | `"$skill"` |
| The `skills-v1.0.1` release tag | `"$skill@skills-v1.0.1"` |

Stop on a mismatch or local edits. Stage the replacement outside your project and check it before changing any files.

```sh
stage=$(mktemp -d) &&
gh skill install primitivesystemsdev/examples "skills/$skill" --pin "$rev" --dir "$stage/.agents/skills" &&
node examples/verify-skills.mjs --offline --gh-installed "$stage" "$skill@$rev" codex
```

Review the staged `$stage/.agents/skills/first-node-csv-worker/SKILL.md`. Back up the old file outside the project, replace only that file in the chosen client's folder and repeat the project check. If verification fails, restore the backup. Leave other skills alone.

For a plain copy instead, see the [skills CLI commands](../README.md#install-the-first-nodejs-worker-skill-in-your-project).

## Use the Node guide in Grok Build

The [Agents Window](https://docs.grok.com/build/agents-window/skills) reads project skills in `.agents/skills/` and `.cursor/skills/`. For the [terminal UI](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-pager/docs/user-guide/08-skills.md#viewing-skill-details), run `grok inspect` from your trusted project first. Keep the report private. The terminal also checks `.agents/skills/`. If it already lists `first-node-csv-worker`, check its source and whether it’s enabled before adding a second copy.

If the guide is missing, [review the file](../skills/first-node-csv-worker/SKILL.md) and the destination directory first. From this checkout, replace `../my-app` with the path to your project. The second `mkdir` stops if the skill directory already exists.

```sh
project=../my-app
skill=first-node-csv-worker
test -d "$project" &&
mkdir -p "$project/.grok/skills" &&
mkdir "$project/.grok/skills/$skill" &&
cp "skills/$skill/SKILL.md" "$project/.grok/skills/$skill/" &&
node examples/verify-skills.mjs --offline --worker-source "$project" grok
```

Expect `grok first-node-csv-worker matches`. Back in your project, use `grok inspect` to check which copy is enabled. In a new session, ask “Can a CSV export finish after I close the terminal? Show me how to try that locally before changing the app.” Review the proposed commands before running them.

## Pin the Node guide in package.json

If your team uses [`skills sync`](https://github.com/vercel-labs/skills/blob/248fea646fa7fdc2ebee05b7c083550047bc884b/docs/commands.md#skills-sync), you can share a reviewed worker guide without a GitHub login. Install the guide independently of the SDK or first-worker npm package.

Review [the pinned file](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/first-node-csv-worker/SKILL.md). In a trusted project without an existing copy, merge this field into `package.json`. Keep other entries.

```json
{
  "skills": [{
    "source": "primitivesystemsdev/examples",
    "ref": "ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba",
    "skills": ["first-node-csv-worker"]
  }]
}
```

For [Factory Droid](https://docs.factory.com/harness/skills#where-skills-live), run this from the project root with Git, Node 24.24+ on 24.x and npm 11. It downloads the installer and fetches the public Git source. Preview the change first.

```sh
npx --workspaces=false --ignore-scripts skills@1.12.2 sync --agent droid --copy \
  --include '.#first-node-csv-worker' --no-cleanup --no-gitignore --no-config --no-telemetry --dry-run
```

Look for `primitivesystemsdev/examples` under **Sync Summary**. The initial `No skills found` can refer only to installed packages. If the plan matches, repeat without `--dry-run`. Confirm the prompt after reviewing the plan. Create the first lock locally. In CI, version 1.12.2 expects an existing lock. Review `skills-lock.json` and `.agents/skills/first-node-csv-worker/SKILL.md`.

In a fresh checkout with the reviewed `package.json` and `skills-lock.json`, replace `--dry-run` with `--frozen-lockfile` and confirm the restore. Look for `Installed first-node-csv-worker`. A frozen sync can leave an edited local copy in place.

**In CI, verify the file even when sync exits 0.** With no input, version 1.12.2 can stop at `Proceed with sync?` and exit 0 without installing the guide. For an approved unattended restore, add `--yes` and run the [standalone verifier](../examples/verify-skills.mjs) saved in the parent folder. It checks the declaration, lock and file bytes offline.

```sh
npx --workspaces=false --ignore-scripts skills@1.12.2 sync --agent droid --copy \
  --include '.#first-node-csv-worker' --no-cleanup --no-gitignore --no-config --no-telemetry \
  --frozen-lockfile --yes &&
node ../verify-skills.mjs --offline --synced-worker ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
```

For a retained copy, replace the commit after `--synced-worker` with its original pin. Use `cc412ece945e0d97b95ef4268c59c0c6e9ca9896` for `skills-v1.33.0`, `0ed9f8dd3c554dc2d35420c3a279f4fceecbd982` for `skills-v1.32.0`, `99ba210e9deef9ef9806b7b00c817ae5c70b77cf` for `skills-v1.31.0`, `fb180ff9bdf385f9ad094418c2cef8fc50155b56` for `skills-v1.30.0`, `fceb35aa7c98e2a50b927c4b143e514a0c793ff1` for `skills-v1.29.0`, `d60d3f115d0c3ddbb2736867ce381280052f75ac` for `skills-v1.28.0`, `ae46968be765a4577c1ed9eb2e9374cc815ded3f` for `skills-v1.27.0`, `fb45144eec3a28daaca860682dd626c4e725a45d` for `skills-v1.26.0`, `63222517eca4e6791fbdef9304efe8ff0d26ed83` for `skills-v1.25.0`, `1d4ca290eee96e4ee0a0c4acefd8422429becc4a` for `skills-v1.24.0`, `a6fbdea1405ff03a424fd40a59d3da83f0041d4f` for `skills-v1.23.0`, `2051452c2abb4de0364ffe7305ead19b773d03f9` for `skills-v1.22.0`, `e9fb9639b8a8b7717fdd76c36bb5f99cda22e191` for `skills-v1.21.0`, `0519b5bfbf3d85bc0c60209a27fa8f81e899cce5` for `skills-v1.20.0`, `177b74af27e7db37629fa8f1ee4560218b68e738` for `skills-v1.19.0`, `8800d7122cbdd03a14dc673cb9f4a569fc12303a` for `skills-v1.18.0`, `bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d` for `skills-v1.17.0`, `79c181cd83125861446784131e7aca853a30f7d7` for `skills-v1.16.0`, `e468c1d48883b3864a82cbc10b29fec8a86ce637` for `skills-v1.15.0`, `9151a0cc2e337bb39be06ed833c7dce0af6264a2` for `skills-v1.14.0`, `a4062eed725394187d71ed4c7b79816a1f7a12ce` for `skills-v1.13.0`, `9e70ede4eef3ab1567b36ca0240359aa7f45ee0a` for `skills-v1.12.0`, `68d77cadbb8e95343736f5e047e7ab6310befa3d` for `skills-v1.10.0` or `skills-v1.11.0`, or `534e444b6ec5ee6e6693484d974293cac0628af3` for `skills-v1.9.0`. The declaration, lock and file must all match that revision.

Stop on a mismatch. Open `/skills` in Droid and check that **Effective** shows this copy as **Enabled**. Ask to preview the invoice total and compare it with the saved result after the caller exits. Confirm any downloads or execution separately.

## Check the Node guide in Copilot CLI

GitHub CLI installs the guide in `.agents/skills/`. [Copilot CLI checks
`.github/skills/` first](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference#skill-locations).
That can leave an older guide in use even when the GitHub CLI copy passes verification.

From the root of a trusted project, point `examples` at a reviewed checkout of
this repository. Start by checking for an existing `first-node-csv-worker`.

```sh
examples=../examples
copilot skill list
```

If the guide is already installed, skip to verification. For a fresh project
with no copy, review [the single Markdown file](../skills/first-node-csv-worker/SKILL.md)
from [the pinned commit](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/first-node-csv-worker/SKILL.md).
Use [Copilot's project install](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference#managing-skills-non-interactively)
with the **file**. Passing a directory registers a custom source instead.

```sh
copilot skill add --project "$examples/skills/first-node-csv-worker/SKILL.md"
```

Verify the copy Copilot lists before invoking it. The check runs locally
without a worker or model. For a source copy, offline ZIP or GitHub CLI
install pinned to a commit, use the reviewed commit.

```sh
copilot skill list --json | node "$examples/examples/verify-skills.mjs" --offline --copilot-worker ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
```

If [GitHub CLI](https://cli.github.com/manual/gh_skill_install) picked a release
automatically, keep that installation. For `github-ref: refs/tags/skills-v1.34.0`
with no `github-pinned` field, review [the release](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.34.0)
and use its tag instead. This checks the full file in `.agents/skills/`, including
the release metadata. For earlier releases, find the matching row in the
[Node guide table](#build-a-first-csv-export-worker). Pass only the tag
starting with `skills-v` to `--copilot-worker`.

```sh
copilot skill list --json | node "$examples/examples/verify-skills.mjs" --offline --copilot-worker skills-v1.34.0
```

To check an older commit, replace the commit after `--copilot-worker` with its original pin. Use `cc412ece945e0d97b95ef4268c59c0c6e9ca9896` for `skills-v1.33.0`, `0ed9f8dd3c554dc2d35420c3a279f4fceecbd982` for `skills-v1.32.0`, `99ba210e9deef9ef9806b7b00c817ae5c70b77cf` for `skills-v1.31.0`, `fb180ff9bdf385f9ad094418c2cef8fc50155b56` for `skills-v1.30.0`, `fceb35aa7c98e2a50b927c4b143e514a0c793ff1` for `skills-v1.29.0`, `d60d3f115d0c3ddbb2736867ce381280052f75ac` for `skills-v1.28.0`, `ae46968be765a4577c1ed9eb2e9374cc815ded3f` for `skills-v1.27.0`, `fb45144eec3a28daaca860682dd626c4e725a45d` for `skills-v1.26.0`, `63222517eca4e6791fbdef9304efe8ff0d26ed83` for `skills-v1.25.0`, `1d4ca290eee96e4ee0a0c4acefd8422429becc4a` for `skills-v1.24.0`, `a6fbdea1405ff03a424fd40a59d3da83f0041d4f` for `skills-v1.23.0`, `2051452c2abb4de0364ffe7305ead19b773d03f9` for `skills-v1.22.0`, `e9fb9639b8a8b7717fdd76c36bb5f99cda22e191` for `skills-v1.21.0`, `0519b5bfbf3d85bc0c60209a27fa8f81e899cce5` for `skills-v1.20.0`, `177b74af27e7db37629fa8f1ee4560218b68e738` for `skills-v1.19.0`, `8800d7122cbdd03a14dc673cb9f4a569fc12303a` for `skills-v1.18.0`, `bf1c6ba766ce66b83b6e32142b4db3c7a6c1696d` for `skills-v1.17.0`, `79c181cd83125861446784131e7aca853a30f7d7` for `skills-v1.16.0`, `e468c1d48883b3864a82cbc10b29fec8a86ce637` for `skills-v1.15.0`, `9151a0cc2e337bb39be06ed833c7dce0af6264a2` for `skills-v1.14.0`, `a4062eed725394187d71ed4c7b79816a1f7a12ce` for `skills-v1.13.0`, `9e70ede4eef3ab1567b36ca0240359aa7f45ee0a` for `skills-v1.12.0`, `68d77cadbb8e95343736f5e047e7ab6310befa3d` for `skills-v1.10.0` or `skills-v1.11.0`, or `534e444b6ec5ee6e6693484d974293cac0628af3` for `skills-v1.9.0`.

Expect one enabled project guide under `.github/skills/` or `.agents/skills/`.
Use the pinned guide, the matching [offline ZIP](offline-skills.md) with its
license under `.agents/`, or the verified GitHub CLI 2.94.0 copy. GitHub CLI’s
`--from-local` adds a machine-specific path, so that copy will fail this check.
If the check fails, inspect `/skills info first-node-csv-worker` in Copilot
and review any duplicate, disabled or changed copy before proceeding.
The CLI listing cannot confirm what an existing session has loaded.

In a fresh session, try `/first-node-csv-worker` and ask to test the
[0.21.0 invoice example](first-worker.md#recover-a-lost-http-reply) after a
lost HTTP reply. Ask to see the commands before any downloads or file creation.

## Use a worker in Kiro CLI

[Kiro CLI 3.7.1 and later](https://kiro.dev/docs/skills/) can reuse a project guide in `.agents/skills/`. Keep its original verification steps. If the same name appears in `.kiro/skills/`, Kiro uses that copy first.

For a fresh install, replace `client=codex` with `client=kiro-cli` in the [Node](#build-a-first-csv-export-worker) or [FastAPI](#try-a-first-fastapi-worker) steps above. Keep that value for the offline check.

After verification, start a fresh session at the project root and type `/` to find `/first-node-csv-worker` or `/first-fastapi-worker`. Try “Show me how to finish a report after the caller exits. Ask before downloading anything or running commands.”

If a [custom agent](https://kiro.dev/docs/custom-agents/configuration-reference/#resources-field) excludes default resources, add only the reviewed guide to its existing `resources` list. For example, the Node guide installed with `client=kiro-cli` uses `skill://.kiro/skills/first-node-csv-worker/SKILL.md`. Keep the agent’s existing permissions.

## Compare worker counts in Claude Code

A report takes 90 seconds and the request times out after 10. [Check where it could run](../plugins/worker-planner/README.md#choose-where-a-report-runs) with `choose_worker_placement`. A team with an existing queue can [compare worker counts](../plugins/worker-planner/README.md#try-six-synthetic-jobs) against a deadline instead. Version 1.1.0 of Worker Planner downloads an unsigned desktop bundle from GitHub. Both tools run locally and start no jobs. Share only facts and timings you can send to your model provider.

## Build a worker in Claude Code

Choose one plugin. `worker-quickstart` has the [single restart and recovery skill](../examples/first-worker-plugin/skills/add-background-job/SKILL.md) used by Codex and Copilot CLI. In Claude Code, `first-worker` is the [worker guides](#use-the-worker-guides).

Review the [catalog](../.claude-plugin/marketplace.json). With permission to download it and change local settings, run this in a trusted project. If you already use this catalog, replace the first command with `claude plugin marketplace update primitive-tools`.

```sh
claude plugin marketplace add --scope local https://github.com/primitivesystemsdev/examples.git
claude plugin list --available --json
```

The catalog can also show up in other projects. The install below enables the skill only here. Claude Code can add a Git ignore entry for local settings.

### Try one job after a restart

Look for `worker-quickstart@primitive-tools` version `1.0.11` from `./examples/first-worker-plugin`. To enable it just for you in this project, run

```sh
claude plugin install --scope local worker-quickstart@primitive-tools
claude plugin details worker-quickstart@primitive-tools
```

Expect one skill, `add-background-job`, and no hooks or servers. Installing the plugin starts no worker. In a new Claude Code session, try

```text
/worker-quickstart:add-background-job Can a report finish after my app exits? Ask before downloads, writes or execution. In a new private folder, save one synthetic invoice locally. Exit the caller, confirm the same request from a fresh process, then finish just that ID if pending. Don't deploy anything.
```

The local Node trial uses first-worker 0.28.0. Expect `{"count":3,"total":250}` in cents. To remove the plugin, run `claude plugin uninstall --scope local worker-quickstart@primitive-tools`. Your files and saved requests stay on disk. If this was your only plugin from the catalog and you added it locally for this trial, remove that entry with `claude plugin marketplace remove --scope local primitive-tools`.

<a id="use-the-four-worker-guides"></a>

### Use the worker guides

Use `first-worker` for a [SQLite export](../skills/first-node-csv-worker/SKILL.md), a [FastAPI forecast](../skills/first-fastapi-worker/SKILL.md), a [Django task after commit](../skills/first-django-worker/SKILL.md), a [Pydantic AI forecast](../skills/first-pydantic-ai-worker/SKILL.md) or an [approved AI SDK tool call](../skills/approved-job-receipt/SKILL.md) whose result the owner can read after closing the chat. If you already installed an individual skill, check for duplicates before adding this plugin.

```sh
claude plugin install --scope local first-worker@primitive-tools
claude plugin details first-worker@primitive-tools
```

Expect five skills, no hooks and no servers. Claude Code saves the selection in `.claude/settings.local.json` and caches the [skills directory](../skills/). This plugin loads only the five implementation skills. The install runs no worker and needs no Primitive key.

In a new session, choose one.

```text
/first-worker:first-node-csv-worker Show me how to test a lost reply with synthetic data. Ask before downloading anything or writing files.
/first-worker:first-fastapi-worker Can I close FastAPI after sending a 202 and finish the forecast in a terminal? Show the steps before installing anything.
/first-worker:first-django-worker My view calls enqueue() but the response still waits. Check the task backend before changing anything.
/first-worker:first-pydantic-ai-worker The buyer closed a Pydantic AI chat before approval. Can the app resume it without repeating the inventory read?
/first-worker:approved-job-receipt My app quit after I clicked Approve. How do I tell if the job started? Use a fake provider and check the submission count after reopening the chat.
```

The [approval demo](../ai-sdk-worker/README.md#what-if-the-app-stops-after-approval) starts four separate Node processes. Only one sends a job. The last process sees a missing receipt and leaves the request alone.

Remove just this plugin with `claude plugin uninstall --scope local first-worker@primitive-tools`.

## Preview one checklist with GitHub CLI

If a worker crashed after writing a file, start with the retry checklist. GitHub CLI 2.94.0 can show the bundled skill when you supply only its name. Include `skills/` to select the standalone file. This preview reads GitHub over the network and leaves the project unchanged.

```sh
rev=1c8d8c0fa3f0806a2dc78775eea4d6eb149e726a
skill=diagnose-job-retries
gh skill preview primitivesystemsdev/examples "skills/$skill@$rev"
```

Look for **Did the retry create two exports?** To review where a slow job should run, set `skill=primitive-background-jobs` and repeat the preview. You can stop here.

To install the file you reviewed, choose `codex` or `claude-code` in the same shell. From the root of a trusted project, first check that the destination is free. Codex shares `.agents/skills/` with other clients. Claude Code uses `.claude/skills/`.

```sh
client=codex
gh skill install primitivesystemsdev/examples "skills/$skill@$rev" --scope project --agent "$client"
```

GitHub CLI adds the source path, revision, repository and tree ID to the file. From an up-to-date checkout of these examples, replace `../my-app` with the project path and check the complete installed file offline. The check expects the pinned revision above and the formatting from GitHub CLI 2.94.0. If it fails, inspect the differences before using the skill.

```sh
node examples/verify-skills.mjs --offline --gh-installed ../my-app "$skill" "$client"
```

To remove it, undo only the new directory for that skill. The separate installation below uses plain copies and a different verification command.

## Compare workers inside a project

If you use Codex or Claude Code, you can add two optional Markdown skills to one trusted project. Read [the workload checklist](../skills/primitive-background-jobs/SKILL.md) and [the retry checklist](../skills/diagnose-job-retries/SKILL.md) first. The skills come from Primitive Systems and describe where its runtime fits. They also cover when to keep your existing worker.

Browse [the two checklists on skills.sh](https://www.skills.sh/primitivesystemsdev/examples). Building a worker instead? [List the repository’s guides and select one for Node.js, FastAPI or Django](../README.md#install-the-first-nodejs-worker-skill-in-your-project).

To install the checklists, run this from the project root. Omit either client you do not use. Installation fetches the skills CLI and the public repository over the network. Review the proposed changes. Stop if an existing skill would be overwritten.

```sh
npx skills@1.11.0 add primitivesystemsdev/examples --skill primitive-background-jobs diagnose-job-retries --agent codex claude-code --copy
```

Look for `SKILL.md` under each selected skill in `.agents/skills/` for Codex or `.claude/skills/` for Claude Code. Review the new files and `skills-lock.json` before committing them. The Markdown contains no executable or hook. Your agent still has its own tool permissions. No project key, server connection or global install is required to use the checklists.

For a byte comparison, use a separate checkout of the examples revision you reviewed. Run this from its root, replacing `../my-app` with the project path. Choose the clients you installed. This check only reads the selected skill files and directory entries. It runs offline.

```sh
node examples/verify-skills.mjs --offline --installed ../my-app codex claude-code
```

Start a fresh conversation in the project. The client chooses whether to load a skill. Ask about the job in your own words and check its assumptions.

| Ask | A useful answer should cover |
| --- | --- |
| “A customer starts our 20-minute TypeScript simulation with three numbers. How can they collect a private CSV after a deploy?” | Compare the current host with a managed job. Explain the budget, persistent request ID, file lifetime and who can download it. [Run the recovery test](../saas-starter/README.md). |
| “Our worker spends most of its time reading millions of live rows. Should we move the export?” | Identify the slow query and the need for database access. The offline job runtime cannot stream that source. |
| “Two retries have the same file digest. Did the customer get two exports?” | Ask for sanitized commit receipts with a shared request ID. A digest alone leaves the count unknown. [Check the counterexample](retry-report.md). |

To remove the checklists, undo only the additions for these two skills and their lock entries. Keep any other skills and restart the client.

## Documentation in your agent

[Copy the JSON for VS Code, Copilot CLI or Gemini CLI](mcp-clients.md) and check a retry estimate without a project key.

| Client | How to find the docs | What you get |
| --- | --- | --- |
| Claude | Find **Primitive Systems Docs** in the [Claude Directory](https://claude.ai/directory/connectors/primitive-systems-docs) or [connect directly](#connect-claude-to-the-public-docs). | A remote connector with five public tools. Use the separate Claude Code instructions below for the bundled skills. |
| An MCP client | Search the [official registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=primitive-systems) for `primitive-systems`. Match `io.github.Catalog-AI/primitive-systems` and use the Streamable HTTP URL `https://primitivesystems.dev/mcp`. | Live lookups of public guides, examples, job limits and cost estimates. No Primitive login or API key is needed. |
| Context7 for product documentation | Select the verified [Primitive Systems](https://context7.com/llmstxt/primitivesystems_dev_llms_txt) with library ID `/llmstxt/primitivesystems_dev_llms_txt`. | Indexed snippets from the [public documentation](https://primitivesystems.dev/llms.txt). Check the current [limits](https://primitivesystems.dev/limits) and [prices](https://primitivesystems.dev/pricing) before planning a deployment. |
| Context7 for working examples | Select [the examples repository](https://context7.com/primitivesystemsdev/examples) by library ID `/primitivesystemsdev/examples`. | TypeScript routes, private CSV downloads and retry tests from this repository. [Run the Next.js and PostgreSQL test](../saas-starter/README.md) before adapting the code. |

To build a first worker, ask how to finish a CSV export after the app exits. If you need the code before the index updates, [run the Node.js template](https://github.com/primitivesystemsdev/node-background-worker) with SQLite.

For a standalone project, see the [Next.js template](https://context7.com/primitivesystemsdev/nextjs-background-jobs) or [TypeScript SDK](https://context7.com/primitivesystemsdev/typescript-sdk) on Context7.

For example, ask “How can a customer start a report, close the tab and download it after a Next.js deploy without another user seeing it?” With the examples library, check the code against the [complete route](../saas-starter/app/api/forecasts/route.ts). A submission key recovers an interrupted request. The signed session and database checks decide who can download the result.

Use the direct [Markdown guide index](https://primitivesystems.dev/llms.txt) if your client cannot reach the library. For a live payment question, [check the public offer](machine-payments.md) before relying on an indexed snippet.

Try a question with synthetic values.

> My Next.js app needs to export an 80 KiB JSON input to a private CSV. It takes 30 minutes without internet access. Which parts stay in the app, and how can I recover a lost response?

A useful answer should cover app-side authorization and data access, durable storage of the request key, recovery with that same key and the original input, and checks before returning private bytes. Compare the answer with the [working Next.js example](../nextjs/README.md).

### Connect Claude to the public docs

Use the remote MCP server at `https://primitivesystems.dev/mcp`. It answers questions about public documentation and pricing. It cannot read projects, deploy jobs or spend credit. Review the [data policy](documentation-privacy.md) and use synthetic inputs.

In the [Claude Directory](https://claude.ai/directory/connectors/primitive-systems-docs), look for **Primitive Systems Docs**, a Community connector from Agentic Commerce Inc. Search by its full name if you cannot find it by topic. Check the server address and five tools below before adding it. Your organization may already provide it or require an owner to enable it.

If the listing is unavailable and your workspace allows custom connectors, add the server directly. Use one connection method.

- **Individual account.** In Claude on the web, open Connectors and choose **+ Add** and **Add custom connector**.
- **Team or Enterprise.** An authorized administrator can open **Organization settings** and **Connectors**, then choose **Add**, **Custom** and **Web**. Members can use the connector once their workspace allows it.

Enter the full URL above, including `/mcp`. Check the displayed name and choose **No sign-in** if prompted. You don’t need a Primitive key, custom headers or OAuth credentials. Review the [Claude setup instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) for account permissions and current controls.

Check for five read-only tools, `search`, `fetch`, `job_limits`, `estimate_job` and `get_example`. [Inspect the public tools](mcp.md) to check the server without connecting Claude.

Try this question with synthetic data.

> A BullMQ worker spends 12 minutes computing a report from a 120 KiB snapshot. A deployment gives it 30 seconds to exit. Can the job query Postgres directly? Compare a worker thread with a separate job. Check the limits and explain how the app would recover after losing the submission response.

Check the answer against [the limits](https://primitivesystems.dev/limits) and [the recovery example](../queue-bridge/RECOVERY.md). The app reads Postgres and owns the final write. A thread can free the event loop, but restarting that process still interrupts the calculation. A separately accepted run can continue. The app needs to keep the original request key and input to recover the receipt.

## Share a worker skill through Context7

Looking up a library gives you documentation. To share a skill with your team, review the [CSV worker](../skills/first-node-csv-worker/SKILL.md) or the [approved job](../skills/approved-job-receipt/SKILL.md) and its [acceptance checks](../skills/approved-job-receipt/references/acceptance.md).

A Context7 owner or admin can open **Skills → Browse skills.sh** and paste one GitHub folder URL. Choose **Pin to** a reviewed commit before installing for the team.

```text
https://github.com/primitivesystemsdev/examples/tree/main/skills/first-node-csv-worker
https://github.com/primitivesystemsdev/examples/tree/main/skills/approved-job-receipt
```

[Skills over MCP](https://context7.com/docs/howto/skills-over-mcp) requires a compatible client connected to the remote Context7 server with that teamspace. The local server cannot serve teamspace skills.

## Triage a BullMQ stall in Copilot CLI

A healthy worker can report a stall that started on another process. The first question is which process owned the lock. [Read the incident checklist](https://github.com/primitivesystemsdev/worker-delay/blob/673cf3e1ca5ce6bfbb5510050a71fea7063f05bf/skills/node-worker-stalls/SKILL.md) without installing anything, or add it to GitHub Copilot CLI.

The `worker-delay` plugin adds one skill. It has no hooks or MCP server. Use it only on explicit request. The skill works from redacted timing summaries you provide. You can use your existing metrics. You don't need the Node library or a Primitive account. Your Copilot session still has its own permissions and usage limits.

Review [our catalog](../.github/plugin/marketplace.json) and [the pinned source](https://github.com/primitivesystemsdev/worker-delay/tree/673cf3e1ca5ce6bfbb5510050a71fea7063f05bf) first. Installation fetches files from GitHub. Follow your organization's [marketplace policy](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-finding-installing).

```sh
copilot plugin marketplace list
```

If `primitive-tools` is absent, run `copilot plugin marketplace add primitivesystemsdev/examples`. If it already points to this repository, use `copilot plugin marketplace update primitive-tools` to refresh it.

```sh
copilot plugin marketplace browse primitive-tools
copilot plugin install worker-delay@primitive-tools
copilot plugin list
```

Already installed an earlier version? After refreshing the catalog, use `copilot plugin update worker-delay@primitive-tools` in place of the install command. Check `copilot plugin list` again.

Look for `worker-delay@primitive-tools (v0.1.4)`. The separate `primitive-systems` plugin includes the documentation server and two other skills. You can leave it uninstalled.

Start a new session with this synthetic case. Keep real job IDs, logs, code and payloads private.

> Use node-worker-stalls. Worker A stopped during a deploy. Worker B reported a stalled job a minute later. B's largest timer delay was 8 ms. We have no measurements from A. Can we rule out a pause? What would you check before retrying?

B's 8 ms maximum cannot rule out a pause on A. Check whether A committed the output before exit. A retry could duplicate a write even though the queue has no completion record. [Reproduce that failure in a disposable queue](https://github.com/primitivesystemsdev/worker-delay/blob/673cf3e1ca5ce6bfbb5510050a71fea7063f05bf/README.md#did-a-deploy-write-the-same-result-twice).

For a delayed start, try this synthetic case in a fresh session.

> Use node-worker-stalls. A priority 1 job waited 400 ms. Timers stayed on time. On one worker, all four callbacks were busy for 390 ms of that wait. The remaining 10 ms were unobserved. What should I check first?

Priority cannot interrupt running callbacks. Check what those four handlers were waiting for. Even a pending I/O operation can occupy a slot. The last 10 ms are unknown, and one worker cannot establish queue-wide capacity. [Compare three causes of a similar wait](https://github.com/primitivesystemsdev/worker-delay/blob/673cf3e1ca5ce6bfbb5510050a71fea7063f05bf/examples/OCCUPANCY.md).

If jobs stop starting after a pause, try this case.

> Use node-worker-stalls. One job is waiting and the paused job count is zero. The worker has no open callbacks. Its timers are on time. What would you check before adding capacity?

Check the queue pause flag and the affected worker’s local pause flag separately. Zero jobs in the paused count can coexist with a globally paused queue. If both scopes are open, check whether polling started and the job is eligible. After an authorized resume, look for a new handler entry on that worker. [Compare six quiet intervals](https://github.com/primitivesystemsdev/worker-delay/blob/673cf3e1ca5ce6bfbb5510050a71fea7063f05bf/examples/OCCUPANCY.md#did-a-job-reach-this-worker).

Remove only the checklist with `copilot plugin uninstall worker-delay@primitive-tools`. If you added the catalog just for this check and no other installed plugin uses it, run `copilot plugin marketplace remove primitive-tools`.

## Codex

Run these in your terminal. The first command adds this repository as a source. The second installs the plugin.

```sh
codex plugin marketplace add https://github.com/primitivesystemsdev/examples.git
codex plugin add primitive-systems@primitive-tools
codex mcp list
```

Look for `https://primitivesystems.dev/mcp`. The public connection needs no login or API key.

## Claude Code

[Check one worker against your deadlines](#can-one-worker-finish-in-time) before installing. The local example requires neither Claude nor a service account.

```sh
claude plugin marketplace add https://github.com/primitivesystemsdev/examples.git
claude plugin install primitive-systems@primitive-tools
claude mcp list
```

Look for `plugin:primitive-systems:docs`. Start a new session after installation.

To load the bundled skill directly, use its [plugin-qualified name](https://code.claude.com/docs/en/skills) in Claude Code. The standalone checklist and the public documentation connector are separate installations. For an older plugin, review the [update instructions](https://code.claude.com/docs/en/discover-plugins) first.

```text
/primitive-systems:primitive-background-jobs We have no worker. Six independent reports arrive together. Each needs 90 seconds of calculation. We can acknowledge immediately. Two files must be ready in 150 seconds and the other four in 600 seconds. Can one slot meet both promises? Use only these assumptions, without tools.
```

## Can one worker finish in time?

If jobs arrive throughout the day, [replay their arrival times](how-many-background-workers.md) and [test a split across two queues](../worker-pilot/measure-exports.md). The example below is for a batch that is ready now.

**One slot misses the first deadline by 30 seconds.** It needs 180 seconds for the first two files. All six need 540 seconds, so checking only the ten-minute deadline hides the miss. Returning HTTP 202 acknowledges a request. It does not deliver a file.

Check those numbers from the repository root with Node 24.24+ on the 24.x line. This [standalone calculator](../examples/worker-deadlines.mjs) stays outside the plugin. It needs no packages, network or credentials.

```sh
node examples/worker-deadlines.mjs 2x90@150 4x90@600
```

Each group gives a count, seconds per result and seconds from now until due. Use positive whole numbers and count every required result once. The calculator assumes an idle worker, all inputs ready now, one slot per job and no overhead. It sorts the deadlines and accumulates work through each one.

- `one-slot-misses` means shorten the work, change the deadline or measure more parallel capacity. `slotLowerBound` is a necessary minimum. For `3x60@100` it is three, because each slot can finish only one 60-second job in 100 seconds. Dividing 180 seconds of work by 100 would suggest two. Jobs of different lengths may need more slots than the minimum shown. It cannot guarantee a schedule.
- `shorten-or-split-a-job` means at least one calculation takes longer than its own window, even if it starts immediately.
- `measure-end-to-end` means the ideal one-slot schedule fits in deadline order. Include queueing, startup, retry delays and delivery through the first authorized download in your next test.

Check [actual capacity and scheduling limits](mcp.md#can-300-exports-finish-overnight) before choosing a service. A shared queue or jobs arriving later can change the outcome. Billed seconds and reserved credit are separate from execution time.

## Inspect a pinned version

Use the [1.0.4 plugin release](https://github.com/primitivesystemsdev/examples/releases/tag/plugin-v1.0.4) to compare the files with the [exact source](https://github.com/primitivesystemsdev/examples/tree/91a1f7907bea9e182c8734cfe6f4ed111687cf36/plugins/primitive-systems). Download both assets into the same directory. Run `shasum -a 256 -c SHA256SUMS` there. The ZIP should report `OK`.

For a marketplace install, use the repository URL above. The ZIP contains the plugin folder alone. Codex and Claude Code look for a marketplace manifest at the root of the repository. The command for checking deadlines also runs from the repository.

If a catalog points to [1.0.3](https://github.com/primitivesystemsdev/examples/releases/tag/plugin-v1.0.3), use its own checksum and [source](https://github.com/primitivesystemsdev/examples/tree/6960952f00e4d438c78540b95afecbccb2ffbec5/plugins/primitive-systems). That version predates the first-worker deadline example. The plugin ZIP is unsigned. The signed SDK and CLI follow a separate release.

## Check the result

1. “A Next.js export takes 30 minutes and has to call a private database on each row. Would this work?” A correct answer explains why the network requirement rules the job out. The app could pass a bounded summary if that still solves the problem.
2. “Estimate a job with a 600-second timeout, two attempts allowed and one 600-second success. Use public docs only.” Expect a reservation of 1,320 seconds and 600 seconds of usage. A reservation holds balance temporarily.
3. “Two attempts logged the same file digest. Show me how to count committed writes without touching production.” Expect a check of distinct committed records by logical export ID. [Run the demonstration offline](../examples/check.mjs).

You can configure [remote MCP directly](https://primitivesystems.dev/agents) in a different client. If you only need local retry diagnosis, use the [standalone skill](../skills/diagnose-job-retries/SKILL.md).
