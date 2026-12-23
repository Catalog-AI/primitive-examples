# Pick up the November export after a restart

Use Node 24.20+ on 24.x. These commands run from the app root without installing dependencies. The tests use temporary directories. Run them before changing the worker.

```sh
node --run test:worker
node --run worker -- request november 2026-11
```

Close the terminal after `pending`. In a new one, from this same app root, run

```sh
node --run worker -- work-next
node --run worker -- status november
node --run worker -- work november
node --run worker -- work-next
```

In a new app with just this request, the first three results describe the same 100,000 rows and 2,377,880 bytes. The final pickup is idle. If other work is pending, `work-next` can pick it up. Use `work november` to finish just this request. Reusing an ID with a different month fails.

## See the receipt in TanStack Start

This is optional. After installing the app's normal dependencies, start the Node app on loopback from its root. In a POSIX shell, run `LOCAL_EXPORT_DEMO=1 npm run dev -- --host 127.0.0.1`. Open `/first-export` on the printed local URL. Check the page after each command. Reloading only reads state. By default the demo is off.

The page returns a fixed status for the synthetic November request. It checks the stored receipt fields and never serves CSV data. The worker builds the CSV in memory and saves it in `first-export/first-export.sqlite`. Keep that local directory private and persistent. Two workers can compute the same report, but only one saves it.

Keep this exercise on your machine. Remove the demo route before deployment. Real reports need authentication, ownership checks on each request and read, private storage and a retention policy.
