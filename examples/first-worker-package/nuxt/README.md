# Let a Nuxt request finish before its CSV is ready

Save November’s export, stop Nuxt, then finish the work in a separate Node
process. When you restart Nuxt the same ID still finds the result. This
example uses 100,000 synthetic rows and one private SQLite file.

Use Nuxt 4.7.1 with Node 24.24+ on 24.x or 26.15.1+ on 26.x. Run every
command from the same project root on macOS or Linux. Both processes need
one persistent local disk. Keep the installed package and the generated
`first-export/` directory there. A deployment of `.output/` alone, an edge
runtime or an ephemeral filesystem won't work.

## Add the module

From your Nuxt project root, install the worker once. Skip this step if
your app already has this version.

```sh
npm install --ignore-scripts --save-exact @primitivesystemsdev/first-worker@0.31.0
```

Include the module in the existing `modules` array in `nuxt.config.ts`.

```ts
export default defineNuxtConfig({
  modules: ["@primitivesystemsdev/first-worker/nuxt"],
});
```

The module registers two server auto-imports. It adds no endpoints and
starts no worker. Leave Nitro auto-imports enabled. Create the worker
once, before starting Nuxt. The command refuses an existing folder.

```sh
./node_modules/.bin/primitive-first-worker --init
```

## Try one export locally

Use a private development app on loopback only. Put this temporary handler
in `server/api/november.post.ts`. It accepts a fixed synthetic request.

```ts
export default defineEventHandler(event => {
  if (process.env.FIRST_EXPORT_DEMO !== "1" ||
      getRequestHeader(event, "host") !== "127.0.0.1:3000") {
    throw createError({ statusCode: 404 });
  }
  switch (getRequestHeader(event, "x-demo-action")) {
    case "save": return requestFirstExport("november", "2026-11");
    case "read": return readFirstExport("november", "2026-11");
    default: throw createError({ statusCode: 400 });
  }
});
```

Start Nuxt and use a second terminal in the project root for the request.

```sh
FIRST_EXPORT_DEMO=1 ./node_modules/.bin/nuxt dev --host 127.0.0.1 --port 3000
```

```sh
curl -fsS -X POST -H 'x-demo-action: save' http://127.0.0.1:3000/api/november
```

Expect `{"status":"pending"}`. Stop Nuxt. Run the worker from its own
directory, where it looks for `first-export.sqlite`.

```sh
(cd first-export && node worker.mjs work november)
```

Start Nuxt again with the same command. Read the saved ID and month.

```sh
curl -fsS -X POST -H 'x-demo-action: read' http://127.0.0.1:3000/api/november
```

Expect `{"status":"succeeded","rows":100000}`. The receipt contains no CSV.
Verify the bytes and write a new file with the worker's helper.

```sh
(cd first-export && node save-csv.mjs november 2026-11 november.csv)
```

If a save reply goes missing, read first. `unknown` can mean a missing
request, a different saved month, a timeout or unavailable storage.
Inspect the original directory and reuse the same ID and month for a
retry. A different ID can create another export. `invalid` means the ID
or month format was rejected before accessing the queue.

Remove the demo route afterward. The flag and host check are for local
testing only. In an application, authenticate and authorize every save
and read, and map the current owner to a stable, server-controlled ID and
month. Keep requests bounded. Each helper starts a short Node process to
access SQLite. Schedule the actual worker separately.
