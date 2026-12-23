"""What can a new chat know if the app crashes right after approval?

Use the Pydantic AI environment from README.md, then run from the repository root.

    python -B python/chat_recovery_demo.py

Use only synthetic data. The final line is JSON. This script needs no network.
"""

import json
import multiprocessing
import os
import tempfile
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from pydantic_ai import models
from pydantic_ai.models.test import TestModel

from forecast_tools import Selection, reader, requester, resolve_request
from forecasts import connect, initialize, record_stock, refresh
from inventory_api import Stopped, require
from test_forecasts import RUN, TARGET, Fixture

HTTPS = "http.client.HTTPSConnection"
CRASHED = 23
# Each state maps to what the user can conclude, then what they cannot.
MEANING = {
    "pending": ("a run receipt was saved", "whether it is still running"),
    "succeeded": ("the saved run succeeded", "whether the forecast is right"),
    "unconfirmed": ("submission claimed, no receipt", "whether the worker accepted it"),
}


def approve_then_crash(selected, lose_reply, outbox):
    """App process. Submit one approved request, then die before the chat resumes."""
    service = Fixture()
    service.drop = lose_reply
    with models.override_allow_model_requests(False), patch(HTTPS, service.connection):
        pending = requester.run_sync(
            "Forecast this item", deps=selected, model=TestModel()
        ).output
        require(not service.calls, "A chat request must not contact the worker")
        # Simulated approval. A real app must authenticate the owner and show
        # the saved input, job version and maximum cost first.
        try:
            resolve_request(
                pending, selected, service.api, approved_revision=selected.revision
            )
            lost = False
        except Stopped:
            lost = True
    require(lost == lose_reply and len(service.requests) == 1, "Unexpected submission")
    outbox.send(len(service.accepted))
    os._exit(CRASHED)  # Skip all Python cleanup, as an abrupt exit would.


def new_chat(selected, outbox):
    """Reader process. It gets no messages, API client or service key."""
    blocked = patch(HTTPS, side_effect=AssertionError("The reader must stay local"))
    with models.override_allow_model_requests(False), blocked as network:
        result = reader.run_sync("Is it done?", deps=selected, model=TestModel())
        network.assert_not_called()
    # TestModel calls every available tool, so this also checks the tool list.
    answers = json.loads(result.output)
    require(list(answers) == ["forecast_status"], "The reader needs one status tool")
    outbox.send(answers["forecast_status"]["state"])


def in_new_process(work, *args, exit_code=0):
    """Spawn a fresh Python interpreter and return the one value it sends."""
    spawn = multiprocessing.get_context("spawn")
    inbox, outbox = spawn.Pipe(duplex=False)
    with inbox, outbox:
        process = spawn.Process(target=work, args=(*args, outbox))
        process.start()
        outbox.close()
        process.join(60)
        if process.is_alive():
            process.kill()
            process.join()
        require(process.exitcode == exit_code, "A demo process failed")
        require(inbox.poll(1), "The child produced no result")
        return inbox.recv()


def read_status(selected):
    before = selected.database.read_bytes()
    state = in_new_process(new_chat, selected)
    require(selected.database.read_bytes() == before, "The reader changed the database")
    return state


def scenario(lose_reply):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "stock.db"
        with closing(connect(path)) as db:
            initialize(db)
            revision = record_stock(db, 9, 37, 300, TARGET)
        # A real app rebuilds this from the signed-in owner and saved revision.
        selected = Selection(path, 9, revision)

        accepted = in_new_process(
            approve_then_crash, selected, lose_reply, exit_code=CRASHED
        )
        after_crash = read_status(selected)

        # The restarted app checks a saved receipt. Refresh never submits.
        service = Fixture()
        with patch(HTTPS, service.connection), closing(connect(path)) as db:
            refresh(db, service.api, selected.owner, selected.revision)
        after_refresh = read_status(selected)

    expected = ("unconfirmed",) * 2 if lose_reply else ("pending", "succeeded")
    require((after_crash, after_refresh) == expected, "Unexpected saved state")
    require(accepted == 1 and not service.requests, "Expected only one submission")
    reads = [path for method, path in service.calls if method == "GET"]
    run_reads = [path for path in reads if path.startswith("/v1/runs/")]
    require(
        run_reads == ([] if lose_reply else [f"/v1/runs/{RUN}"]),
        "Unexpected run lookup",
    )
    return {
        "new_chat_after_crash": after_crash,
        "can_conclude_after_crash": MEANING[after_crash][0],
        "cannot_conclude_after_crash": MEANING[after_crash][1],
        "new_chat_after_refresh": after_refresh,
        "can_conclude_after_refresh": MEANING[after_refresh][0],
        "cannot_conclude_after_refresh": MEANING[after_refresh][1],
        "submissions_after_crash": len(service.requests),
        "accepted_by_test_worker": accepted,
    }


def main():
    results = {"reply_saved": scenario(False), "reply_lost": scenario(True)}
    saved, lost = results.values()
    print("Offline Pydantic AI demo with a test model and a simulated worker.\n")
    rows = [("", *results), *((key, saved[key], lost[key]) for key in saved)]
    for label, left, right in rows:
        print(f"{label:31}{left!s:33}{right}".replace("_", " "))
    print(
        "\nFor an unconfirmed submission, check Runs outside chat before deciding what to do."
    )
    print(json.dumps({"synthetic": True, **results}, sort_keys=True))


if __name__ == "__main__":
    main()
