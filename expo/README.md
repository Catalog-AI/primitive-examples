# Close the tab while a worker builds a CSV

Save a November export in Expo Router, close the tab and finish the job in
another process. Reopen the page to read the same request from SQLite.

## Run on Expo Web

Use macOS or Linux with npm and Node 24.24+ on 24.x or 26.15.1+ on 26.x.
If you already created the app, start with `npm run web` in its folder.

```sh
npx create-expo@5.1.11 reports --template https://github.com/primitivesystemsdev/examples/tree/main/expo
cd reports
npm run web
```

Keep that terminal open. Use the browser on the computer running Expo and
skip the Expo Go QR code. The web command enables the local demo API with
`LOCAL_EXPORT=1` and binds the dev server to localhost.

1. In another terminal in the same project, run `npm run setup:worker` once
   to create `first-export/`. Skip this if the folder already exists.
2. Choose **Check saved request**, then **Save request**. When the page says
   **Saved**, close the tab. If the reply goes missing, reopen the page or
   use **Check saved request**. Both read the original ID.
3. In the second terminal, finish that request. The [command](finish-november.mjs)
   checks the ID and month before running the worker. If it cannot confirm
   November 2026, keep the original folder and check the saved request.

   ```sh
   npm run work:november
   ```

4. Reopen the web URL. You should see 100,000 rows. To verify and save the
   synthetic CSV as `first-export/november.csv`, run this once.

   ```sh
   (cd first-export && node save-csv.mjs november 2026-11 november.csv)
   ```

Restart the web server with `npm run web` from the same project. The page
reads the saved result without creating another request.

## What stays local

The [API route](src/app/report+api.js) accepts one fixed export in development.
The [screen](src/app/index.jsx) submits only on a button press. A separate Node
worker uses the same private disk. Production builds disable the route.

This example has a single shared request and no sign-in. Before using real
data, authenticate every read and write and scope each request to its owner.
