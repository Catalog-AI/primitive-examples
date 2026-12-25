"""Optional wiring for the Full Stack FastAPI Template's backend."""

from uuid import UUID

from fastapi import APIRouter

from app.api.deps import CurrentUser

from ..routes import reports


def report_owner(user: CurrentUser) -> UUID:
    return user.id


def approved_batch(db, owner: UUID, key: str):
    # Keep both the grant and the account active through the report insert.
    return db.execute("""
        SELECT a.revision, a.batch
        FROM invoice_report_approvals AS a
        JOIN "user" AS u ON u.id = a.owner_id
        WHERE a.owner_id = %s AND a.request_id = %s
          AND a.revoked_at IS NULL AND u.is_active
        FOR SHARE OF a, u
    """, (owner, key)).fetchone()


def mount_reports(api_router: APIRouter, database: str) -> None:
    """Accept the template's SQLAlchemy URL or a plain Psycopg connection string."""
    if database.startswith("postgresql+psycopg://"):
        database = database.replace("postgresql+psycopg://", "postgresql://", 1)
    api_router.include_router(reports(database, report_owner, approved_batch), tags=["reports"])
