# Check a saved Express export in Postman

You asked for a CSV, the API restarted and you never saw the response. Can you still download the file?

[Import the collection](november.postman_collection.json) in the Postman desktop app. It has two GET requests and no scripts. Use the local demo on a private machine with synthetic data. Everyone who can reach it shares one demo identity.

## Find the original request

Work in `examples/express-export`. If you already requested November, keep the same `first-export` folder. Start `node server.mjs` if Express is stopped. Skip straight to **Check November status** below.

Starting from scratch? Follow [Keep the worker](../README.md#keep-the-worker) and send the [single PUT with curl](../README.md#with-curl) from a second terminal. Come back here even if you missed the reply.

1. Find the line Express printed, for example `export URL=http://127.0.0.1:53142/exports/november`. Set the collection variable `port` to just the number from your terminal. Select no environment. Check that the resolved URL matches the printed one.
2. Send **Receipt → Check November status** on its own. Look for a 200 response with month `2026-11`. A 200 can still mean `pending`.
3. If it’s pending, stop Express with Ctrl+C. In the same terminal run

   ```sh
   npm run finish-november && node server.mjs
   ```

   Update `port` from the new URL and send **Check November status** again. If the request already succeeded, skip the worker.

A 404 leaves the original save unconfirmed. Check the account, request key and queue before sending another PUT. On 503, wait for `Retry-After` and retry the GET. Stop on a different month or any other unexpected reply. See [Recover after a lost reply](../CONTRACT.md#recover-after-a-lost-reply).

## Keep the two response bodies

Once the receipt says `succeeded` for `2026-11`, [save the response body to a file](https://learning.postman.com/docs/use/send-requests/response-data/responses/) called `receipt.json`. Send **File → Download November CSV** and save the 200 response body as `november.csv`. Use the original bytes. Opening and resaving the CSV in a spreadsheet can change the line endings.

You can stop Express now. From `examples/express-export`, pass the two paths to [the offline check](verify.mjs).

```sh
node postman/verify.mjs /path/to/receipt.json /path/to/november.csv
```

```json
{"month":"2026-11","rows":100000,"bytes":2377880,"matches":true}
```

The check compares the receipt with the fixed November sample and hashes the saved CSV. Even a one-byte change fails. This checks the unmodified demo output only. It can’t tell you who requested the file.
