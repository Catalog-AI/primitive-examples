# Will the CLI send the same job input I wrote?

Check the **original UTF-8 file** before using `primitivectl run`. With the [signed 0.2.0 client](https://primitivesystems.dev/docs/install), duplicate fields can disappear, numbers can change, and an invalid UTF-8 sequence can turn into a replacement character. Once a parser has changed the input, the server cannot reconstruct it.

Use Node 24.24+ on 24.x for this walkthrough. Run [the local check](../examples/check-job-input.mjs) from the repository root. It needs no install, account or network.

```sh
printf '%s\n' '{"orderId":9007199254740993}' | node examples/check-job-input.mjs
```

Expect exit 1 and a `number` error. An unquoted ID like this can become `9007199254740992`. If the job expects a string, preserve the original digits in quotes.

```sh
printf '%s\n' '{"orderId":"9007199254740993"}' | node examples/check-job-input.mjs
```

Expect exit 0 and byte counts. Keys, input values, source snippets and filenames stay out of the summary. The optional location uses one-based lines and Unicode code points. An error without a location applies to the file as a whole.

## Choose a worker in OpenCode

A report takes 90 seconds. The request times out after 10. Can a second process pick up the work on the same machine?

The optional OpenCode V2 plugin includes `primitive_choose_worker`. It uses seven facts you supply. It reads no files or session data, needs no Primitive credentials and starts no jobs. OpenCode and your model provider may see the prompt and reply. Use labels and synthetic examples. Leave out code, customer data and secrets.

Review the [package and its files at this revision](https://github.com/primitivesystemsdev/examples/tree/a0e4069a3819079f9fa28e6d6d75e8b6c142ba21). In your project's [OpenCode configuration](https://opencode.ai/docs/plugins/), add this source to `plugins`. Replace any older entry for this plugin and keep the rest of the file. This example shows a new `opencode.json`.

```json
{
  "plugins": ["github:primitivesystemsdev/examples#a0e4069a3819079f9fa28e6d6d75e8b6c142ba21"]
}
```

OpenCode downloads the Git package. For a local copy, use the [absolute directory path](#check-a-sample-in-opencode) inside a checkout of the same revision. Reopen the project and run `opencode plugin list` in its directory. Look for `primitive-job-input`. If only the input checker appears in a new session, check the revision and look for a second copy.

Try this prompt with a synthetic report.

```text
My report takes 90 seconds. The request times out after 10.
Call primitive_choose_worker once with the following facts.
{
  "mayRunInRequest": false,
  "existingQueueMeetsDeadline": false,
  "mayRunInBrowser": false,
  "sharedPrivateDisk": true,
  "calculation": "other",
  "jobSize": "unknown",
  "data": "sensitive"
}
Show me the returned JSON, then stop. Don't read files, run commands or start a job.
```

Expect `local_worker`, a reason, a check to try and a guide. That choice assumes the app and worker can both write to the same private, persistent directory on one machine. [Try it with a sample](#run-the-checked-sample-as-a-first-background-job).

Change just one answer at a time in the original prompt.

| Change | Expected path | Why |
| --- | --- | --- |
| `existingQueueMeetsDeadline` to `true` | `existing_queue` | The current queue already finishes in time. |
| `sharedPrivateDisk` to `false` | `database_queue` | The app needs durable storage that the worker can reach. |

For a real job, [check all seven answers](../examples/worker-planner/README.md#choose-where-a-job-runs) before deciding. Remove just the plugin entry to uninstall it. Keep any saved work.

## Check a sample in OpenCode

Need help adding the worker itself? [Give OpenCode a project skill](plugins.md#add-a-first-worker-in-opencode-v2) to save and recover a first job. You can skip the input plugin.

Before wiring a first worker into your app, try a synthetic request with a large order ID. The [plugin’s](../opencode/job-input/index.js) `primitive_check_job_input` tool reads one fixed file and passes the original bytes to the same checker. OpenCode supplies the host API. The check needs no separate dependencies. Test the tool locally from the examples root without starting OpenCode or a model.

```sh
node --test opencode/job-input/index.test.js
```

For a local macOS or Linux project, review the plugin, checker and [worker chooser](../examples/worker-planner/placement.mjs) in a trusted checkout. Keep them together. To opt in, add the plugin directory to [`opencode.json`](https://opencode.ai/docs/plugins/) in your project. Use the actual absolute path and keep any existing entries. OpenCode 2.6.7 listed the local plugin as active with this setup.

```json
{
  "plugins": ["/absolute/path/to/examples/opencode/job-input"]
}
```

To use a [pinned Git source](https://opencode.ai/docs/plugins/) instead of an absolute path, review the [root package](../package.json) and the files in its `files` list at the same commit. For the [reviewed example](https://github.com/primitivesystemsdev/examples/tree/a0e4069a3819079f9fa28e6d6d75e8b6c142ba21), use `github:primitivesystemsdev/examples#a0e4069a3819079f9fa28e6d6d75e8b6c142ba21` as the plugin entry. OpenCode downloads the package. Keep the repository root as the target. Selecting only `opencode/job-input` leaves out the shared checker and chooser.

If you use [Extension Manager](https://github.com/PixelQubed/opencode-extension-manager/blob/main/docs/sources.md#git-sources), the same repository and revision work as a custom Git source. Check the pinned commit in the install dialog. The examples package version does not identify the revision.

Save `{"orderId":9007199254740993}` as `primitive-input.example.json` in the OpenCode project directory. Open that directory in OpenCode and send this prompt.

```text
Call primitive_check_job_input once with no arguments. Show me its summary, then stop.
Do not run commands, install packages or edit files.
```

Expect `number` at line 1, column 12. If the job accepts string IDs, change the sample yourself to `{"orderId":"9007199254740993"}` and send the prompt again. Expect `ok: true` and byte counts.

The tool checks the session location and [read permission](https://opencode.ai/docs/permissions/) before opening the file. It rejects links and never submits work. The summary can enter chat history. Keep private values out of the sample and prompt. Other tools may read project files independently. Use the standalone check below for private input.

### Run the checked sample as a first background job

Next, save a job in one terminal and finish it in another. Keep OpenCode’s role to the input check. Run the commands yourself. Use Bash or Zsh, with Node 24.24+ on 24.x in both terminals. The input check can pass on an older runtime that the worker refuses.

**1. Create the worker.** Choose one setup. Both create a temporary project. Save the path on the last line for step 4. Stop if setup fails. Keep this demo on one machine and finish before its temporary files expire.

**With the [pinned checkout](https://github.com/primitivesystemsdev/examples/tree/a0e4069a3819079f9fa28e6d6d75e8b6c142ba21)**, start at its root. This prepares a [TypeScript function](../examples/own-function/README.md) on 20 synthetic durations and downloads nothing.

```sh
repo="$PWD" &&
trial="$(mktemp -d "${TMPDIR:-/tmp}/worker.XXXXXXXX")" &&
mkdir "$trial/src" &&
cp examples/own-function/src/report.ts "$trial/src/" &&
cp examples/own-function/sample.json "$trial/sample.json" &&
cd "$trial" &&
cp sample.json primitive-input.example.json &&
node "$repo/examples/check-job-input.mjs" < primitive-input.example.json &&
node "$repo/examples/first-worker.mjs" --init --from './src/report.ts#buildReport' &&
pwd
```

**Without a checkout**, use npm 11 and network access to create an invoice report with three synthetic amounts.

```sh
trial="$(mktemp -d "${TMPDIR:-/tmp}/worker.XXXXXXXX")" &&
cd "$trial" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 --init --example &&
cd invoice-worker &&
cp sample.json primitive-input.example.json &&
pwd
```

Read `first-job/job.json` and the function (`src/report.ts` or `report.mts`). Step 4 runs that code with your permissions.

**2. Check the sample in OpenCode.** In the printed directory, add `opencode.json`. With a checkout, use the absolute plugin path above. Without a checkout, review the pinned Git source above before allowing the download and use this file.

```json
{
  "plugins": ["github:primitivesystemsdev/examples#a0e4069a3819079f9fa28e6d6d75e8b6c142ba21"]
}
```

Open that directory in OpenCode and send the same one-tool prompt. Continue only if the check returns `ok: true`. It checks the JSON representation. A passing check says nothing about the calculation or whether you should run it.

**3. Save the request.** Return to the first terminal, still in the printed directory.

```sh
cmp sample.json primitive-input.example.json &&
node first-job/worker.mjs request sample-1 < primitive-input.example.json
```

`cmp` prints nothing when the bytes match. Expect a `pending` receipt. Close this terminal even if you missed the reply.

**4. Confirm the input, then run that job.** Open a new terminal and replace the path below with the one you copied. `status` looks up an ID without checking its input. `confirm` also compares the original bytes and job definition, and saves nothing.

```sh
job_status=unknown
cd '/absolute/path/printed/in/step-1' &&
receipt="$(node first-job/worker.mjs confirm sample-1 < primitive-input.example.json)" &&
job_status="$(node -p 'JSON.parse(process.argv[1]).status' "$receipt")"

case "$job_status" in
  pending)
    node first-job/worker.mjs work-checked sample-1 < primitive-input.example.json &&
    node first-job/worker.mjs result-checked sample-1 < primitive-input.example.json
    ;;
  succeeded)
    node first-job/worker.mjs result-checked sample-1 < primitive-input.example.json
    ;;
  conflict)
    echo 'Stop. The input or job definition differs from the saved request.' >&2
    false
    ;;
  *)
    echo 'Save unconfirmed. Check the path and original queue.' >&2
    false
    ;;
esac
```

Read the JSON even if `confirm` exits 0. A conflict also exits 0. The checked commands verify the input and job definition before running or reading the result for `sample-1`. They leave other pending jobs alone. If the save is unconfirmed, keep the directory and check the original queue. Never initialize a replacement to find a missing request.

Repeat step 4 after the job finishes. You should get the same result without another pickup.

| Setup | Expected result |
| --- | --- |
| Checkout | `{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}` |
| npm package | `{"count":3,"total":250}`, with the total in cents |

For your own function, [check that Node can load the module](../examples/first-job.md#check-the-module-before-saving-a-request) first. In your app, keep the usual authorization checks and [save the request with its owner](first-worker.md#move-a-typescript-function-out-of-the-request) before replying.

### Use the same check in your Node server

OpenCode checks a synthetic sample. Your server still needs to check the actual request before a JSON parser can round an ID or overwrite a duplicate field. If you want the same checker in your app, install the reviewed Git revision separately in that app. OpenCode keeps its own plugin installation. The revision below exports `./check-job-input` and its TypeScript declarations.

```sh
npm install --ignore-scripts 'github:primitivesystemsdev/examples#fa021a18afe6e37bc8366d5efb28c71462a58468'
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
