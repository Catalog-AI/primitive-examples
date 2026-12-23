"""Submit and read a saved stock forecast from asyncio. Calculate it separately."""

import argparse
import asyncio
import json
import sqlite3
from pathlib import Path

from first_worker import local
from inventory_api import Stopped


def prepare(database):
    """Save the synthetic shop in a new file. Return its revision, approve nothing."""
    return local.init(Path(database))


def _view(saved):
    # The stock count is private input. Callers only need the state and result.
    return {name: saved[name] for name in ("state", "result") if name in saved}


async def submit(database, revision):
    """Approve one prepared revision without calculating it.

    Once the thread starts, cancelling the await cannot stop its write.
    Read this revision again after a cancellation or error.
    """
    # local opens, uses and closes every connection inside this one thread call.
    return _view(await asyncio.to_thread(local.approve, database, revision))


async def read(database, revision):
    """Check one revision once. Never approves or calculates."""
    return _view(await asyncio.to_thread(local.status, database, revision))


def pickup(database, revision):
    """Calculate this approved revision once, then return. Run outside the app."""
    # local.work(database, None) would pick any waiting job.
    if local.status(database, revision)["state"] != "pending":
        return False
    return local.work(database, revision) is not None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "approve", "read", "pickup"))
    parser.add_argument("database", type=Path)
    parser.add_argument("revision", nargs="?")
    args = parser.parse_args()
    if (args.command == "prepare") == (args.revision is not None):
        parser.error("supply a revision for every command except prepare")
    try:
        if args.command == "prepare":
            print(prepare(args.database))
        elif args.command == "pickup":
            print(json.dumps({"saved": pickup(args.database, args.revision)}))
        else:
            action = submit if args.command == "approve" else read
            print(json.dumps(asyncio.run(action(args.database, args.revision))))
    except (OSError, sqlite3.Error):
        parser.exit(1, "Check the database path and keep the original revision.\n")
    except Stopped as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
