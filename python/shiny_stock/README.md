# Keep a Shiny for Python app responsive during a forecast

How much profit would a shop miss if it ordered 300 units a month? Run a
simulation in another process and change the next order while it works.
The app uses synthetic demand on your machine. No account or hosted job is needed.

## Create the app from GitHub

Use a fresh Python 3.11+ virtual environment. Review the
[pinned example](https://github.com/primitivesystemsdev/examples/tree/c31cb0210b67c2500e6a71ce2573a148209163d5/python/shiny_stock)
and choose a new folder name. Setup downloads the repository archive and
Python dependencies. The commit pins the example source.

```sh
python -m pip install --only-binary=:all: shiny==1.11.0
shiny create --github primitivesystemsdev/examples@c31cb0210b67c2500e6a71ce2573a148209163d5 --template stock-risk --dir my-shop
cd my-shop
python test_stock.py
shiny run --host 127.0.0.1 app.py
```

Open the local URL Shiny prints. If you already have the examples checkout,
install the same dependency and run `shiny run --host 127.0.0.1 app-core.py`
from `python/shiny_stock/`.

## Check which inputs the worker used

1. Leave the sliders at 300 units and `$5` profit. Click **Simulate 100,000 months**.
   Move the order to 350. The next order now shows `$1,750` if it sells out.
2. The forecast still shows **300 units**, 49,415 stockouts and `$65.95` in
   lost profit per month. Change the profit to `$10`. The same result now
   costs `$131.91` per month without running the simulation again.
3. Click again. For 350 units expect 6,318 stockouts and `$9.48` per month.

Each run uses the same sequence of daily demand from 0 to 20 over 30-day
months. Each month starts with fresh stock. The [extended task](https://shiny.posit.co/py/docs/nonblocking.html)
sends the order size at click time to one shared worker process.
Each Shiny session keeps its own result in memory. Closing a tab can leave a
calculation finishing with no one to receive it. There is no login or saved
result. Use only the synthetic inputs here.

If the result must survive a restart, try the [FastAPI and SQLite worker](https://github.com/primitivesystemsdev/examples/blob/main/python/first_worker/README.md).
It uses the same demand model and saves the request before returning HTTP 202.
