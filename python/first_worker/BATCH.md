# Run your first Python batch

Save a calculation request in SQLite, approve it, then run it in a separate
Python process. You need macOS or Linux, Bash or Zsh, and Python 3.11+ with
SQLite. No web server, checkout or package install is required.

The worker runs in the foreground. A saved request survives closing the
terminal on the same persistent disk. Start the worker yourself when ready.

## Extract into a new private folder

In the folder containing the verified download, unpack it and enter the new project.

```sh
mkdir -m 700 my-batch &&
  python3 -I -m zipfile -e first-python-batch.zip my-batch &&
  cd my-batch/first-python-batch
```

If `my-batch` exists, choose another name. Never extract over an earlier batch.

## Prepare

Review `first_worker/model.py`. It holds a synthetic timesheet and the function
that totals it. Leave it unchanged for the first run.

```sh
revision=$(python3 -EBS run_batch.py prepare) &&
  echo "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Expect `ready`. Save the folder path and the revision. The revision is a random
ID for this saved request. Nothing has been calculated.

## Approve once

Approve only if you accept the exact input and code in `first_worker/model.py`
for this revision.

```sh
python3 -EBS run_batch.py approve "$revision"
```

Expect `pending`. The approval is saved, and you can close this terminal.

## Run the worker

In a new terminal, return to the same folder and set `revision=SAVED_REVISION`,
using the revision you saved. Run one worker at a time.

```sh
python3 -EBS run_batch.py work "$revision"
```

Look for `succeeded` and the following `result` in the reply.

```json
{"duplicates": 1, "minutes": 75, "totalCents": 13500}
```

To read it again, run `python3 -EBS run_batch.py status "$revision"`.

## If a reply is lost or a command fails

Wait for the earlier process to stop. Read the receipt in the original folder.

```sh
python3 -EBS -m first_worker receipt
```

This only reads the saved request. If you lost the `prepare` output, it shows
the revision. Otherwise, stop if the revision differs from yours.
Use the saved state to decide what to do.

- `ready` means there is no saved approval. Review the batch and decide whether to approve.
- For `pending`, try `status` first. If still pending, run `work` once.
  If the worker saved the answer but stopped before updating the receipt,
  `work` or `status` returns that answer without running your model again.
- For `succeeded`, read the result with `status`.
- For `unconfirmed`, avoid another approval or pickup. Only if you know you
  approved this exact revision, run
  `python3 -EBS -m first_worker receipt --recover SAVED_REVISION`. It links an
  approval that was already accepted. Follow the state it returns. If it fails, stop.
- If the command fails or the state is unfamiliar, stop and keep the folder for review.

If the calculation raises an error or returns invalid totals, the request stays
`pending`. Running `work` again repeats the same code. To fix the code, start a
new batch. A worker stopped before saving can also repeat the calculation.

## Use your own calculation

Extract a fresh copy into another new folder. Edit only
`first_worker/model.py` before `prepare`. This example counts timeouts.

```python
INPUT = ("timeout", "ok", "timeout")


def calculate(events):
    return {"errors": events.count("timeout"), "successes": events.count("ok")}
```

- Keep the names `INPUT` and `calculate`. Put all input and helpers in this file.
- Use trusted code and the standard library. The commands skip site packages.
- Return 1 to 24 named integers strictly between −2⁵³ and 2⁵³. Names start with
  an ASCII letter and use up to 32 ASCII letters, digits or underscores.
- Avoid side effects such as sending email or charging a card. The code can run
  more than once.

After `prepare`, leave the source unchanged. A change to `model.py` or `local.py`
blocks a new approval or calculation. Other files, your Python version and
anything your code reads from outside are not checked. If you edited by mistake,
restore the original file. A changed calculation needs a new folder, revision
and approval.

Keep `calculation.sqlite` private and with its original code. Use one batch per
folder.

Some shared code is unused here. `inventory_api.py` contains a client for a
hosted service, but these commands never call it. From `-m first_worker`, use
only `receipt`. The web server files are not included.
