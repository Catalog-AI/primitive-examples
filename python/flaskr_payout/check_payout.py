"""Run inside Flaskr with the tutorial's app, client and runner fixtures."""

import subprocess
import sys

from flaskr.report_jobs.jobs import Jobs


def test_payout(app, client, runner, tmp_path):
    queue = tmp_path / "reports.sqlite"
    app.config["PAYOUT_DB"] = queue
    Jobs(queue).init()

    def read_as(user_id):
        # Flaskr's tests/data.sql gives "test" ID 1 and "other" ID 2.
        with client.session_transaction() as session:
            session["user_id"] = user_id
        response = client.get("/my-payout")
        assert response.cache_control.no_store
        return response

    command = ["queue-payout", "test"]
    assert client.get("/my-payout").status_code == 401
    assert runner.invoke(args=command, input="n\n").exit_code != 0
    assert read_as(1).status_code == 404
    saved = runner.invoke(args=command, input="y\n")
    assert saved.exit_code == 0, saved.output
    pending = read_as(1).get_json()
    assert pending["state"] == "pending"
    assert read_as(2).status_code == 404

    subprocess.run(
        [sys.executable, "-EB", "-m", "flaskr.report_jobs", "work", str(queue)],
        check=True,
    )
    assert read_as(1).get_json() == {
        **pending, "state": "succeeded", "result": {"minimumInvoices": 2}
    }
    assert read_as(2).status_code == 404
    replay = runner.invoke(args=command)
    assert replay.exit_code == 0 and "already exists" in replay.output
    assert not Jobs(queue).work_one()
