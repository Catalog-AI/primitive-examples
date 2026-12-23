# A FastAPI forecast that survives a restart

Open the folder created by `primitive-forecast-init` in two terminals.
Use Python 3.11+ with SQLite and uv. The first run installs dependencies.
Keep `first-worker.sqlite` private. It stores the request, result and
both local grants.

1. Start the API with `uv run python -m first_worker serve`.
2. In the other terminal, run `uv run python -m first_worker status`.
   Check the stock count. To approve the 100,000-month simulation, run
   `uv run python -m first_worker approve-local`. Keep the 202 status path.
3. Stop the API with Ctrl+C. Run `uv run python -m first_worker work`.
4. Restart the API and run `uv run python -m first_worker status` again at
   least five seconds after approval. Check the original path for success.
   If you lost the approval reply, check status before deciding to retry.

To capture just the result JSON, leave the server running and use
`uv run python -m first_worker status --wait 60` for step 4 after the initial
five seconds. It only checks your existing forecast. Exit 3 means there was
no final answer within the polling budget. You can check again without
approving another request.

The default 300 units give 49,415 stockouts. To change the starting count,
edit `300` in `init` in `first_worker/local.py` before the first start.
Existing databases keep their saved count.

## Change the simulation

Use a fresh project so you can check the result before creating a request.
Run `calculate(stock)` in `first_worker/local.py` with a sample count.
You can do this without starting the server or writing a database.

```sh
uv run python -c "from first_worker.local import calculate; print(calculate(300))"
```

Before editing the file, check the answer.

```text
{'trials': 100000, 'stockouts': 49415, 'totalShortfall': 1319085}
```

In `calculate`, change `seed * 21` to `seed * 20`. Each day now has up to 19
sales. Run the command again. At 300 units the forecast falls from 49,415
stockouts to 31,002 and the total shortfall falls to 645,685 units.

Keep the input and result within these limits.

- **Input:** a whole number from 0 to 10,000. The app checks this when it
  records stock. Calling `calculate` directly skips that check.
- **Demand:** a whole number from 0 to 600 each month, for 100,000 months.
- **Result:** exactly these three integer fields.
  - `trials` is always 100000.
  - `stockouts` counts months when demand exceeds stock, from 0 to 100000.
  - `totalShortfall` adds up the unmet units. It is at least `stockouts` and
    at most `stockouts * max(0, 600 - stock)`.
- **Repeatable:** the same input gives the same result. Keep the fixed seed
  and avoid files, network calls and other side effects.

The app rejects any other result fields or values outside these limits.

Follow steps 1 to 4 to check the edit across a restart. The result should
match the direct call. Finished requests keep their saved results. Use a
new project for a different calculation and keep the old database private.

This is a local simulation with synthetic demand. Editing it doesn't change
or deploy a production job.

## Build your app

Edit `first_worker/app.py` to add routes. Before serving real users,
replace both demo grants with your own owner and approval checks.
The worker can repeat the calculation. Keep external effects out of it.
This project never needs a hosted job or key.
