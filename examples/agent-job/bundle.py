"""Build agent-forecast.zip from a trusted checkout and a new worker directory."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "agent-forecast/"
SOURCES = {
    "LICENSE": "LICENSE",
    "examples/agent-job/WALKTHROUGH.md": "README.md",
    "examples/agent-job/package.json": "package.json",
    "examples/agent-job/package-lock.json": "package-lock.json",
    "examples/openai-agents-forecast/forecast.mts": "forecast.mts",
    "examples/tanstack-ai-forecast/demo.mts": "demo.mts",
    "examples/tanstack-ai-forecast/tools.mts": "tools.mts",
    "examples/mcp-tasks/status.ts": "forecast-worker/status.ts",
    "examples/mcp-tasks/check-status.ts": "check-status.ts",
}
GENERATED = {
    "forecast.ts", "package.json", "route-demo.mjs", "sample.json",
    "first-job/.gitignore", "first-job/LICENSE", "first-job/README.md",
    "first-job/_serve.mjs", "first-job/check-job-input.mjs",
    "first-job/client.d.mts", "first-job/client.mjs", "first-job/job.json",
    "first-job/route.d.mts", "first-job/route.mjs", "first-job/worker.mjs",
}


def read(root, name):
    path = root / name
    if path.resolve(strict=True) != path or not path.is_file():
        raise ValueError(f"Expected a regular file: {name}")
    return path.read_bytes()


def generate(root):
    # Never reuse a queue, approvals or even a sample from the caller's directory.
    node = shutil.which("node")
    if not node:
        raise ValueError("Install Node.js first")
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp).resolve()
        subprocess.run(
            [str(Path(node).absolute()), str(root / "examples/first-worker.mjs"), "--init", "--forecast"],
            cwd=work, stdout=subprocess.DEVNULL, check=True, timeout=30,
            env={"PATH": os.environ["PATH"], "HOME": str(work), "TMPDIR": str(work)},
        )
        folder = work / "forecast-worker"
        if folder.resolve(strict=True) != folder:
            raise ValueError("Unexpected worker directory")
        files = {path.relative_to(folder).as_posix() for path in folder.rglob("*")
                 if path.is_symlink() or not path.is_dir()}
        if files != GENERATED:
            raise ValueError("Check the generated worker's file list before publishing")
        return {"forecast-worker/" + name: read(folder, name) for name in GENERATED}


def build(root=ROOT):
    root = Path(root).resolve(strict=True)
    files = {name: read(root, source) for source, name in SOURCES.items()}
    package = json.loads(files["package.json"])
    lock = json.loads(files["package-lock.json"])["packages"]
    if package.get("private") is not True or package["dependencies"] != lock[""]["dependencies"]:
        raise ValueError("Check the private package and lockfile")
    worker = generate(root)
    if worker.keys() & files.keys():
        raise ValueError("A source would overwrite a worker file")
    files.update(worker)
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_STORED) as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(FOLDER + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o600) << 16
            archive.writestr(info, files[name])
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", metavar="OUTPUT.zip", type=Path)
    path = parser.parse_args().output
    try:
        data = build()
        with path.open("xb") as output:
            output.write(data)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f"Build failed. Do not use the destination: {error}")
    print(hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
