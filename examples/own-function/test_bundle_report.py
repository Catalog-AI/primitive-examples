"""Test the report-worker ZIP. Changes only temporary files."""

import hashlib
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True  # Keep the checkout clean.
import bundle_report

REGISTRY = (bundle_report.ROOT / "registry.json").read_bytes()
REPORT = next(i for i in json.loads(REGISTRY)["items"] if i["name"] == "report-worker")
EXTRA = {"path": "private.txt", "type": "registry:file", "target": "~/report-worker/private.txt"}


class BundleReportTest(unittest.TestCase):
    def setUp(self):
        self.temp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.root = self.temp / "repo"
        for source in bundle_report.SOURCES:
            path = self.root / source
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(source.encode() + b"\r\n\x00\xff")
        (self.root / "registry.json").write_bytes(REGISTRY)

    def check_archive(self, data, root):
        pairs = {file["target"][2:]: file["path"] for file in REPORT["files"]}
        self.assertEqual(len(pairs), 16)
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            self.assertEqual(archive.namelist(), sorted(pairs))
            for info in archive.infolist():
                self.assertEqual(archive.read(info), (root / pairs[info.filename]).read_bytes())
                metadata = (info.external_attr >> 16, info.create_system, info.compress_type)
                self.assertEqual(metadata, (0o100644, 3, zipfile.ZIP_STORED))
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))

    def test_checkout(self):
        self.check_archive(bundle_report.build(), bundle_report.ROOT)

    def test_reproducible_without_local_state(self):
        data = bundle_report.build(self.root)
        self.check_archive(data, self.root)
        (self.root / "LICENSE").chmod(0o700)
        (self.root / "examples/own-function/reports.sqlite").write_bytes(b"private")
        items = [REPORT, {"name": "other", "files": [EXTRA]}]
        (self.root / "registry.json").write_text(json.dumps({"items": items}))
        self.assertEqual(bundle_report.build(self.root), data)

    def test_registry_tampering(self):
        changes = {
            "no file list": lambda items, files: items[0].update(files=None),
            "missing file": lambda items, files: files.pop(),
            "extra file": lambda items, files: files.append(EXTRA),
            "repeated file": lambda items, files: files.append(files[0]),
            "repeat replaces file": lambda items, files: files.__setitem__(1, files[0]),
            "changed source": lambda items, files: files[0].update(path="private.txt"),
            "changed target": lambda items, files: files[0].update(target="~/LICENSE"),
            "repeated item": lambda items, files: items.append(items[0]),
            "missing item": lambda items, files: items.clear(),
        }
        for name, change in changes.items():
            items = json.loads(json.dumps([REPORT]))
            change(items, items[0]["files"])
            (self.root / "registry.json").write_text(json.dumps({"items": items}))
            with self.subTest(name), self.assertRaises(ValueError):
                bundle_report.build(self.root)
        (self.root / "registry.json").write_bytes(b'{"items": [],' + REGISTRY.lstrip()[1:])
        self.assertRaises(ValueError, bundle_report.build, self.root)

    def test_rejects_symlinks_and_missing_files(self):
        for source in ("LICENSE", "registry.json", "examples/own-function"):
            path, moved = self.root / source, self.temp / "moved"
            path.rename(moved)
            self.assertRaises(OSError, bundle_report.build, self.root)
            path.symlink_to(moved)
            self.assertRaises(OSError, bundle_report.build, self.root)
            path.unlink()
            moved.rename(path)

    def test_cli_never_overwrites(self):
        output, link, dangling = (self.temp / name for name in ("new.zip", "link", "dangling"))
        link.symlink_to(output)
        dangling.symlink_to(self.temp / "absent")
        with mock.patch.object(bundle_report, "build", side_effect=[b"first"] + [b"second"] * 3):
            with mock.patch("builtins.print") as printed:
                bundle_report.main([str(output)])
            printed.assert_called_once_with(hashlib.sha256(b"first").hexdigest())
            for path in (output, link, dangling):
                self.assertRaises(SystemExit, bundle_report.main, [str(path)])
        self.assertEqual(output.read_bytes(), b"first")
        self.assertFalse((self.temp / "absent").exists())


if __name__ == "__main__":
    unittest.main()
