# Finish one saved invoice from a NestJS command

October and November are both waiting. You approved November for pickup, but
the app lost the save reply. Can you finish just November and leave October alone?

Run a [standalone Nest application](https://docs.nestjs.com/standalone-applications)
without starting your HTTP server or scheduler. The command checks the saved
request before starting a worker. It never submits a job. The amounts are
synthetic. Keep a sum this small inline in a real app.

## Try it locally

Use Node 24.24+ on 24.x, npm 11 and Bash or Zsh. From `examples/invoice-nest/`,
review [the command](finish.mts) and [the provider](invoice.mts). Setup downloads
packages and builds a disposable copy. No account or credentials needed.
Stop on any error.

```sh
demo=$(mktemp -d) &&
cp finish.mts invoice.mts "$demo/" &&
cd "$demo" &&
printf '%s\n' '{"private":true}' > package.json &&
npm install --ignore-scripts --no-audit --no-fund --save-exact \
  @nestjs/common@12.7.6 @nestjs/core@12.7.6 reflect-metadata@0.2.2 rxjs@7.8.2 \
  typescript@5.9.3 @types/node@24.19.5 @primitivesystemsdev/first-worker@0.11.0 &&
node node_modules/@primitivesystemsdev/first-worker/examples/first-worker.mjs --init --example &&
./node_modules/.bin/tsc finish.mts --module NodeNext --target ES2023 \
  --experimentalDecorators --emitDecoratorMetadata --strict --skipLibCheck &&
pwd
```

Save the printed directory. Review `invoice-worker/report.mts`, `sample.json`
and `first-job/job.json` inside the generated project. Save the two requests once.
Discard the second reply.

```sh
node invoice-worker/first-job/worker.mjs request october < invoice-worker/sample.json &&
node invoice-worker/first-job/worker.mjs request november < invoice-worker/sample.json > /dev/null
```

Open another terminal in the printed directory. If you approve running
the reviewed report for November, run this command.

```sh
node finish.mjs --approve november &&
node invoice-worker/first-job/worker.mjs summary
```

Expect `{"id":"november","count":3,"total":250}` in cents and
`{"pending":1,"completed":1}`. Run the same block again after success.
The command reads November's verified result. October stays pending.

## Use it in your app

- Keep the one-shot module small. Import your existing approval provider
  instead of booting modules that start timers. The CLI flag signals an
  operator's choice for this local demo only. In an app, authorize the
  caller and load an owner-scoped ID and the original bytes from the approved
  record. HTTP guards don't run in a standalone context.
- Keep the generated code and original queue on one private persistent disk.
  Stop on `conflict`, a missing receipt or any failed check. Even a newline
  changes the input. Don't submit again to find out what happened.
- The command uses `work-next --id` only for a matching pending receipt.
  Run one pickup at a time. A crash or timeout can leave a pending request
  or a saved result. [Check it first](../../docs/first-worker.md#did-my-request-save).
  The 30-second pickup limit includes startup. Use repeatable calculations.
- Keep `return await` inside `try` so the report settles before `finally`
  calls `app.close()`. This runs Nest shutdown hooks even on a rejected
  pickup. Release timers and connections your providers own in those hooks.
