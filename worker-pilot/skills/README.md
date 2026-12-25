# Add one worker skill to a project

[Choose your stack and coding agent](https://primitivesystemsdev.github.io/examples/skills/), or [build the page locally](#run-the-page-locally). The page gives you three GitHub CLI commands. Review the guide, install a copy in your project and check where it landed.

| Start here | Question to try |
| --- | --- |
| [Node.js](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker) | Did the invoice finish before the terminal closed? |
| [FastAPI](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker) | What survives a restart after a 202 response? |
| [Django](https://primitivesystemsdev.github.io/examples/skills/#first-django-worker) | Why does a view still wait after calling `enqueue()`? |
| [Next.js](https://primitivesystemsdev.github.io/examples/skills/#first-nextjs-export) | How do I check an export after losing the HTTP reply? |

Choose Codex, Claude Code, GitHub Copilot, Cursor, OpenCode, Amp or Kiro CLI. The URL changes with your selection, so you can [share a setup with a teammate](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker/claude-code). The URL includes the guide and agent names. No project path or code goes into it.

Use a trusted project and a signed-in [GitHub CLI](https://cli.github.com/manual/gh_skill) 2.94.0. Preview and install point to one of these commits.

| Guides | Repository | Commit |
| --- | --- | --- |
| Node.js, FastAPI, Django | `primitivesystemsdev/examples` | `e9fb9639b8a8b7717fdd76c36bb5f99cda22e191` |
| Next.js | `primitivesystemsdev/nextjs-background-jobs` | `0b067c9b052f55c4236d2bec45bda9f758e9cc48` |

The first three come from [skills 1.21.0](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.21.0). The [Next.js guide](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/skills/first-nextjs-export/SKILL.md) lives in the starter alongside its [offline CSV check](https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/README.md#offline-csv-check), which runs `node first-export.mjs` with two workers and checks a 4,107-byte CSV.

If the preview wraps a command, read the pinned source. If the project already contains that skill, compare the files before replacing anything.

An install adds Markdown. With GitHub CLI 2.94.0, Codex, GitHub Copilot, Cursor, OpenCode and Amp share `.agents/skills`. Install once, then list the guides for each agent you use. Claude Code and Kiro CLI use their own directories. Check the [installed copy](../../docs/plugins.md#choose-the-check-for-your-copy) and start a new agent session to see which file it loaded. Review any proposed commands before running them. If you need a Node.js, FastAPI or Django guide without signing in on this machine, [transfer one ZIP](../../docs/offline-skills.md).

Working on a Node.js handler that returns 202? [Preview the stock forecast guide with TanStack Intent](../../examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent) in a fresh directory. It walks through recovering the same job when the client misses the response.

## Run the page locally

From the repository root with Node 24.24 or 26.15.1, choose a fresh output filename.

```sh
node --test worker-pilot/skills/commands.test.mjs
(set -C && node worker-pilot/skills/build.mjs > worker-skills.html)
```

Open `worker-skills.html`. The selectors work offline. If copying is unavailable, select the command manually. The GitHub links, preview and install need a connection. The page never runs the commands.
