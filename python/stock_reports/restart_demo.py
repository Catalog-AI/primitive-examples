"""Approve a synthetic stock forecast, exit Django, run it and return for the CSV."""

import csv
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def admin_step(*, approve):
    """Exercise the real admin actions in our disposable startproject scaffold."""
    from django.conf import settings
    from django.contrib.auth import get_user_model
    from django.contrib.auth.models import Permission
    from django.test import Client
    from django.urls import reverse

    from first_worker.local import LocalJob
    from .models import StockReport

    if settings.DEBUG is not True or type(settings.INVENTORY_API) is not LocalJob:
        raise RuntimeError("Expected the local demo project")
    users = get_user_model().objects
    if approve:
        owner = users.create_user("buyer", is_staff=True)
        owner.user_permissions.add(*Permission.objects.filter(
            content_type__app_label="stock_reports",
            codename__in=["view_stockreport", "change_stockreport"],
        ))
        report = StockReport.capture(owner, 42, 300)
    else:
        owner = users.get(username="buyer")
        report = StockReport.objects.get(owner=owner)

    client = Client(HTTP_HOST="localhost")
    client.force_login(owner)
    url = reverse("admin:stock_reports_stockreport_changelist")

    def action(name):
        return client.post(url, {"action": name, "index": "0", "_selected_action": str(report.pk)})

    if approve:
        action("start")
        report.refresh_from_db()
        assert report.state == "pending" and report.run
        assert settings.INVENTORY_API.read(report.run)["status"] == "queued"
        print(report.pk)
        return

    assert report.state == "pending"
    run = report.run
    action("refresh")
    report.refresh_from_db()
    assert report.run == run and report.state == "succeeded"
    response = action("download")
    assert response.status_code == 200 and response["Content-Type"] == "text/csv"
    data = response.content.decode()
    _, row = csv.reader(data.splitlines())
    assert row == ["42", report.captured.isoformat(), "300", "100000", "49415", "1319085"]
    print(data, end="")


def run(project):
    # Don't inherit a caller's settings module, project imports or service keys.
    env = {
        "PYTHONPATH": str(Path(__file__).resolve().parents[1]),
        "PATH": os.defpath,
        "HOME": str(project),
        "TMPDIR": str(project),
    }
    if "SystemRoot" in os.environ:
        env["SystemRoot"] = os.environ["SystemRoot"]

    def python(*args):
        return subprocess.run(
            [sys.executable, "-B", *args], cwd=project, env=env,
            check=True, text=True, stdout=subprocess.PIPE, timeout=30,
        ).stdout

    python("-m", "django", "startproject", "shop", ".")
    with (project / "shop/settings.py").open("a", encoding="utf-8") as settings:
        settings.write("""
from first_worker.local import LocalJob
INSTALLED_APPS += ["stock_reports"]
INVENTORY_API = LocalJob(BASE_DIR / "local-jobs.sqlite3")
""")
    python("manage.py", "migrate", "--run-syncdb", "--noinput")
    python("manage.py", "local_forecast", "--init")
    admin = ("manage.py", "shell", "--no-imports", "-c")
    step = "from stock_reports.restart_demo import admin_step\n"
    report = python(*admin, step + "admin_step(approve=True)").strip()
    print(f"Report {report} is pending. Django exited before pickup.")
    python("manage.py", "local_forecast", "--report", report)  # Discard the worker's reply.
    print(python("manage.py", "local_forecast", "--status", report), end="")
    print(python(*admin, step + "admin_step(approve=False)"), end="")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(Path(directory))
