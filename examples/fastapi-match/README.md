# Check a TypeScript port against your first FastAPI worker

Run one invoice match through the Python queue, then replay it in TypeScript
before you choose where to run the job. The [script](compare.py) uses the
same [queue code](../../python/first_worker/app_jobs/jobs.py) and calculation
as the first worker, called directly with no API running. HTTP and sign-in
are outside this check.

For the local check you need macOS or Linux, Python 3.11+ with SQLite,
and Node 24.24+ on 24.x or 26.15.1+ on 26.x. You can run it offline
without installing packages or creating an account.

## Save, work, replay

Review the script and run these commands from the examples repository
root in Bash or Zsh. Use a new private directory. Keep the synthetic queue
to yourself and stop on any error.

```sh
umask 077
bring="$PWD/examples/bring-a-job"
scratch=$(mktemp -d "$HOME/fastapi-match.XXXXXXXX") &&
stage="$scratch/stage" &&
python3 -ISB examples/fastapi-match/compare.py save "$scratch"
```

Expect `"state":"pending"`. The request is now in a new SQLite file under
`$scratch/fastapi-match`. A second process picks it up.

```sh
python3 -ISB examples/fastapi-match/compare.py work "$scratch" "$stage" &&
cat "$stage/jobs/"*
```

Expect `"state":"succeeded"` and `"result":{"minimumInvoices":2}`.
Review the three job files, then replay the same input.

```sh
node "$bring/replay.mjs" "$stage" < "$stage/input.json"
```

Expect `"matchesSavedResult":true`. The payment is 12000 cents and the
invoices are 6000, 2500, 9000, 6000 and 3500. The two equal invoices cover it.
Counting 6000 just once means using 6000, 2500 and 3500 instead. Test more
than one batch before relying on a port of your own.

## Retry safely

If `work` loses its reply, set `stage="$scratch/retry"` and run it again.
It accepts the finished request and leaves the saved result alone.
If `save` loses its reply, go on to `work`, which checks the record first.
If either step reports an unexpected queue, start over with a new `scratch`.

The script opens only its own demo queue and stages only this sample.
You can run these checks separately.

```sh
python3 -ISB examples/fastapi-match/test_compare.py
```

## If you need hosting

For a batch this small, keep it local. If a larger job needs to finish while
your machine is offline, check the TypeScript bundle and the maximum credit
for one run before deciding where to host it.

Switch to Node 24.24+ on 24.x and npm 11 for this step. Keep `scratch`,
`stage` and `bring` from this example. Follow only
[Preview the bundle](../django-match/README.md#preview-the-bundle).
The Django example shares the same three job files. Skip its queue setup.
You’ll need the verified Primitive CLI 0.2.0 and a builder download.
The preview runs locally.

For a limit of one US cent, check the two files you just saved.

```sh
node "$bring/check-preview.mjs" "$stage" "$scratch/validate.json" "$scratch/preview.json" --max-credit-micro-usd 10000
```

For this batch the CLI estimated up to 9,000 microdollars ($0.009) in
reserved credit for one run. Your final charge can differ. Use the estimate
from your own files. Stop if the comparison fails or the estimate exceeds
your limit.

If you decide to [run it on Primitive](../django-match/README.md#optional-separate-hosted-run),
you’ll need a project, credit and separate approval to spend it. Only the
TypeScript job runs there. Your Python queue stays on your machine.
