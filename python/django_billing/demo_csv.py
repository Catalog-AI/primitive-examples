"""Run the development checks with a disposable billing app and two synthetic customers."""

import argparse
import json
import secrets
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

SCHEMA = '''
from django.conf import settings
from django.db import models
from .match_csv import MatchCsv


class InvoiceReview(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, models.PROTECT, related_name="+")
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, models.PROTECT, related_name="+")
    reference = models.CharField(max_length=64)
    batch = models.JSONField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["owner", "reference"], name="one_review_per_owner")
        ]
'''


def build(folder):
    app = Path(folder) / "billing"
    app.mkdir()
    (app / "__init__.py").touch()
    (app / "models.py").write_text(SCHEMA, encoding="utf-8")
    source = Path(__file__).parent
    for name in ("matches.py", "match_csv.py", "match_rows.py", "export_matches.py"):
        shutil.copyfile(source / name, app / name)
    shutil.copyfile(source / "check_export_matches.py", app / "test_export_matches.py")


def _show_csv(path):
    from django.conf import settings

    if settings.DATABASES["default"]["NAME"] != ":memory:":
        raise SystemExit("Run the CSV example in its disposable app.")

    from billing.export_matches import finish
    from billing.test_export_matches import ReviewSample

    sample = ReviewSample()
    sample.prepare(path)
    pending = sample.action(sample.ids)
    if pending.status_code != 202 or finish(json.loads(pending.content)["key"]) != "Saved":
        raise SystemExit("The selected matches did not finish.")
    response = sample.action(sample.ids)
    other = sample.queue.read(sample.other.owner_id, sample.other.reference)
    if response.status_code != 200 or not other or other["state"] != "pending":
        raise SystemExit("Could not confirm the download and the unrelated job.")

    for row in (sample.first, sample.second):
        amounts = " + ".join(map(str, row.batch["invoices"]))
        print(f"Review {row.pk} has {amounts} cents for a {row.batch['payment']}-cent payment.",
              file=sys.stderr)
    print("A blank count means no match. The other customer's job is still pending.", file=sys.stderr)
    sys.stdout.buffer.write(response.content)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--csv", action="store_true", help="Run the worker here and print the admin CSV.")
    args = parser.parse_args()

    import django
    from django.conf import settings
    from django.core.management import call_command

    with TemporaryDirectory() as folder:
        build(folder)
        sys.path.insert(0, folder)
        settings.configure(
            SECRET_KEY=secrets.token_hex(),
            USE_I18N=False,
            INVOICE_MATCH_DATABASE=Path(folder) / "matches.sqlite",
            INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "billing"],
            DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
            DEFAULT_AUTO_FIELD="django.db.models.BigAutoField",
        )
        django.setup()
        if args.csv:
            call_command("migrate", run_syncdb=True, interactive=False, verbosity=0)
            _show_csv(settings.INVOICE_MATCH_DATABASE)
        else:
            call_command("test", "billing.test_export_matches", interactive=False, verbosity=2)


if __name__ == "__main__":
    main()
