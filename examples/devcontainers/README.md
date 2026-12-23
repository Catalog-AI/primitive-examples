# Close the terminal before a CSV export starts

The request and the finished CSV live in one SQLite file. Start each step yourself. Opening the project starts no worker.

## Open the project

Already have `first-export/` and `.devcontainer/`? Open their parent folder.

To create a project from [the examples](https://github.com/primitivesystemsdev/examples), start in a private directory outside the checkout. Use Node 24.20+ on the 24.x line and replace `/path/to/checkout` with the repository path.

```sh
node "/path/to/checkout/examples/devcontainers/create.mjs"
```

Open the new `first-worker` folder in VS Code and choose **Dev Containers: Reopen in Container**. The first image pull needs network access. You can also run the commands below with local Node. The generator uses the same `--init` as [@primitivesystemsdev/first-worker](https://www.npmjs.com/package/@primitivesystemsdev/first-worker). It refuses to replace an existing folder.

For GitHub Codespaces, the generated folder must be the repository root so GitHub can find `.devcontainer/devcontainer.json`. Check your Codespaces allowance before starting one. No cloud workspace is required.

## Save a request

From the project root, run

```sh
cd first-export
node --test worker.test.mjs
node worker.mjs request november 2026-11
```

Expect `pending`. Close the terminal. The next worker can find the request without its ID.

## Finish it in a new terminal

From the same project root, run

```sh
cd first-export
node worker.mjs work-next
node worker.mjs work-next
node worker.mjs status november
```

On a fresh project the first worker finishes November's 100,000 rows. The second reports `idle`. The saved result still has 2,377,880 bytes. To save a copy without replacing an existing regular file, run `(set -C && node worker.mjs csv november > november.csv)` in Bash or Zsh.

The worker and tests run offline without packages or credentials. Keep the database and exports private. This is a single-user example. To change the calculation, start with `buildExport` in `first-export/worker.mjs` and use a fresh request ID. See `first-export/README.md` for the retry cases.
