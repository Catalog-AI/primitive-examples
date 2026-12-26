# Add one worker skill to a project

[Choose your stack and coding agent](https://primitivesystemsdev.github.io/examples/skills/), or [build the page locally](#run-the-page-locally). The page gives you three GitHub CLI commands. Review the guide, install a copy in your project and check where it landed.

| Start here | Question to try |
| --- | --- |
| [Node.js](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker) | Did the invoice save before I closed VS Code? |
| [Node.js on serverless](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker) | How do I get a result after closing this tab? |
| [FastAPI](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker) | Can a customer still download a PDF after a restart? |
| [Django](https://primitivesystemsdev.github.io/examples/skills/#first-django-worker) | Why does a view still wait after calling `enqueue()`? |
| [Pydantic AI](https://primitivesystemsdev.github.io/examples/skills/#first-pydantic-ai-worker) | How can a new chat read a forecast without running it twice? |
| [AI SDK](https://primitivesystemsdev.github.io/examples/skills/#approved-job-receipt) | I said yes and closed the chat. Did the paid job start? |
| [Next.js](https://primitivesystemsdev.github.io/examples/skills/#first-nextjs-export) | How do I check an export after losing the HTTP reply? |

**Can the job stop when the tab closes?** [Try a forecast in a Web Worker](https://primitive-stockroom.vercel.app/). It runs in this tab and saves one sample in browser storage. To run the same calculation in another process, download the replay and [queue it on one machine](https://github.com/primitivesystemsdev/nextjs-web-worker/blob/d20eaa2fff662dc99d7b9a5b12764626544741b4/WORKER.md).

**Adding a first worker to a serverless Node.js app?** Choose **Node.js**, then **Ask about a serverless app** below the sample question. Try the [App Router recipe](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/next.md) in an SDK checkout, or read [Approve a forecast and check it later](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/first-node-csv-worker/SKILL.md#approve-a-forecast-and-check-it-later) in the Node.js guide. Your app needs auth and durable storage. The CSV worker is for one server with a persistent disk.

**Trying FastAPI?** Choose **Ask about an invoice PDF** below the sample question to copy a request for a worker that finishes after a restart. Or try the local demo first. [Install the GitHub CLI extension](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#install) separately to try the Python worker offline with `gh fastapi-worker demo`. The caller can exit as soon as it saves the job. The worker matches invoices of 50 and 75 cents to a payment of 125 cents. With extension v1.2.0 through v1.5.0, [start the worker before the first request](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#try-it-in-two-terminals) and check the saved answer in a second terminal. In v1.4.0 or v1.5.0, [`gh fastapi-worker recover`](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#recover-one-report-after-a-lost-202) starts a fresh trial with two customers and one lost reply. To [check a saved invoice](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/3789c8b9b9c66c3bdfd0923bd7bbc9ff6f4e3f0d/README.md#read-the-sample-receipt) with the v1.5.0 runner, restore the original folder and queue. The check reads a receipt without starting the worker.

**Lost the reply after approving a Vercel AI SDK job?** Choose **AI SDK** and use the sample question to have your agent check the saved approval, attempt and run ID. If the outcome is unknown, hold off on sending again. The guide includes [`references/acceptance.md`](https://github.com/primitivesystemsdev/examples/blob/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills/approved-job-receipt/references/acceptance.md) with the checks to add to your tests. Copy the whole `approved-job-receipt` folder and keep `references` beside `SKILL.md`. The runnable demo is a separate download linked from that file.

Choose Codex, Claude Code, GitHub Copilot, Cursor, OpenCode, Amp, Kiro CLI, Junie, Devin Local (Windsurf), Cline or Gemini CLI. The URL changes with your selection, so you can [share a setup with a teammate](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker/claude-code). The URL includes the guide and agent names. No project path or code goes into it.

**No GitHub CLI on this machine?** Choose your stack and editor, then open **Download the guide without GitHub CLI**. Download the ZIP. Select that file under **Check my downloaded ZIP** or [check it in a terminal](../../docs/offline-skills.md#verify-before-copying) before extracting it. The page hashes the file locally. If the digest differs, stop. Review the guide and license, then copy both into the folder shown for your editor. For AI SDK, review and copy the `references` folder too. Skip the CLI install.

The digest tells you whether the file matches the listed download. Check the publisher and source before trusting it. The [Next.js guide](https://github.com/primitivesystemsdev/nextjs-background-jobs/releases/tag/first-nextjs-export-0b067c9b) comes from the starter. Its ZIP contains no app code.

Use a trusted project and a signed-in [GitHub CLI](https://cli.github.com/manual/gh_skill) 2.94.0. Preview and install point to one of these commits.

| Guides | Repository | Commit |
| --- | --- | --- |
| Node.js, FastAPI, Django, Pydantic AI, AI SDK | `primitivesystemsdev/examples` | `ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba` |
| Next.js | `primitivesystemsdev/nextjs-background-jobs` | `0b067c9b052f55c4236d2bec45bda9f758e9cc48` |

The five examples guides come from [skills 1.34.0](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.34.0). The [Next.js guide](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/skills/first-nextjs-export/SKILL.md) lives in the starter alongside its [offline CSV check](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/README.md#offline-csv-check), which runs `node first-export.mjs` with two workers and checks a 4,107-byte CSV.

If the preview wraps a command, read the pinned source. If the project already contains that skill, compare the files before replacing anything.

An install adds Markdown. With GitHub CLI 2.94.0, Codex, GitHub Copilot, Cursor, OpenCode, Amp, Cline and Gemini CLI share `.agents/skills`. Install once, then list the guides for each agent you use. Claude Code, Kiro CLI, [Junie and Devin Local](../../docs/plugins.md#find-the-guide-in-your-editor) use separate directories. Check the [installed copy](../../docs/plugins.md#choose-the-check-for-your-copy) and start a new agent session to see which file it loaded. Review any proposed commands before running them. For a ZIP copy, use the [offline comparison](../../docs/offline-skills.md#add-the-reviewed-copy) instead.

Working on a Node.js handler that returns 202? [Preview the stock forecast guide with TanStack Intent](../../examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent) in a fresh directory. It walks through recovering the same job when the client misses the response.

## Build the catalog for the skills CLI

The separate catalog lets someone install one guide from the page URL.
It covers the five guides in this repository. The Next.js example has
its own release. The picker shows the URL commands for Codex and Claude Code.

Run this from a reviewed checkout with Python 3.11+ and a fresh output directory.

```sh
python3 -ISB worker-pilot/skills/discovery.py site/skills
```

Publish `site/skills/.well-known/agent-skills/` beside the built page.
Keep the hidden directory and the filenames intact. Clients read
`index.json` and check each ZIP against its SHA-256 digest. An install
puts `SKILL.md` and `LICENSE` at the root of the guide folder. The
approval guide also includes `references/acceptance.md`. The manual
downloads have an extra parent directory and different checksums.

## Run the page locally

From the repository root with Node 24.24 or 26.15.1, choose a fresh output filename.

```sh
node --test worker-pilot/skills/commands.test.mjs
(set -C && node worker-pilot/skills/build.mjs > worker-skills.html)
```

Open `worker-skills.html`. The selectors work offline. If copying is unavailable, select the command manually. The GitHub links, preview and install need a connection. The page never runs the commands.
