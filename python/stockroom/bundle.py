"""Build a reproducible stockroom-weekly ZIP. Never overwrites a file."""

import argparse
import hashlib
import io
import stat
import sys
import zipfile

from first_worker.bundle_batch import ROOT, SOURCES

FOLDER = "stockroom-weekly/"
# --batch rebuilds the worker from its original sources, so keep their paths.
FILES = {
    "LICENSE", "first_worker/__init__.py", "first_worker/bundle_batch.py",
    *SOURCES.values(),
    "forecast_routes.py", "first_worker/app.py", "stockroom/FASTAPI.md",
    "stockroom/__main__.py", "stockroom/model.py", "stockroom/weeks.csv",
}


def build():
    sources = {name: name for name in FILES}
    sources["README.md"] = "stockroom-weekly.md"
    files = {}
    for name, source in sources.items():
        path = ROOT / source
        if path.resolve(strict=True) != path or not path.is_file():
            raise OSError(f"Not a regular file inside the example: {source}")
        files[name] = path.read_bytes()
    buffer = io.BytesIO()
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
        output = open(destination, "xb")  # Also refuses dangling symlinks.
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
