"""Build a reproducible first-python-batch.zip. Never overwrites a file."""

import argparse
import hashlib
import io
import stat
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDER = "first-python-batch/"
SOURCES = {
    "LICENSE": "LICENSE",
    "README.md": "first_worker/BATCH.md",
    "first_worker/__main__.py": "first_worker/__main__.py",
    "first_worker/calculation.py": "first_worker/calculation.py",
    "first_worker/local.py": "first_worker/local.py",
    "first_worker/model.py": "first_worker/example_model.py",
    "forecasts.py": "forecasts.py",
    "inventory_api.py": "inventory_api.py",
    "run_batch.py": "first_worker/run_batch.py",
}
# Keep both equal to scaffold.project_files(calculation=True).
GENERATED = {
    ".gitignore": b".venv/\n__pycache__/\nfirst-worker.sqlite*\ncalculation.sqlite*\n",
    "first_worker/__init__.py": b"from . import calculation as CALCULATION\n",
}


def build():
    files = GENERATED.copy()
    for name, source in SOURCES.items():
        path = ROOT / source
        if path.resolve(strict=True) != path or not path.is_file():
            raise OSError(f"Not a regular file inside the example: {source}")
        files[name] = path.read_bytes()
    buffer = io.BytesIO()
    # Stored members do not depend on the host's zlib version.
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(FOLDER + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3  # Use Unix file modes on every build host.
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, data)
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", metavar="OUTPUT.zip")
    destination = parser.parse_args().output
    try:
        data = build()
        output = open(destination, "xb")
    except OSError as error:
        sys.exit(f"No ZIP created: {error}")
    try:
        with output:
            output.write(data)
    except OSError as error:
        sys.exit(f"Incomplete ZIP left at the destination: {error}")
    print(hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
