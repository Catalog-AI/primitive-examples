"""Single-shop example. Start from python/ after preparing first-worker.sqlite."""

import sqlite3
from pathlib import Path

import streamlit as st

from first_worker import local
from first_worker.__main__ import DATABASE, local_receipt
from inventory_api import Stopped

# The receipt CLI and the worker both resolve the queue from the working folder.
if Path.cwd() != Path(__file__).resolve().parent:
    st.error("Stop Streamlit and restart it in the same folder as streamlit_stock.py.")
    st.stop()

st.title("Will 300 units last the month?")
st.caption("One synthetic shop shared by everyone who can reach this app.")

try:
    # A new tab reads the saved revision. A stale tab cannot approve a replacement.
    if "stock_revision" not in st.session_state:
        st.session_state.stock_revision = local_receipt()["revision"]
    revision = st.session_state.stock_revision
    forecast = local.status(DATABASE, revision)
    state = forecast["state"]
    if state == "ready" and st.button("Queue forecast"):
        local.approve(DATABASE, revision)
        st.rerun()
except (OSError, sqlite3.Error, Stopped):
    st.error("Could not confirm the forecast. Stop Streamlit and check the local receipt.")
    st.stop()

if state == "pending":
    st.info("Saved. You can stop Streamlit and run the worker.")
    st.button("Check status")  # A click reruns the read above.
elif state == "succeeded":
    result = forecast["result"]
    months = result["trials"]
    st.metric("Months with a stockout", f"{result['stockouts'] / months:.3%}")
    st.metric("Average unmet units per month", f"{result['totalShortfall'] / months:.2f}")
elif state == "unconfirmed":
    st.warning("Approval unconfirmed. Stop Streamlit and check the local receipt.")
elif state != "ready":
    st.error(f"Forecast ended with state {state}.")
