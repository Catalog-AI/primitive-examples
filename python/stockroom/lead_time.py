# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo==0.26.1"]
# ///

import marimo

__generated_with = "0.26.1"
app = marimo.App(width="medium")


@app.cell
def _():
    import json

    import marimo as mo

    return json, mo


@app.cell
def _(mo):
    mo.md("""
    # How long can the shop wait for a delivery?

    Start with 180 units. Can the shop cover four weeks of sales in at
    least 90% of simulations? Move the delivery to ten weeks, then see
    how much stock would close the gap.
    """)
    return


@app.cell
def _(mo):
    weeks = mo.ui.slider(
        1, 12, step=1, value=4, show_value=True, label="Weeks until delivery"
    )
    stock = mo.ui.slider(
        0, 600, step=1, value=180, include_input=True, label="Units available"
    )
    mo.vstack([weeks, stock])
    return stock, weeks


@app.cell
def _():
    # Sample forecast outputs from stockroom/model.py. Keep this file standalone
    # for the browser. Each row is p10, p50, p90 and mean for horizons 1 to 12.
    scenarios = [
        (40, 46, 53, 46.33),
        (82, 93, 102, 92.66),
        (127, 139, 151, 138.99),
        (171, 185, 199, 185.32),
        (217, 231, 247, 231.66),
        (262, 278, 294, 277.89),
        (306, 324, 342, 324.10),
        (351, 370, 389, 370.47),
        (396, 417, 437, 416.71),
        (442, 463, 484, 462.94),
        (487, 509, 531, 509.24),
        (533, 556, 578, 555.62),
    ]
    return (scenarios,)


@app.cell
def _(mo, scenarios, stock, weeks):
    _target = scenarios[weeks.value - 1][2]
    _gap = max(0, _target - stock.value)
    _covered = max(
        (_w for _w, _row in enumerate(scenarios, 1) if _row[2] <= stock.value),
        default=0,
    )
    mo.hstack(
        [
            mo.stat(_target, label="90th percentile (units)", bordered=True),
            mo.stat(_gap, label="Shortfall (units)", bordered=True),
            mo.stat(_covered, label="Weeks covered (up to 12)", bordered=True),
        ],
        widths="equal",
    )
    return


@app.cell
def _(mo):
    mo.md("""
    **Weeks covered** is the longest wait in this example for which the
    90th percentile of total sales fits the available stock.

    The notebook uses 12 precomputed forecasts. In each of 5,000 trials,
    the model draws one sales count per week from 12 synthetic weekly
    totals, with replacement and seed 7. It ignores trends, seasonality
    and incoming stock.

    ## Check the forecast in a separate process

    Download the selected forecast and its sample inputs. Changing stock
    affects the gap only. The file contains no stock level or order.
    """)
    return


@app.cell
def _(json, mo, scenarios, weeks):
    _horizon = weeks.value
    _low, _middle, _high, _mean = scenarios[_horizon - 1]
    _record = {
        "version": "ef4d9c70baadb54b241151c04c29f0f914de7ae6",
        "input": {
            "history": [42, 38, 51, 47, 40, 55, 49, 44, 53, 46, 50, 41],
            "horizon": _horizon,
            "trials": 5000,
            "seed": 7,
        },
        "expected": {
            "horizon": _horizon,
            "trials": 5000,
            "p10": _low,
            "p50": _middle,
            "p90": _high,
            "mean": _mean,
        },
    }
    mo.download(
        data=json.dumps(_record, indent=2).encode("utf-8"),
        filename="forecast-replay.json",
        mimetype="application/json",
        label="Download replay",
    )
    return


@app.cell
def _(mo):
    mo.md("""
    In a local checkout of the [Python example](https://github.com/primitivesystemsdev/examples/tree/main/python/stockroom),
    run this in the `python/` directory with Python 3.11+. Adjust the
    download path if needed.

    ```sh
    python3 -EBS -m stockroom "$HOME/Downloads/forecast-replay.json"
    ```

    Python reruns the model and checks all six fields. To save a request
    for later, follow the [separate worker steps](https://github.com/primitivesystemsdev/examples/tree/main/python/stockroom#finish-in-another-python-process)
    with the same JSON file on a machine with persistent local disk.
    The notebook itself starts no worker.
    """)
    return


if __name__ == "__main__":
    app.run()
