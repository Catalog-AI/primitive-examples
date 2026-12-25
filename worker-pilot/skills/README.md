# Add one worker skill to a project

[Choose your stack and coding agent](https://primitivesystemsdev.github.io/examples/skills/), or [build the page locally](#run-the-page-locally). The page gives you three GitHub CLI commands. Review the guide, install a copy in your project and check where it landed.

| Start here | Question to try |
| --- | --- |
| [Node.js](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker) | Did the invoice finish before the terminal closed? |
| [FastAPI](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker) | What survives a restart after a 202 response? |
| [Django](https://primitivesystemsdev.github.io/examples/skills/#first-django-worker) | Why does a view still wait after calling `enqueue()`? |
| [Next.js](https://primitivesystemsdev.github.io/examples/skills/#first-nextjs-export) | How do I check an export after losing the HTTP reply? |

Choose Codex, Claude Code, GitHub Copilot, Cursor, OpenCode, Amp, Kiro CLI, Junie, Devin Local (Windsurf), Cline or Gemini CLI. The URL changes with your selection, so you can [share a setup with a teammate](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker/claude-code). The URL includes the guide and agent names. No project path or code goes into it.

**No GitHub CLI on this machine?** Pick Node.js, FastAPI or Django, choose your editor and open **Download the guide without GitHub CLI**. [Check the archive](../../docs/offline-skills.md#verify-before-copying) before extracting it. Keep the guide and license together. Use the folder shown on the page if your editor has its own directory. Skip the CLI install. Next.js uses a separate starter and has no ZIP on this page.

Use a trusted project and a signed-in [GitHub CLI](https://cli.github.com/manual/gh_skill) 2.94.0. Preview and install point to one of these commits.

| Guides | Repository | Commit |
| --- | --- | --- |
| Node.js, FastAPI, Django | `primitivesystemsdev/examples` | `2051452c2abb4de0364ffe7305ead19b773d03f9` |
| Next.js | `primitivesystemsdev/nextjs-background-jobs` | `0b067c9b052f55c4236d2bec45bda9f758e9cc48` |

The first three come from [skills 1.22.0](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.22.0). The [Next.js guide](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/skills/first-nextjs-export/SKILL.md) lives in the starter alongside its [offline CSV check](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/README.md#offline-csv-check), which runs `node first-export.mjs` with two workers and checks a 4,107-byte CSV.

If the preview wraps a command, read the pinned source. If the project already contains that skill, compare the files before replacing anything.

An install adds Markdown. With GitHub CLI 2.94.0, Codex, GitHub Copilot, Cursor, OpenCode, Amp, Cline and Gemini CLI share `.agents/skills`. Install once, then list the guides for each agent you use. Claude Code, Kiro CLI, [Junie and Devin Local](../../docs/plugins.md#find-the-guide-in-your-editor) use separate directories. Check the [installed copy](../../docs/plugins.md#choose-the-check-for-your-copy) and start a new agent session to see which file it loaded. Review any proposed commands before running them. If you need a Node.js, FastAPI or Django guide without signing in on this machine, [transfer one ZIP](../../docs/offline-skills.md).

Working on a Node.js handler that returns 202? [Preview the stock forecast guide with TanStack Intent](../../examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent) in a fresh directory. It walks through recovering the same job when the client misses the response.

## Run the page locally

From the repository root with Node 24.24 or 26.15.1, choose a fresh output filename.

```sh
node --test worker-pilot/skills/commands.test.mjs
(set -C && node worker-pilot/skills/build.mjs > worker-skills.html)
```

Open `worker-skills.html`. The selectors work offline. If copying is unavailable, select the command manually. The GitHub links, preview and install need a connection. The page never runs the commands.
