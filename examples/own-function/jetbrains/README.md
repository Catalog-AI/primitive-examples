# Recover a saved invoice in IntelliJ IDEA

Your app missed the response. Can a retry get the same answer after the worker
has exited? This [run configuration](https://www.jetbrains.com/help/idea/run-debug-configuration.html)
checks that in a fresh SQLite queue. It never opens your app's queue.

## Try it

Use macOS or Linux with `/usr/bin/env`, Node 24.20+ on 24.x in the IDE's
`PATH`, npm 11 and the [Shell Script configuration](https://www.jetbrains.com/help/idea/run-debug-configuration-shell-script.html).
Save [check-retry.mjs](check-retry.mjs) and
[CheckInvoice.run.xml.example](CheckInvoice.run.xml.example) in an empty
private folder. Review both files. From that folder, run

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.6.1 --init --example &&
mkdir invoice-worker/.run &&
cp check-retry.mjs invoice-worker/.run/ &&
cp CheckInvoice.run.xml.example invoice-worker/.run/CheckInvoice.run.xml
```

Open `invoice-worker` itself as the project. Review `report.mts` and
`first-job/` before running code with your permissions. Select **Check invoice
worker retry** and click **Run**. You can also run `node .run/check-retry.mjs`
from that project. The check runs offline.

```json
{"id":"idea-demo","status":"succeeded","changedBytes":"rejected","result":{"count":3,"total":250}}
```

The generated client saves three synthetic amounts. Another process calculates
the total in cents and exits. The check removes the temporary copy of the
report, retries with the original bytes and verifies the saved receipt.
Removing just the spaces from the JSON makes the same ID conflict. The
original result is still readable. Each run cleans up its own copy.

Keep the ID and original bytes if a response is lost. A crash before saving a
result can repeat the calculation. Keep it free of external effects.
To run your own function, follow `first-job/README.md` in the generated project.

## From a connected coding agent

If you're already using the [IDE's MCP server](https://www.jetbrains.com/help/idea/mcp-server.html),
keep confirmation enabled. Use this clean project alone because listing
configurations can include environment values.

1. Call `get_run_configurations` with the absolute `invoice-worker` folder
   as `projectPath`. Look for exactly one **Check invoice worker retry**.
2. After approval, call `execute_run_configuration` with the same `projectPath`,
   `configurationName` set to that name, `waitForExit: true` and `timeout: 60000`.
3. Check for `exitCode: 0` and the JSON above. A missing exit code can mean
   the process is still running. Check the Run window before retrying.
