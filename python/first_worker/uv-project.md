# Try a worker in an existing uv project

Use [uvx](README.md#try-it-from-github-with-uv) for a one-off trial. To share the exact worker and dependency resolution with a team, put the trial in a [named dependency group](https://docs.astral.sh/uv/concepts/projects/dependencies/#development-dependencies). The app can keep running without the demo installed.

This uses one local shop with 300 units, a private SQLite file and a separate Python process. It needs Python 3.11+, Git and uv. The first run downloads packages. No hosted job or account is needed.

## Add a group without changing the app environment

Start in a trusted standalone uv project with a clean `pyproject.toml` and `uv.lock`. Use a shell without app secrets and a new group name. [Review the pinned source](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python). Check that `worker-demo` is unused and outside your [default groups](https://docs.astral.sh/uv/concepts/projects/dependencies/#default-groups). If your project sets `default-groups = "all"`, use uvx instead.

```sh
uv add --no-sync --group worker-demo 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python'
git diff -- pyproject.toml uv.lock
```

Check that `primitive-fastapi-forecast-demo` is in `worker-demo`, with the Git revision and `python` subdirectory under `tool.uv.sources`. Keep `project.dependencies` unchanged. Plain `--dev` puts the demo's modules, including `forecasts`, in the development environment by default. All groups still share one resolution. If the FastAPI or Uvicorn pins conflict with your app, keep the app pins and use uvx in a separate directory.

## Approve once and reopen the result

Make a new private directory outside the repository once. If it exists, stop and choose a fresh path for the trial.

```sh
mkdir -m 700 "$HOME/stock-worker-demo"
```

In each terminal, open the project root and define this Bash or Zsh function. The [uv run options](https://docs.astral.sh/uv/reference/cli/#uv-run) select the project lock, create an isolated environment and put the database in the private directory. It holds the local grants and result. Clearing `PYTHONPATH` keeps a module like your app’s `forecasts.py` from masking the worker module. `--no-env-file` skips dotenv files. It doesn't clear exported secrets.

```sh
forecast_trial() {
  env -u PYTHONPATH -u PYTHONHOME uv run --locked --isolated --only-group worker-demo \
    --no-env-file --project "$PWD" --directory "$HOME/stock-worker-demo" \
    primitive-forecast "$@"
}
```

1. Start `forecast_trial serve` in terminal 1.
2. Run `forecast_trial status` in terminal 2. Expect `ready` with 300 units.
3. Run `forecast_trial work --wait-for-approval 60` in terminal 3. It waits for one approval and exits after the result. Exit 3 means the wait expired.
4. When you want to approve the simulation, run `forecast_trial approve-local` in terminal 2. Keep the `Location` path in the HTTP 202 reply. Stop the server with Ctrl+C. Let the worker finish.
5. Start `forecast_trial serve` again. At least five seconds after approval, run `forecast_trial status`. Check for the same path and `succeeded` with 49,415 stockouts in 100,000 synthetic months.

If you lose the approval reply, check `status` before trying again. If the worker stopped and the state is `pending`, run `forecast_trial work` once. If the state stays `unconfirmed`, stop and review the saved request. A status check never starts work.

## Remove the trial dependency

Stop the server and wait for the worker to exit. From the app root, run

```sh
uv remove --group worker-demo --no-sync primitive-fastapi-forecast-demo
git diff -- pyproject.toml uv.lock
```

If uv leaves an empty `worker-demo = []` that this trial added, remove that line from `pyproject.toml` and run `uv lock`. Review both diffs again. Keep `$HOME/stock-worker-demo/first-worker.sqlite` private. Check it still exists before restarting the server. An empty directory starts a different shop. To reopen that result without adding the group again, define this in two terminals.

```sh
saved_forecast() {
  env -u PYTHONPATH -u PYTHONHOME uvx --isolated --no-env-file \
    --directory "$HOME/stock-worker-demo" \
    --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' \
    primitive-forecast "$@"
}
```

Run `saved_forecast serve` in one and `saved_forecast status` in the other. Check the original path, then stop the server. This uses the same source commit. uvx resolves dependencies independently from the app lock. No new approval is needed.
