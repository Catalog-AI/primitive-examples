# Where should my background job run?

A report takes 90 seconds. The request times out after 10, and the report has to finish after the tab closes. [Try it on one machine](https://primitivesystemsdev.github.io/examples/where/#report). The worker can pick up the request from a private local queue while the app is stopped.

Change one answer at a time.

- [Already have a queue that meets the deadline?](https://primitivesystemsdev.github.io/examples/where/#queue) Keep it.
- [Separate machines with no shared local disk?](https://primitivesystemsdev.github.io/examples/where/#stateless) The sample uses a small TypeScript function and synthetic data. Compare a database worker with hosted execution. Switch **Is the data sensitive?** to **Not sure** and try again.
- [Can the work stop with the tab?](https://primitivesystemsdev.github.io/examples/where/#browser) Consider a Web Worker if the browser can run the calculation and the user can see the code and data.

The page uses the same [decision function](../../examples/worker-planner/placement.mjs) as the [Worker Planner MCP server](../../examples/worker-planner/README.md#choose-where-a-job-runs). It starts no jobs and sends no answers. Only the named examples have links. If you copy the seven answers to a coding agent, review them first.

## Check the answer in a terminal

Open **Check in a terminal** on the page to copy a command with your current answers. Use Bash or Zsh on macOS or Linux with npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. The 90-second report on one server gives you this command.

```sh
printf '%s\n' '{"existingQueueMeetsDeadline":false,"mayRunInRequest":false,"mayRunInBrowser":false,"sharedPrivateDisk":true,"calculation":"standalone_typescript","jobSize":"small","data":"non_sensitive"}' | npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.32.0 --where
```

Expect `path` to be `local_worker`. Change `sharedPrivateDisk` to `false` and expect `compare_hosted`.

You can [review the CLI](https://www.npmjs.com/package/@primitivesystemsdev/first-worker/v/0.32.0) before npm downloads it. The check runs locally and starts no job.

## Can the report survive a restart?

Start at the root of a trusted checkout on macOS or Linux. Use Bash or Zsh with Node 24.24+ on 24.x or 26.15.1+ on 26.x. The commands below run offline. Keep the same shell open and stop on any error.

```sh
cli="$PWD/examples/first-worker.mjs" &&
  printf '0,90000\n' | node "$cli" --size 10000 2
```

Look for `"lateEvenWithoutWaiting":1` and `"firstOnTimeSlots":null`. Even with an idle worker the report misses its deadline. The command uses a simulated 90-second job and a 10-second limit.

Try a quick stock forecast in separate processes. Each call exits before the next one starts.

```sh
folder=$(mktemp -d "$HOME/forecast-check.XXXXXXXX") &&
  cd "$folder" && node "$cli" --init --forecast &&
  cd forecast-worker && pwd -P &&
  cat forecast.ts sample.json route-demo.mjs first-job/job.json
```

Keep the printed folder path. Skip the suggested `demo-1` command. Review the four files. If you trust the code, run `node route-demo.mjs save` **once**.

Run `node route-demo.mjs read` in that same folder, even if the first reply went missing. Expect `202` and `pending`. Only then, with no other worker running, finish the request. If it already returned `200`, skip this step. On any other result, stop and keep the folder.

```sh
node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 120000 < sample.json &&
  node route-demo.mjs read
```

Expect `200` with 623 `stockouts` and a `totalShortfall` of 9774. The calls used in-memory HTTP requests. The queue on disk kept the result. If you lose the final reply, read again using the same folder.

### No shared disk in production?

Compare that saved result with a standalone copy of the function. While still in `forecast-worker/`, create a new `review/` directory with a 120-second limit. If the directory already exists, stop and check its contents.

```sh
node "$cli" --stage-job route-demo-1 measure review --timeout-seconds 120 < sample.json &&
  cat review/jobs/*
```

Read all three files. If you trust them, compare the original input in the same shell.

```sh
node "$cli" --compare-job review --timeout-seconds 120 < sample.json
```

Expect `"mode":"local"` and `"matchesSavedResult":true`. This checks one sample locally. The generated input rules can reject other values your function accepts. [Review the limits](../../examples/bring-a-job/README.md#check-the-bundle) before deciding whether to host it. No upload or deployment has taken place.

## Use it offline

From the root of this checkout with Node 24.24+ on 24.x or 26.15.1+ on 26.x, use Bash or Zsh.

```sh
folder=$(mktemp -d "$HOME/worker-choice.XXXXXXXX") &&
  node worker-pilot/where/build.mjs > "$folder/index.html" &&
  printf '%s\n' "$folder/index.html"
```

Open the printed file in your browser. The questions and suggestions work offline. Following a link to another page needs a connection.

To check every combination of the seven answers, run `node --test examples/worker-planner/placement.test.mjs` from the same checkout.
