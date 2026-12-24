# Did a retried worker write the report twice?

A CSV export starts, the reply gets lost and the worker stops just after saving the report. Can you recover the request and tell how many writes committed? Try the same failure with complete and incomplete evidence before choosing a worker.

Already have a saved request? [Check the original export ID and month after a restart](#which-export-needs-attention-after-a-restart).

## Try it locally

1. Save [worker-retry.json](worker-retry.json). In a private Node-RED workspace, [import the file](https://nodered.org/docs/user-guide/editor/workspace/import-export) into a new flow. Review the nodes and deploy. The flow uses built-in nodes only. It has no schedule. The hosted Inject node starts disabled.
2. Open **Debug** and click the button on **Local · lost reply**. After about five seconds, **Summary only** should show this simulated result.

   ```json
   {
     "mode": "local",
     "observation": "one_write_reported",
     "submissionReplayed": true,
     "statusReads": 2,
     "cleanup": "token_revoked"
   }
   ```

3. Click **Local · missing evidence**. This time the job still succeeds but the write record covers only part of the work. Expect `mode: "gap"` and `observation: "evidence_unconfirmed"`. Stop and inspect the destination before retrying a write.

Both local paths simulate the entire service, including cleanup. They make no HTTP requests and need no account, credentials or extensions.

**What to check in your own worker.** Disconnect after acceptance and repeat the same input with the same request key. Can you recover the original run? Then stop the worker between writing and acknowledging. Count committed writes at the destination. A successful retry alone cannot answer that question.

## Which export needs attention after a restart?

Use [csv-status.json](csv-status.json) on its own to check a **real local request**. Its manual Inject, Function and Debug nodes need no extra palette, credentials or HTTP endpoint. Node-RED never opens the queue or starts the worker.

In an empty private folder with Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh, create the [CSV worker](../examples/first-export/README.md).

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init &&
cd ./first-export && pwd -P
```

Stop on setup failure. Keep the printed path and review `worker.mjs`. To try just two rows, change `rowCount` to `2` now. Save a synthetic request and discard the reply. Read its status in the same directory.

```sh
node worker.mjs request november 2026-11 > /dev/null &&
node worker.mjs status november
```

1. Import **csv-status.json** in a private Node-RED workspace. Open **Expected export + latest status**. Set `msg.topic` to the original request ID and month separated by one space. The default is `november 2026-11`. Keep this expectation independent of the reply.
2. Paste the status line into `msg.payload` as JSON. Click **Done**, deploy, then press the Inject button and read **Debug**. Expect `check_worker`. Pending also covers work in progress. Stop if the status command failed or a worker may still be running.
3. With no worker active, open a new terminal and return to the path you saved. Finish only this request and discard the reply again.

```sh
node worker.mjs work november > /dev/null &&
node worker.mjs status november
```

Replace the payload, deploy and click again. Expect `check_saved_csv`. Inspect the saved export before considering another delivery. Change just the expected month to `2026-12` and repeat to see `stop` instead of accepting November's result.

Each click reads the status you pasted. The flow cannot see a later change on disk. Use a fresh read from the original directory before acting. A saved result cannot prove which process ran, how many times it ran or whether a destination received the CSV.

## Optional hosted check

Only with permission, enable **Hosted · start free trial job**, deploy and click its button **once**. Each click requests a fresh disposable trial at `https://primitivesystems.dev` and can start a real job using 200 synthetic rows. The flow requires a zero charge and available trial capacity. No project key is needed. Disable the button again after the check.

The flow retries a lost submission reply once with the same key. It reads status up to 24 times, waiting five seconds between reads. On success it checks the run ID, zero cost, worker exits 42 and 0, and a complete record reporting a single write. It requests trial deletion and checks token revocation. A hosted run can return `submissionReplayed: false` because the worker retry happens separately from the HTTP submission.

Only `mode: "hosted"` describes the service. If capacity is limited, a read times out or cleanup is unconfirmed, stop. A stopped check leaves the job outcome uncertain. Token revocation does not prove physical deletion. This flow checks reported writes. For file verification, see the [separate CSV exercise](../docs/hosted-export.md).

**Keep the workspace private.** The trial token travels through intermediate messages. Do not log them, attach additional Debug nodes or wire external inputs into this example. A restart or redeploy can lose the in-memory trial and interrupt cleanup. Unclaimed access expires within one hour.

We ran `csv-status.json` with Node-RED 5.0.12 on Node 24 and 26. The test passed local worker receipts through Inject, Function and Debug, capturing Debug output in memory. We didn’t test the editor.

The `worker-retry.json` flow was tested with Node-RED 5.0.12 using local simulation and a mocked HTTP transport. The hosted service was not called during testing.
