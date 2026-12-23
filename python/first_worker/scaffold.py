"""Create an editable FastAPI project in a new child directory."""

import argparse
import json
from importlib.metadata import distribution
from pathlib import Path

APP_FILES = (
    "first_worker/__init__.py",
    "first_worker/__main__.py",
    "first_worker/app.py",
    "first_worker/local.py",
    "forecast_routes.py",
    "forecasts.py",
    "inventory_api.py",
)


def project_files():
    package = distribution("primitive-fastapi-forecast-demo")
    files = {name: package.locate_file(name).read_bytes() for name in APP_FILES}
    license_text = package.read_text("licenses/LICENSE")
    if not license_text:
        raise SystemExit("Missing package license. No project created.")
    files["LICENSE"] = license_text.encode()
    files["README.md"] = package.locate_file("first_worker/PROJECT.md").read_bytes()
    files[".gitignore"] = b".venv/\n__pycache__/\nfirst-worker.sqlite*\n"
    files["pyproject.toml"] = f"""[project]
name = "stock-forecast"
version = "0.0.0"
classifiers = ["Private :: Do Not Upload"]
requires-python = {json.dumps(package.metadata["Requires-Python"])}
dependencies = {json.dumps(package.requires)}
""".encode()
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("directory", type=Path)
    folder = parser.parse_args().directory
    if folder.parent != Path(".") or folder.name in ("", ".."):
        parser.error("Choose a new folder name in the current directory.")

    files = project_files()
    try:
        folder.mkdir(mode=0o700)
    except FileExistsError:
        parser.error("Destination exists. Choose a new folder name.")
    except OSError as error:
        parser.error(f"Cannot create the project directory. {error.strerror}")
    try:
        (folder / "first_worker").mkdir()
        for name, data in files.items():
            with (folder / name).open("xb") as stream:
                stream.write(data)
    except OSError as error:
        parser.error(f"Incomplete project. Check the new directory. {error.strerror}")
    print(f"Created {folder}. See README.md to run the worker without HTTP.")
    print("For FastAPI, open it in two terminals.")
    print("Start with uv run python -m first_worker serve")
