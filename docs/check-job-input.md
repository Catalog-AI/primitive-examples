# Will the CLI send the same job input I wrote?

Check the **original UTF-8 file** before using `primitivectl run`. With the [signed 0.2.0 client](https://primitivesystems.dev/docs/install), duplicate fields can disappear, numbers can change, and an invalid UTF-8 sequence can turn into a replacement character. Once a parser has changed the input, the server cannot reconstruct it.

Run [this local check](../examples/check-job-input.mjs) from the repository root with Node 24.20 or later in the 24.x series. It needs no install, account or network.

```sh
printf '%s\n' '{"orderId":9007199254740993}' | node examples/check-job-input.mjs
```

Expect exit 1 and a `number` error. An unquoted ID like this can become `9007199254740992`. If the job expects a string, preserve the original digits in quotes.

```sh
printf '%s\n' '{"orderId":"9007199254740993"}' | node examples/check-job-input.mjs
```

Expect exit 0 and byte counts. Keys, input values, source snippets and filenames stay out of the summary. The optional location uses one-based lines and Unicode code points. An error without a location applies to the file as a whole.

## Check a sample in OpenCode

Before wiring a first worker into your app, try a synthetic request with a large order ID. The optional [OpenCode V2 plugin](../opencode/job-input/index.js) reads one fixed file and passes the original bytes to the same checker. OpenCode supplies the host API. The check needs no separate dependencies. Test the tool locally from the examples root without starting OpenCode or a model.

```sh
node --test opencode/job-input/index.test.js
```

For a local macOS or Linux project, review the plugin and checker in a trusted checkout. Keep them together. To opt in, add the plugin directory to [`opencode.json`](https://opencode.ai/docs/plugins/) in your project. Use the actual absolute path and keep any existing entries. The example uses the V2 server API and was checked with the `@opencode/plugin` 2.6.7 loader.

```json
{
  "plugins": ["/absolute/path/to/examples/opencode/job-input"]
}
```

To use a [pinned Git source](https://opencode.ai/docs/plugins/) instead of an absolute path, review the [root package](../package.json) and the files in its `files` list at the same commit. For the [reviewed example](https://github.com/primitivesystemsdev/examples/tree/a44b0808d809cc0c1244759cea0aabd43a35beea), use `github:primitivesystemsdev/examples#a44b0808d809cc0c1244759cea0aabd43a35beea` as the plugin entry. OpenCode downloads the package. Keep the repository root as the target. Selecting only `opencode/job-input` leaves out the shared checker.

If you use [Extension Manager](https://github.com/PixelQubed/opencode-extension-manager/blob/main/docs/sources.md#git-sources), the same repository and revision work as a custom Git source. Check the pinned commit in the install dialog. The examples package version does not identify the revision.

Save `{"orderId":9007199254740993}` as `primitive-input.example.json` in the OpenCode project directory. The tool `primitive_check_job_input` takes no arguments. Expect `number` at line 1, column 12. If the job accepts string IDs, change the sample to `{"orderId":"9007199254740993"}` and check again. Expect `ok: true` and byte counts.

The tool checks the session location and [read permission](https://opencode.ai/docs/permissions/) before opening the file. It rejects links and never submits work. The summary can enter chat history. Keep private values out of the sample and prompt. Other tools may read project files independently. Use the standalone check below for private input.

### Use the same check in your Node server

OpenCode checks a synthetic sample. Your server still needs to check the actual request before a JSON parser can round an ID or overwrite a duplicate field. If you want the same checker in your app, install the reviewed Git revision separately in that app. OpenCode keeps its own plugin installation. The revision below exports `./check-job-input` and its TypeScript declarations.

```sh
npm install --ignore-scripts 'github:primitivesystemsdev/examples#a44b0808d809cc0c1244759cea0aabd43a35beea'
```

Give the server a bounded Buffer of the original UTF-8 bytes (at most 262,144 bytes). This local example requires no key and sends nothing.

```js
import { parseJobInput } from "primitive-background-job-examples/check-job-input";

const bytes = Buffer.from('{"orderId":"9007199254740993"}');
const input = parseJobInput(bytes);
```

Remove the quotes around the ID to see the check throw. On success, keep the returned value private. Validate it against your job schema and confirm permission to send it. In a separately authorized SDK call, use that same value as `input` in `jobs.runs.create(name, { input, idempotencyKey })`. Reading the file again could send different data.

## Check a real file once

```sh
node examples/check-job-input.mjs < input.json
```

For a changing file or a slow producer, keep a private copy of exactly what passed. Use a new output file in a directory you control outside source control. With a file, this shell example stops on failure.

```sh
set -eu
umask 077
work="$(mktemp -d)"
node examples/check-job-input.mjs --save "$work/checked.json" < input.json
printf 'Checked copy in %s\n' "$work"
```

Only after a successful check, use `--input-file "$work/checked.json"` in your separately authorized run command. The file still contains **every input value**. Protect it and remove it when you no longer need it for recovery. The helper writes with owner-only permissions on POSIX systems. It refuses to replace a file or follow an existing destination symlink. If saving fails, discard partial output. With a pipe, check the producer's exit status too. A producer can emit valid JSON even when it has dropped records.

## What the check covers

| Input | Action |
| --- | --- |
| Two properties with the same decoded name in one object, including escaped names | Choose the correct value at the source. Repeating a name in two different objects is fine. |
| A number that overflows, underflows, rounds to a different decimal value or loses a negative zero | Fix the value or use an exact string representation if the job permits one. Equivalent forms such as `1.20` and `1.2` pass. |
| More than 262,144 bytes on disk or after JSON serialization | Reduce the payload. Removing whitespace only helps with the original size. Small exponent tokens can expand when reserialized. |
| Invalid encoding, syntax, unpaired surrogates, null characters or excessive nesting | Re-export from the source as UTF-8 JSON and simplify the structure. The service counts the enclosing request in its depth limit. |

The comparison looks for value changes during a JSON round trip. It cannot make JavaScript arithmetic exact, verify the business meaning of the data, detect missing rows or validate a deployed job schema. Use the [independent CSV check](csv-completeness.md) for report completeness. Keep private data out of issues and logs.

If you already sent a request and lost its reply, reconcile the original operation before correcting or retrying it. Reuse the same key only with the same job, project, environment and original input. Never silently issue a new key to resolve an input conflict.

Run `node --test examples/check-job-input.test.mjs` for the offline checks.
