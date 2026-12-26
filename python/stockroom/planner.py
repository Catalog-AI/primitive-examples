"""Launch from python/ using the loopback settings in stockroom/README.md."""

import sys
from hashlib import sha256
from pathlib import Path

import streamlit as st

# Reuse stock only across consecutive valid reads of the same local file.
previous = st.session_state.pop("csv_dataset", None)

if (
    st.get_option("server.address") != "127.0.0.1"
    or st.get_option("browser.gatherUsageStats")
    or st.get_option("server.enableAgentApi")
    or Path.cwd() != Path(__file__).resolve().parents[1]
):
    st.error("Stop Streamlit. Use the local launch command in stockroom/README.md from python/.")
    st.stop()

from stockroom.__main__ import SAMPLE, counts, forecast, read_file

# Only the person starting Streamlit chooses a file. Never take a path from a widget.
private = len(sys.argv) == 3 and sys.argv[1] == "--csv"
if sys.argv[1:] and not private:
    st.error("Start with no script arguments or pass --csv and an absolute CSV path.")
    st.stop()

source = Path(sys.argv[2]) if private else Path("stockroom/weeks.csv")
try:
    if private and (not source.is_absolute() or source.suffix != ".csv"):
        raise ValueError
    raw = read_file(source)
    history = counts(raw)
    if not private and history != SAMPLE:
        raise ValueError
except (OSError, ValueError):
    st.error(
        "Check the CSV on the server. Use week,units and 4–520 consecutive "
        "Mondays with whole counts. Keep the original sample unchanged."
    )
    st.stop()

st.title("What if the delivery is late?")
st.caption(
    f"{'Local CSV' if private else 'Synthetic sample'} · {len(history)} weeks. "
    "Anyone who can reach this Streamlit server can see the results."
)
early, late = st.slider("Weeks until delivery, on time and delayed", 1, 12, (4, 10))
if private:
    # Keep the file identity on the server, out of the widget key.
    dataset = sha256(bytes(source) + b"\0" + raw).digest()
    st.session_state.csv_dataset = dataset
    if previous != dataset:
        st.session_state.csv_stock = None
available = st.number_input(
    "Units available after commitments", min_value=0,
    value=None if private else 180, key="csv_stock" if private else None,
)
if available is None:
    st.info("Enter the stock available for this file. Enter 0 if there is none.")
    st.stop()
if not 1 <= early < late <= 12:
    st.info("Choose two different delivery times.")
    st.stop()

gaps = []
for column, weeks in zip(st.columns(2), (early, late)):
    result = forecast({"history": history, "horizon": weeks, "seed": 7, "trials": 5000})
    gap = max(0, result["p90"] - available)
    gaps.append(gap)
    column.metric(f"{weeks}-week total · 90th percentile", f"{result['p90']:,} units")
    column.caption(f"Median {result['p50']:,} · shortfall {gap:,}")

change = gaps[1] - gaps[0]
st.write(
    f"The delay changes the shortfall by **{change:+,} units**."
    if change else "The shortfall stays the same."
)
st.caption(
    "The target covers at least 90% of 5,000 simulated totals. Sampling past "
    "weeks independently ignores trends, seasonality and incoming deliveries."
)

st.subheader("Save the delayed case for a worker")
st.write(
    "Nothing is queued. Copy the command, stop Streamlit with Ctrl+C and run it "
    "in the same terminal with the CSV unchanged. Choose a new private folder."
)
argument = '"$weekly_csv"' if private else "stockroom/weeks.csv"
st.code(
    f'python3 -EBS -m stockroom {argument} --horizon {late} --batch "$HOME/stockroom-{late}w"',
    language="bash",
)
st.caption(
    "Review first_worker/model.py in the new folder. Continue at prepare in "
    "stockroom/README.md and approve only the reviewed inputs and code."
)
