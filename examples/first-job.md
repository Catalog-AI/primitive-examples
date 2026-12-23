# Run your function after the caller exits

Use a trusted local project and Node 24.20+ on the 24.x line. Check the relative entry path, export name and entry file digest in `job.json`. Keep the function and its dependencies unchanged until the work finishes. The digest covers the entry file only. Choose an ordinary ESM `.mjs` file or an ESM-compatible `.ts` file Node can load with built-in type stripping. The worker calls the export with one JSON value and awaits the return value.

## Check the module before saving a request

Run from the app package that owns the entry. `--init` reads the entry without importing it. Plain Node ignores `tsconfig.json` paths and bundler aliases. For example, if the source file is `rows.ts`, import `./lib/rows.ts` with the extension. A Vite build can accept `./lib/rows` or `@/lib/rows` even when Node cannot load them.

Review the module and its dependencies first. This optional check runs their top-level code with your normal permissions. It does not call the function or queue work. Substitute your trusted path and export from `job.json`.

```sh
node --input-type=module -e '
  const job = await import("./src/report.ts").catch(() => null)
  if (typeof job?.buildReport !== "function") {
    console.error("Check the module, imports and export name.")
    process.exitCode = 1
  }
'
```

If you need to change the entry, use a fresh project copy and run `--init` again. Existing requests stay bound to the original file.

## Try one request

Use small, synthetic data. From the parent directory, save a request, then close the terminal.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Reopen that directory in a new terminal. Review the entry module, its dependencies and its top-level code first. Of the worker commands, only `work-next` loads the module. Your code runs with your normal Node permissions and environment and can print its own output. Use a pure calculation without logging, credentials, network requests or outside effects.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs status demo-1
node first-job/worker.mjs result demo-1
```

The worker selects the oldest pending request without being given its ID. The completed receipt contains the UTF-8 byte count and SHA-256 of `JSON.stringify(result)`. The final line break printed by `result` is separate. Keep the input and plain JSON result within 256 KiB each. Quote identifiers that exceed JavaScript’s safe integer range.

Repeat the request with the same ID and identical input bytes, including whitespace. It should return the same receipt. A different payload needs its own ID. A final `work-next` should print `{"status":"idle"}` if nothing else is waiting.

## If the process stops

Use `status` with the original ID first. A crash before saving the result leaves the request pending. A new worker can repeat that calculation. Competing workers can compute the same request and only the first result is saved. A repeatable failure blocks later requests. Restore the reviewed function and fix the failure before proceeding.

Keep `requests.sqlite` in a private, persistent local directory. Anyone with access can read all inputs and results. This is a single-user demonstration. It has no authentication, automatic scheduling or job time limit. For an app, [check the owner and save the request before replying](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md). Review database backups and retention before using real data.
