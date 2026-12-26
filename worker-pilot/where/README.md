# Where should my background job run?

A report takes 90 seconds. The request times out after 10, and the report has to finish after the tab closes. [Try it on one machine](https://primitivesystemsdev.github.io/examples/where/#report). The worker can pick up the request from a private local queue while the app is stopped.

Change one answer at a time.

- [Already have a queue that meets the deadline?](https://primitivesystemsdev.github.io/examples/where/#queue) Keep it.
- [Separate machines with no shared local disk?](https://primitivesystemsdev.github.io/examples/where/#stateless) The sample uses a small TypeScript function and synthetic data. Compare a database worker with hosted execution. Switch **Is the data sensitive?** to **Not sure** and try again.
- [Can the work stop with the tab?](https://primitivesystemsdev.github.io/examples/where/#browser) Consider a Web Worker if the browser can run the calculation and the user can see the code and data.

The page uses the same [decision function](../../examples/worker-planner/placement.mjs) as the [Worker Planner MCP server](../../examples/worker-planner/README.md#choose-where-a-job-runs). It starts no jobs and sends no answers. Only the named examples have links. If you copy the seven answers to a coding agent, review them first.

## Use it offline

From the root of this checkout with Node 24.24+ on 24.x or 26.15.1+ on 26.x, use Bash or Zsh.

```sh
folder=$(mktemp -d "$HOME/worker-choice.XXXXXXXX") &&
  node worker-pilot/where/build.mjs > "$folder/index.html" &&
  printf '%s\n' "$folder/index.html"
```

Open the printed file in your browser. The questions and suggestions work offline. Following a link to another page needs a connection.

To check every combination of the seven answers, run `node --test examples/worker-planner/placement.test.mjs` from the same checkout.
