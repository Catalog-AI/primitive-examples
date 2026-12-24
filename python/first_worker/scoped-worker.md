# Give each worker message its own FastAPI dependency

A queue delivers an old stock revision, then a valid one. The first lookup
raises. How do you close its SQLite connection before the next delivery
when there's no HTTP request to do it for you?

This optional example uses [fastapi-injectable 1.6.2](https://pypi.org/project/fastapi-injectable/1.6.2/)
in a separate process. The command line supplies the delivery order.
SQLite holds the actual request and result. Everything runs on one trusted
machine, for the demo's single shop, without a hosted account.

## Prepare the worker

[Generate a fresh project from the verified wheel](README.md#start-from-one-verified-wheel).
Stop once you have `my-worker`. Open that directory in two terminals. With
Python 3.11+ and uv, install the demo and the optional dependency in a
new environment. This step needs package downloads.

```sh
uv venv .venv &&
  uv pip install --python .venv/bin/python --only-binary :all: -r pyproject.toml fastapi-injectable==1.6.2
```

Save this as `pickup.py` alongside `forecasts.py`.

```python
import asyncio
import sqlite3
import sys
from pathlib import Path
from typing import Annotated

from fastapi import Depends
from fastapi_injectable import injectable, injectable_scope

from first_worker import local
from forecasts import MissingForecast, current

database = Path("first-worker.sqlite").resolve()


async def reader():
    db = sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)
    try:
        db.row_factory = sqlite3.Row
        yield db
    finally:
        db.close()
        print("reader closed")


@injectable
async def pickup(revision: str, db: Annotated[sqlite3.Connection, Depends(reader)]):
    state = current(db, 1, revision)["state"]
    if state == "pending":
        await asyncio.to_thread(local.work, database, revision)
        state = local.status(database, revision)["state"]
    print(state)


async def main(revisions):
    for revision in revisions:
        try:
            async with injectable_scope():
                await pickup(revision=revision)
        except MissingForecast:
            print("unknown revision skipped")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
```

## Send one job and replay its delivery

1. Run `.venv/bin/python -E -m first_worker serve` in the first terminal.
2. In the second, check `.venv/bin/python -E -m first_worker status`. Expect
   `ready` and 300 units. If you want to run the local simulation, use
   `.venv/bin/python -E -m first_worker approve-local` once. Expect HTTP 202.
3. Stop the API with Ctrl+C. Check `.venv/bin/python -E -m first_worker receipt`.
   Continue only for `pending`. If the reply was lost, follow the
   [receipt recovery instructions](PROJECT.md#recover-a-missing-local-receipt).
4. In the second terminal, replace both `REVISION` arguments with the same
   32-character revision from the receipt.

```sh
.venv/bin/python -E pickup.py 00000000000000000000000000000000 REVISION REVISION
```

The all-zero revision is absent from this fresh shop. The next delivery
runs the calculation. The last reads the saved result. Expect three
closed readers and two `succeeded` lines. Restart the API and repeat
`status` to see the result at the original path.

The [scope](https://github.com/JasperSui/fastapi-injectable/blob/v1.6.2/src/fastapi_injectable/scope.py)
ends **inside** the loop. Catching only `MissingForecast` outside the scope
lets cleanup see the lookup failure. Other errors stop the worker.
Only a confirmed, pending revision reaches `local.work`. The reader
stays on the event loop and the calculation opens its own connection
in the worker thread. This sequential demo provides no lease or
exactly-once execution guarantee.
