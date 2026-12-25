"""One connection per operation, closed even when COMMIT raises."""

from contextlib import closing, contextmanager

import psycopg


@contextmanager
def transaction(database):
    if not database.strip():
        raise ValueError("Choose the app database explicitly.")

    with closing(psycopg.connect(database)) as db:
        db.isolation_level = psycopg.IsolationLevel.READ_COMMITTED
        with db.transaction():
            yield db
