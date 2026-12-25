"""Build a reproducible report-worker.zip from a clean checkout. Never overwrites a file."""

import argparse
import hashlib
import io
import json
import os
import stat
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "report-worker/"
# Must match the report-worker files in registry.json.
SOURCES = {
    "LICENSE": "LICENSE",
    "examples/own-function/.gitignore": ".gitignore",
    "examples/own-function/INSTALL.md": "README.md",
    "examples/own-function/src/report.ts": "report.mts",
    "examples/own-function/sample.json": "sample.json",
    "examples/own-function/report-demo.mjs": "report-demo.mjs",
    "examples/own-function/report-route.mjs": "report-route.mjs",
    "examples/own-function/check-approved.mjs": "check-approved.mjs",
    "examples/own-function/requests.mts": "requests.mts",
    "examples/own-function/result.mts": "result.mts",
    "examples/function-client.mjs": "first-job/client.mjs",
    "examples/function-client.d.mts": "first-job/client.d.mts",
    "examples/function-worker.mjs": "first-job/worker.mjs",
    "examples/own-function/serve.mjs": "first-job/_serve.mjs",
    "examples/check-job-input.mjs": "first-job/check-job-input.mjs",
    "examples/own-function/report-job.json": "first-job/job.json",
}


def read(root, source):
    path = root / source
    if os.path.realpath(path, strict=True) != str(path) or not path.is_file():
        raise OSError(f"Not a regular file inside the repository: {source}")
    return path.read_bytes()


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("registry.json repeats an object key")
    return result


def check_registry(data):
    registry = json.loads(data, object_pairs_hook=unique_keys)
    try:
        items = [item for item in registry["items"] if item["name"] == "report-worker"]
        [item] = items
        files = item["files"]
    except (KeyError, TypeError, ValueError):
        raise ValueError("registry.json needs exactly one valid report-worker item") from None
    expected = [
        {"path": source, "type": "registry:file", "target": f"~/{FOLDER}{name}"}
        for source, name in SOURCES.items()
    ]
    # Expected entries are distinct, so equal lengths also rule out duplicates.
    if not isinstance(files, list) or len(files) != len(expected) or any(entry not in files for entry in expected):
        raise ValueError("registry.json does not match the report-worker file list")


def build(root=ROOT):
    root = Path(root).resolve(strict=True)
    check_registry(read(root, "registry.json"))
    files = {name: read(root, source) for source, name in SOURCES.items()}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(FOLDER + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3  # Use Unix file modes on every build host.
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, data)
    return buffer.getvalue()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", metavar="OUTPUT.zip")
    destination = parser.parse_args(argv).output
    try:
        data = build()
        output = open(destination, "xb")  # Refuses existing files and symlinks.
    except (OSError, ValueError) as error:
        sys.exit(f"No ZIP created: {error}")
    try:
        with output:
            output.write(data)
    except OSError as error:
        sys.exit(f"Incomplete ZIP left at the destination: {error}")
    print(hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
