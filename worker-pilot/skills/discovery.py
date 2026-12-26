"""Build the static skills catalog beside the install page, without running a CLI.

From the reviewed release checkout, run
    python3 worker-pilot/skills/discovery.py path/to/site/skills
Publish the resulting .well-known directory along with the page.
"""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[2]
GUIDES = ("first-node-csv-worker", "first-fastapi-worker", "first-django-worker",
          "approved-job-receipt", "first-pydantic-ai-worker")
SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json"


def build(page):
    source = ROOT / "skills"
    catalog = json.loads((source / "index.json").read_bytes())["skills"]
    license_text = (source / "LICENSE").read_bytes()
    if [item["name"] for item in catalog] != list(GUIDES) or license_text != (ROOT / "LICENSE").read_bytes():
        raise ValueError("Check the reviewed guides and license")
    entries, archives = [], {}
    for item in catalog:
        name = item["name"]
        paths = ["SKILL.md"]
        if name == "approved-job-receipt":
            paths.append("references/acceptance.md")
        files = {path: (source / name / path).read_bytes() for path in paths}
        version = ".".join(sha256(data).hexdigest() for data in files.values())
        if item["files"] != paths or item["version"] != version:
            raise ValueError(f"Check skills/index.json for {name}")
        header = re.match(r"---\nname: ([\w-]+)\n(?:license: MIT\n)?description: (.+)\n---\n",
                          files["SKILL.md"].decode())
        if not header or header[1] != name:
            raise ValueError(f"Check frontmatter for {name}")

        # Manual downloads include a parent folder. The CLI expects SKILL.md at the root.
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            for path, data in {**files, "LICENSE": license_text}.items():
                info = ZipInfo(path)  # Fixed timestamp and uncompressed bytes.
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                archive.writestr(info, data)
        digest = sha256(buffer.getvalue()).hexdigest()
        filename = f"{name}-{digest}.zip"
        archives[filename] = buffer.getvalue()
        entries.append(dict(name=name, description=header[2], type="archive",
                            url="./" + filename, digest="sha256:" + digest))

    output = page / ".well-known" / "agent-skills"
    output.mkdir(parents=True, exist_ok=False)
    for filename, data in archives.items():
        (output / filename).write_bytes(data)
    index = {"$schema": SCHEMA, "skills": entries}
    (output / "index.json").write_bytes((json.dumps(index, indent=2) + "\n").encode())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    build(Path(sys.argv[1]))
