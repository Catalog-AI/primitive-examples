# Pick up the November export after a restart

Use Node 24.24+ on 24.x. These commands run from the app root without installing dependencies. The tests use temporary directories. Run them before changing the worker.

```sh
node --run test:worker
node --run worker -- request november 2026-11
```

Close the terminal after `pending`. In a new one, from this same app root, run

```sh
node --run worker -- status november &&
node --run worker -- work november &&
node --run worker -- status november
```

`status` shows whether the request is pending or succeeded. `work november` finishes only that request, even if another ID was queued first. It reports 100,000 rows and 2,377,880 bytes. The last command reads the receipt again.

If the reply is lost, check `status november` first. Only run `work november` again if it is pending. Two workers can both compute the CSV, but only one result is saved. Reusing an ID with a different month fails.

## Save the finished CSV

On macOS or Linux, use a local disk with hard link support. From the app root, run

```sh
node --run save:csv -- november 2026-11 november.csv
```

The command reads the saved result, checks its month, size and SHA-256 against the receipt, then writes a new `first-export/november.csv`. It leaves the queue and any existing file alone. If you missed the reply, check for the file first. To get another copy, change only the filename.

## Pick up work without an ID

`work-next` finishes the oldest pending request, whoever saved it. Skip this section if you share the demo. In a new app that only you use, save `november` as the only request. Before running `work november`, check the queue.

```sh
node --run worker -- summary
```

Continue only if it prints `{"pending":1,"completed":0}`.

```sh
node --run worker -- work-next
node --run worker -- work-next
```

The first pickup finishes `november`. The second prints `{"status":"idle"}`.

## Check the CSV in TanStack Start

This is optional. After installing the app's normal dependencies, start the Node app on loopback from its root. In a POSIX shell, run `LOCAL_EXPORT_DEMO=1 npm run dev -- --host 127.0.0.1`. Open `/first-export` on the printed local URL. Check the page after each command. Reloading only reads state. By default the demo is off.

The page checks only the ID `november` and tells you what to run next.

- Pending means the request is saved and no part of a result is.
- Ready means the saved CSV matched its recorded byte count and SHA-256 digest when the page loaded, and both are the values expected for this sample. The server reads the CSV to check it but never sends it to the page.
- Could not confirm means the database was busy or unreadable, or something saved differs from the sample. Reload once. The page never repairs or reruns anything.

`status` and a repeated `work` report the saved receipt without rereading the CSV, so they can say succeeded when the page cannot confirm it. For a fresh run, use a separate project. The page only checks the ID `november`.

```sh
node --run worker -- request november-2 2026-11 &&
node --run worker -- work november-2 &&
node --run save:csv -- november-2 2026-11 november-2.csv
```

The page will still check only `november`. Do not delete the database to clear the message if others use it, because it holds their requests too.

The queue and results live in `first-export/first-export.sqlite`. CSV copies sit beside it. Keep that local directory private and persistent.

Keep this exercise on your machine. Remove the demo route before deployment. Real reports need authentication, ownership checks on each request and read, private storage and a retention policy.
