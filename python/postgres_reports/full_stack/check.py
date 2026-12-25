"""Run with Python -IB from the pinned backend/ and a disposable TEST_REPORT_DSN."""

import asyncio
import os
import secrets
import subprocess
import sys
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID, uuid4

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.types.json import Jsonb

HERE = Path(__file__).resolve().parent
EXAMPLES = HERE.parent.parent
sys.path.insert(0, str(EXAMPLES))
from postgres_reports.db import transaction  # noqa: E402

OWNER, OTHER = UUID(int=1), UUID(int=2)
BATCH = {"invoices": [50, 75], "payment": 125}
REVISION = "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
DIGEST = "db9a9e44052b8ed579e7166d357fa98fde984fea07fc7d48c1010d4ba6d49879"


async def fixture(backend, phase):
    """Start a fresh app. Only the database dependency points at a test engine."""
    database = os.environ["TEST_REPORT_DSN"]
    with transaction(database) as db:
        schema = db.execute("SELECT current_schema()").fetchone()[0]
        if schema != os.environ["TEST_REPORT_SCHEMA"] or not schema.startswith("test_reports_"):
            raise SystemExit("Expected the private test schema.")

    sys.path.insert(0, backend)
    from httpx import ASGITransport, AsyncClient
    from sqlmodel import SQLModel, Session, create_engine

    from app.api.deps import get_db
    from app.api.main import api_router
    from app.core.config import settings
    from app.core.security import create_access_token
    from app.models import User
    from postgres_reports.full_stack.adapter import mount_reports

    mount_reports(api_router, database)
    from app.main import app

    engine = create_engine("postgresql+psycopg://", creator=lambda: psycopg.connect(database))

    def get_test_db():
        with Session(engine) as session:
            yield session

    def signed_in(user_id):
        token = create_access_token(user_id, timedelta(minutes=5))
        return {"Authorization": f"Bearer {token}"}

    app.dependency_overrides[get_db] = get_test_db
    path = settings.API_V1_STR + "/reports/march"
    operation = app.openapi()["paths"]["/api/v1/reports/{key}"]["post"]
    assert operation["operationId"] == "reports-submit"
    assert "requestBody" not in operation
    owner, other = signed_in(OWNER), signed_in(OTHER)
    try:
        if phase == "submit":
            SQLModel.metadata.create_all(engine)
            with Session(engine) as session:
                for identity in (OWNER, OTHER):
                    session.add(User(id=identity, email=f"{identity.int}@example.com",
                                     hashed_password="unused"))
                session.commit()
            with transaction(database) as db:
                db.execute((HERE.parent / "schema.sql").read_text())
                db.execute((HERE / "approvals.sql").read_text())

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://testserver",
        ) as client:
            assert (await client.get(path)).status_code == 401
            assert (await client.get(path, headers=other)).status_code == 404
            if phase == "submit":
                assert (await client.post(path, headers=owner, json=BATCH)).status_code == 403
                with transaction(database) as db:
                    db.execute("""
                        INSERT INTO invoice_report_approvals
                            (owner_id, request_id, revision, batch) VALUES (%s, 'march', %s, %s)
                    """, (OWNER, REVISION, Jsonb(BATCH)))
                wrong_owner = await client.post(path, headers=other, json={"owner": str(OWNER)})
                assert wrong_owner.status_code == 403
                assert (await client.post(path, headers=owner)).status_code == 202
                print("Accepted the approved batch. Discarding the response.")
                return

            assert (await client.post(path, headers=owner)).status_code == 403
            reply = await client.get(path, headers=owner)
            assert reply.status_code == 200 and reply.headers["cache-control"] == "no-store"
            expected = {"id": "march", "revision": REVISION, "inputSha256": DIGEST, "state": phase}
            if phase == "succeeded":
                expected["result"] = {"minimumInvoices": 2}
            assert reply.json() == expected
            if phase == "succeeded":
                with transaction(database) as db:
                    db.execute('UPDATE "user" SET is_active = false WHERE id = %s', (OWNER,))
                assert (await client.get(path, headers=owner)).status_code == 400
                assert (await client.post(path, headers=owner)).status_code == 400
            print(phase, "after revocation. The other user received 404.")
    finally:
        engine.dispose()


def run():
    backend = Path.cwd().resolve()
    if not (backend / "app/api/deps.py").is_file():
        raise SystemExit("Run from the reviewed template's backend/ directory.")
    base = os.environ.get("TEST_REPORT_DSN", "")
    if not base.strip():
        raise SystemExit("Set TEST_REPORT_DSN to a disposable PostgreSQL database.")
    schema = "test_reports_" + uuid4().hex
    database = make_conninfo(base, options=f"-csearch_path={schema} -clock_timeout=5s")
    with transaction(base) as db:
        db.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    try:
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            isolated = root / "backend"
            isolated.mkdir()  # Settings load ../.env relative to this empty directory.
            clean = {"HOME": str(root), "TMPDIR": str(root), "PATH": os.defpath}

            def api(phase):
                env = dict(
                    clean, TEST_REPORT_DSN=database, TEST_REPORT_SCHEMA=schema,
                    FASTAPI_ENV="development", PROJECT_NAME="Report test",
                    FIRST_SUPERUSER="demo@example.com", FIRST_SUPERUSER_PASSWORD="unused",
                    SECRET_KEY=secrets.token_urlsafe(32),
                    DATABASE_URL="postgresql://unused@127.0.0.1:1/unused",
                )
                subprocess.run(
                    [sys.executable, "-IB", str(HERE / "check.py"), str(backend), phase],
                    env=env, cwd=isolated, check=True, timeout=45,
                )

            api("submit")
            with transaction(database) as db:
                revoked = db.execute("""
                    UPDATE invoice_report_approvals SET revoked_at = current_timestamp
                    WHERE owner_id = %s AND request_id = 'march'
                """, (OWNER,))
                assert revoked.rowcount == 1
            api("pending")
            subprocess.run(
                [sys.executable, "-EB", "-m", "postgres_reports.worker"],
                env={**clean, "REPORT_DSN": database}, cwd=EXAMPLES, check=True, timeout=30,
            )
            api("succeeded")
    finally:
        with transaction(base) as db:
            db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without Python optimization so the checks execute.")
    if len(sys.argv) == 1:
        run()
    elif len(sys.argv) == 3 and sys.argv[2] in {"submit", "pending", "succeeded"}:
        asyncio.run(fixture(sys.argv[1], sys.argv[2]))
    else:
        raise SystemExit("Run check.py without arguments.")
