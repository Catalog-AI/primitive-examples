# Queue a report from a Probot webhook

A Probot `issues.closed` handler saves a small job in a local SQLite queue. A separate worker process computes the issue's age in seconds, standing in for a slow report. Keep math this simple inline in a real app.

Use this for one trusted installation on one host. The app and worker must share a private disk that survives restarts. The queue has no access control or separation between installations.

## Try a redelivery

From the examples repository root, use Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Setup downloads the worker CLI into npm’s cache. The trial calls the registered handler with synthetic events. It needs no GitHub account or Probot installation.

```sh
demo=$(mktemp -d "$HOME/probot-report.XXXXXX") &&
  cp examples/probot-webhook/{age.mjs,app.js,report.js,trial.js} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.11.0 --init --from './age.mjs#age' &&
  pwd
```

Stop on any error. Keep the printed path and use it in every terminal. Review `age.mjs` and `first-job/job.json`, then save the synthetic events.

```sh
node trial.js save
```

That process has now exited with two jobs pending. Run the worker yourself, once per job.

```sh
node first-job/worker.mjs work-next --id 11111111-1111-4111-8111-111111111111 &&
node first-job/worker.mjs work-next --id 22222222-2222-4222-8222-222222222222
```

Check the results from a new process.

```sh
node trial.js check
```

- `save` covers duplicate events, a changed issue or close time, invalid input, a second close with a new ID and lost replies.
- `check` redelivers both events, reads 3600 and 7200 seconds, and confirms that the completed count stays at 2.

## Add it to your app

In a single-installation [Probot app](https://probot.github.io/docs/development/), subscribe to `Issues` and use the framework’s verified webhook events. Keep the existing app entry point and any handlers. Copy just `age.mjs`, `app.js` and `report.js` into a new `issue-age/` folder beside the entry point. From that new directory, with no existing queue, run the following.

```sh
printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.11.0 --init --from './age.mjs#age'
```

Register the handler once in your existing ESM app. Leave the trial files and queue in the disposable directory.

```js
import issueAge from './issue-age/app.js';

export default (app) => {
  issueAge(app);
  // Your existing handlers stay here.
};
```

Run one worker from `issue-age/`, separately from Probot, on macOS or Linux:

```sh
node first-job/worker.mjs serve
```

From the same folder, read a finished report with `node first-job/worker.mjs result DELIVERY_ID`. Use the ID of a confirmed save. Keep `first-job/` between deploys and its `*.sqlite*` files out of version control. Finish pending jobs before editing `age.mjs`, then [create a named worker](../first-worker-package/README.md#when-you-edit-your-function) and update the import in `report.js`.

## Deliveries and failures

`context.id` is the GitHub delivery ID and the job's request ID. A redelivery reuses it, so the same input returns the saved receipt. Closing the issue again after reopening creates a new delivery and a new job.

The job stores only the issue ID, `created_at` and `closed_at`. The handler leaves the issue title and body out of the queue. Check what your own Probot logging records.

The [default Node middleware](https://github.com/octokit/webhooks.js/blob/b47e4b0049f8353d4ad796a5d0af26c4e568d732/src/middleware/create-middleware.ts#L129-L200) can return HTTP 202 before the handler finishes. A 202 alone cannot confirm that the job reached the queue. Monitor handler errors as well as deliveries. GitHub [reuses the delivery ID on redelivery](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks#use-the-x-github-delivery-header). It does not retry failed deliveries automatically.

- On `conflict`, the ID is already saved with different input or a different job definition. The handler fails and returns no receipt. Investigate instead of redelivering.
- On `unknown`, the handler checked the original ID and bytes once, without resubmitting, and could not confirm the save. Make sure the original `first-job/` queue is present and readable before you redeliver. An empty replacement queue would accept the same ID as new work.
