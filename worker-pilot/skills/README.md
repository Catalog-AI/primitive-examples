# Add one worker skill to a project

[Choose your stack and coding agent](https://primitivesystemsdev.github.io/examples/skills/). The page gives you three GitHub CLI commands. Review the guide, install a copy in your project and check where it landed.

| Start here | Question to try |
| --- | --- |
| [Node.js](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker) | Did the invoice finish before the terminal closed? |
| [FastAPI](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker) | What survives a restart after a 202 response? |
| [Django](https://primitivesystemsdev.github.io/examples/skills/#first-django-worker) | Why does a view still wait after calling `enqueue()`? |

Choose Codex, Claude Code, GitHub Copilot, Cursor, OpenCode, Amp or Kiro CLI. The URL changes with your selection, so you can [share a setup with a teammate](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker/claude-code). The URL includes the guide and agent names. No project path or code goes into it.

Use a trusted project and a signed-in [GitHub CLI](https://cli.github.com/manual/gh_skill) 2.94.0. The guide comes from [skills 1.20.0](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.20.0). If the preview wraps a command, read the pinned source. If the project already contains that skill, compare the files before replacing anything.

An install adds Markdown. Other agents that read the same folder may also find it. Check the [installed copy](../../docs/plugins.md#choose-the-check-for-your-copy) and start a new agent session to see which file it loaded. Review any proposed commands before running them. If you need a copy without signing in on this machine, [transfer one ZIP](../../docs/offline-skills.md).

## Run the page locally

From the repository root with Node 24.24 or 26.15.1, choose a fresh output filename.

```sh
node --test worker-pilot/skills/commands.test.mjs
(set -C && node worker-pilot/skills/build.mjs > worker-skills.html)
```

Open `worker-skills.html`. The selectors work offline. If copying is unavailable, select the command manually. The GitHub links, preview and install need a connection. The page never runs the commands.
