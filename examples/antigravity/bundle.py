"""Build a reproducible first-worker-trial ZIP from a reviewed checkout with Python 3.11+.

Runs the reviewed Node generator examples/first-worker.mjs in a private temporary
directory to create invoice-worker/. Never runs the generated code or overwrites a file.
"""

import hashlib
import io
import json
import os
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "first-worker-trial/"
PLUGIN = "primitive-first-worker/"
PLUGIN_FILES = [
    "LICENSE",
    "README.md",
    "plugin.json",
    "assets/logo.svg",
    "skills/try-first-worker/SKILL.md",
    "skills/try-first-worker/scripts/check-folder.mjs",
]
WORKER = "invoice-worker/"
# The skill uses only the local CLI, so leave out the HTTP routes and client.
WORKER_FILES = [
    "report.mts",
    "sample.json",
    "first-job/.gitignore",
    "first-job/LICENSE",
    "first-job/job.json",
    "first-job/worker.mjs",
    "first-job/check-job-input.mjs",
    "first-job/_serve.mjs",
]


def read(root, name):
    path = root / name
    # Comparing the real path rejects symlinks in any component below root.
    if os.path.realpath(path, strict=True) != str(path) or not path.is_file():
        raise ValueError(f"Not a regular file inside its source root: {name}")
    return path.read_bytes()


def generate_worker():
    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory).resolve()
        subprocess.run(
            ["node", str(ROOT / "examples/first-worker.mjs"), "--init", "--example"],
            cwd=temp,
            env={"PATH": os.environ.get("PATH", os.defpath), "HOME": str(temp), "TMPDIR": str(temp)},
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,  # Its next steps refer to the temporary directory.
            timeout=60,
            check=True,
        )
        files = {name: read(temp / WORKER, name) for name in WORKER_FILES}

    job = json.loads(files["first-job/job.json"])
    if job != {
        "spec": "./report.mts#buildReport",
        "sha256": hashlib.sha256(files["report.mts"]).hexdigest(),
    }:
        raise ValueError("Expected the invoice job and the digest of report.mts")
    if any(os.fsencode(path) in data for path in (ROOT, temp) for data in files.values()):
        raise ValueError("The generated worker contains a local path")
    if files["sample.json"] != b"[50, 75, 125]\n":
        raise ValueError("sample.json is not the expected sample")
    return files


def build():
    source = ROOT / "examples/antigravity"
    files = {"README.md": read(source, "README.md")}
    files |= {PLUGIN + name: read(source / PLUGIN, name) for name in PLUGIN_FILES}
    files |= {WORKER + name: data for name, data in generate_worker().items()}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(FOLDER + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3  # Unix, so the mode below applies.
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, data)
    return buffer.getvalue()


def main():
    if len(sys.argv) != 2 or not sys.argv[1].endswith(".zip"):
        sys.exit("Usage: python3 -ISB examples/antigravity/bundle.py PATH.zip")
    try:
        data = build()
        output = open(sys.argv[1], "xb")  # Refuses existing files and symlinks.
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f"No ZIP created: {error}")
    try:
        with output:
            output.write(data)
    except OSError as error:
        sys.exit(f"Incomplete ZIP left at the destination: {error}")
    print(hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
