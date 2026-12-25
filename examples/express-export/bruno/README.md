# Check the November export after a restart

If your PUT returned 202 or you lost the reply, check the saved export before sending another PUT. Run this [Bruno request](check-export.yml) with Bruno CLI 4.4.0. It only sends GET requests to `/exports/november` on your machine.

You need the `first-export` folder that Express used for the original PUT. If you haven't sent one yet, start with the [local demo](../README.md#keep-the-worker). Use synthetic data on a private machine. The local sample treats every caller as the same user.

## Run the check

1. If Express is stopped, run `node server.mjs` in the original `examples/express-export` folder. Leave it running.
2. Copy the port from the URL it prints. The port can change on every restart.
3. In a second terminal, open `examples/express-export/bruno`. Replace `54321` with your port and run

```sh
bru run --sandbox safe --env-var port=54321
```

A pending export gets up to three more checks, one second apart. Any other result ends the run. The command exits with code 0 only after a valid success receipt. If it exits with an error, read the message before taking another action.

## Read the result

| Result | Next step |
| --- | --- |
| Succeeded | Skip the worker. [Download the CSV](../README.md#read-the-saved-export) from the current URL. |
| Still pending after 4 checks | The request is saved. [Finish it once](#finish-a-pending-export). |
| Not found | The save is unconfirmed. Check that Express started in the original folder, then follow the [lost reply steps](../CONTRACT.md#recover-after-a-lost-reply) before deciding on another PUT. |
| Different month | Stop. The `november` key belongs to another export. |
| Database busy | Wait at least one second and run the check again. |
| No connection or a timeout | Check that Express is running and that you used its latest port. |
| Anything else | Stop and check the port, the Express terminal and the stored export. |

The PUT returns 202 when the request is saved but the CSV isn't built. GET returns 200 for any saved request, even a pending one. Use the `status` field to tell whether the export is finished.

Success means the receipt shows month `2026-11`, 100,000 rows, 2,377,880 bytes and a well-formed SHA-256. The check doesn't download the CSV or compare its hash.

## Finish a pending export

Continue only if the check said November is still pending, no worker is active and you want to build the CSV.

1. Stop Express with Ctrl+C.
2. In the same `examples/express-export` folder, run the command below once. It handles only the November request.

```sh
npm run finish-november
```

3. Run `node server.mjs` again and copy the new port.
4. Repeat the Bruno check with that port and look for the succeeded message.

If the finish command reports that November is unconfirmed, don't repeat it yet. Restart Express and run the check first.
