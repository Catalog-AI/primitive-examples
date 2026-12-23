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

The default 300 units give 49,415 stockouts. To change the starting count,
edit `300` in `init` in `first_worker/local.py` before the first start.
Existing databases keep their saved count.

Edit `first_worker/app.py` to add routes. Before serving real users,
replace both demo grants with your own owner and approval checks.
The worker can repeat the calculation. Keep external effects out of it.
This project never needs a hosted job or key.
