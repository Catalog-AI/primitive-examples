# Which forecast is missing when two jobs have two results?

A shop requests forecasts for two items. Its first export contains one result. The next export includes that same result again. A row count alone makes the batch look complete.

Use Python 3.11+ with SQLite and [Nushell](https://www.nushell.sh/) (tested on 0.118.0). Review [`primitive.nu` in nu_scripts](https://github.com/nushell/nu_scripts/blob/bcc1b2328fb1fa20340951701c1fe9cf3f9e1c24/modules/primitive/primitive.nu) and save the raw file as `primitive.nu` **beside** the `examples` checkout. Open Nushell in `examples/python/`. These commands run two synthetic forecasts in a temporary database. No network, account or API key is needed after setup.

```nu
use ../../primitive.nu
let batch = ^python3 -BS -m nushell_receipts | from json --strict
$batch.receipts | primitive reconcile $batch.overlap | select id copies next
```

The first ID shows `2 conflict` and the second shows `1 missing`. Two copies of the first receipt describe one request. Two result rows for that ID are ambiguous, even with identical values. The second ID has no matching result in these exports.

Keep the receipts. Compare the second export’s result rows with a fresh snapshot after the app reads the second saved result.

```nu
$batch.receipts | primitive reconcile $batch.partial | select copies next
$batch.receipts | primitive reconcile $batch.complete --include-output | select copies next output.stockouts
```

The first check gives `2 ready` and `1 missing`. The last gives `2 ready 49415` and `1 ready 26785`. The [local worker](../first_worker/local.py) had already finished both calculations before the second export. Check the existing run before considering a retry.

[The adapter](__main__.py) reads only the demo shop's current revisions with a saved run ID. It pairs the SQLite project, version, raw local request key and run ID with the fixed job name `inventory`. Only terminal observations enter the results. Both tables use the same saved IDs, so this checks export completeness only.

The [hosted Python client](../inventory_api.py) prefixes its keys with `inventory/`. Keep real receipts private and use the exact key sent. The module accepts 1–25 receipts from one project per call.
