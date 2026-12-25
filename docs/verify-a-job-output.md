# Save a worker’s CSV without overwriting a good copy

If an agent retries `node worker.mjs csv november > november.csv`, the
shell can empty the file before the worker even checks the ID.

Just want the CSV without Python? Use `save-csv.mjs` in [a new starter](first-worker.md#keep-a-worker-you-can-edit)
or [add it to your existing folder](first-worker.md#save-a-csv-from-an-older-starter).

Here a small Python command checks the bytes against the worker’s saved
receipt. You can come back in another terminal and verify the file without
running the export again.

## Get the two tools

Use Bash or Zsh, Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and
Python 3.10+ on a local disk that supports hard links. The data is
synthetic and you don’t need an account.

Review [our proposed `job-output.py` script](https://github.com/gptme/gptme-contrib/blob/421a1b943ecc680f1fe15e3532320768d2ed7247/scripts/job-output.py)
from [gptme-contrib #3707](https://github.com/gptme/gptme-contrib/pull/3707).
It uses only the standard library. These steps use that exact revision
and run without gptme. The CSV worker supplies the receipt.

Save the reviewed file outside the example. Set `JOB_OUTPUT` to its
absolute path, e.g. `JOB_OUTPUT="$HOME/Downloads/job-output.py"`. Check
with `shasum -a 256 "$JOB_OUTPUT"` or `sha256sum "$JOB_OUTPUT"`. Stop
unless the SHA-256 is
`5227dc8362ba11245872393ee6cbfc6a759f49b212ba41a710d3c56dc61ce931`.

## Finish one job

The next commands create a private directory in your home folder and use
npm to download the worker. Stop if a step fails. Keep the printed path.

```sh
job_dir=$(mktemp -d "$HOME/job-output.XXXXXXXX") &&
cd "$job_dir" &&
npm exec --yes --workspaces=false --ignore-scripts --package=@primitivesystemsdev/first-worker@0.17.0 -- primitive-first-worker --init &&
cd first-export &&
pwd -P &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11
```

The requesting process has exited. Reopen the printed directory in a new
terminal. Set `JOB_OUTPUT` again if needed. Finish the original request
and save its receipt in a new file.

```sh
node worker.mjs work november &&
(umask 077 && set -C && node worker.mjs status november > receipt.json) &&
cat receipt.json
```

`set -C` refuses to overwrite an existing receipt. Continue only if yours matches this one.

```json
{"id":"november","month":"2026-11","status":"succeeded","rows":100000,"bytes":2377880,"sha256":"0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e"}
```

## Save and check the CSV

```sh
(set -o pipefail && node worker.mjs csv november |
  python3 "$JOB_OUTPUT" receipt.json november.csv --id november --save) &&
python3 "$JOB_OUTPUT" receipt.json november.csv --id november
```

With `--save`, the CLI checks the byte count and SHA-256 before `november.csv` appears. It never replaces an existing file. The second command checks the saved file without reading the queue. Look for `"result": "saved"` and then `"result": "verified"` with 2,377,880 bytes each.

## Try a failed download

Use a missing job ID and target the same file.

```sh
if (set -o pipefail && node worker.mjs csv missing |
  python3 "$JOB_OUTPUT" receipt.json november.csv --id november --save)
then
  echo "Unexpected success" >&2
  false
else
  python3 "$JOB_OUTPUT" receipt.json november.csv --id november
fi
```

Expect errors from the failed export. The final check should still pass because the verified CSV was left alone.

## Recover a real failure

Run the check without `--save` first. If it passes, keep the file. If the file is missing, run the save command again. If the file fails the check, leave it in place and save to a new name with the original receipt. None of these steps repeats the calculation.

Use a receipt you trust. A match tells you the bytes are intact. The
Python command doesn’t check the business logic, month or row count.

For real work, use opaque IDs without personal data. Keep the receipt, CSV and database private. See the [worker guide](../examples/first-export/README.md) for other commands.
