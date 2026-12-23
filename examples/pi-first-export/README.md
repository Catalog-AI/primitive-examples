# Create a CSV worker from Pi

The `/first-export` command saves a request in SQLite. A fresh Node process
finds it without a request ID and creates a 100,000-row CSV. A retry by ID
returns the saved result. A final check finds no pending requests.

## Try it in an empty project

Use a reviewed checkout of this repository named `examples`, the npm build
of [Pi](https://pi.dev/) 1.11.0 and Node 24.20+ on the 24.x
line. Read [the extension](index.js), [the starter](../first-worker.mjs)
and [the worker](../first-export/worker.mjs) first. Pi extensions run with
your permissions.

Start in the directory **containing** the checkout. These Bash or Zsh commands
make a private sibling directory. Keep it outside any workspace package patterns.

```sh
mkdir -m 700 pi-csv-trial &&
cd pi-csv-trial &&
pi --offline --no-session --no-tools --no-mcp --no-extensions \
  --no-skills --no-prompt-templates --no-context-files \
  -e ../examples/examples/pi-first-export
```

Pi still loads the explicit `-e` path. Review any trust prompts. Open the
slash menu and select **/first-export** only if the command appears. If
it's missing, quit. Unrecognized text can reach a model. `--offline` limits
startup traffic and `--no-session` disables saving the session.

Check the destination before confirming. If you decline, the command creates
nothing. It uses Node to run the checked-in `--init` command from
[`@primitivesystemsdev/first-worker@0.1.1`](../first-worker-package/README.md).
The extension never downloads packages, starts a hosted job, calls a model
or registers a model tool. It refuses an existing `first-export` entry,
including a directory link.

A successful run reports a matching SHA-256 and an idle queue. Exit Pi
and inspect the result from `pi-csv-trial` in the same terminal.

```sh
cd first-export &&
node worker.mjs status november &&
node --test worker.test.mjs
```

Expect `succeeded`, 100,000 rows and 2,377,880 bytes. If interrupted after
confirmation, inspect the directory first. For a complete starter with a
pending November request, run `node worker.mjs work-next` inside it.
[Read the CSV and adapt the worker](../first-export/README.md).

## Keep the command in this project

From `pi-csv-trial`, use `pi install --local ../examples/examples/pi-first-export`
if you want Pi to remember the path in `.pi/settings.json`. Keep the reviewed
checkout available. Start Pi normally in the trusted project to load the
installed extension. Use `pi remove --local ../examples/examples/pi-first-export`
to remove the reference. Your worker and database stay in place.

The [first-worker guide](../../skills/first-node-csv-worker/SKILL.md)
covers adapting this single-user example. Web apps also need durable
storage, dispatch and access checks.
