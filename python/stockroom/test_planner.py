"""Run from python/ with python3 -m unittest stockroom.test_planner."""

import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from streamlit import config
from streamlit.testing.v1 import AppTest

APP = Path(__file__).resolve().with_name("planner.py")


class PlannerTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(sys, "argv", [str(APP)]))
        for key, value in {
            "server.address": "127.0.0.1",
            "browser.gatherUsageStats": False,
            "server.enableAgentApi": False,
        }.items():
            self.addCleanup(config.set_option, key, config.get_option(key))
            config.set_option(key, value)

    def test_sample_handoff_follows_later_week(self):
        app = AppTest.from_file(APP).run()
        self.assertFalse(app.exception)
        self.assertEqual([m.value for m in app.metric], ["199 units", "484 units"])
        self.assertIn("+285 units", app.markdown[0].value)
        self.assertIn("stockroom/weeks.csv --horizon 10 --batch", app.code[0].value)
        app.number_input[0].set_value(300)
        app.slider[0].set_value((2, 6)).run()
        self.assertEqual([m.value for m in app.metric], ["102 units", "294 units"])
        self.assertIn("same", app.markdown[0].value)
        self.assertIn("--horizon 6 --batch", app.code[0].value)
        app.slider[0].set_value((6, 6)).run()
        self.assertFalse(app.exception or app.metric or app.code)

    def test_local_csv_and_invalid_rerun(self):
        folder = self.enterContext(TemporaryDirectory())
        csv = Path(folder).resolve() / "private name.csv"
        csv.write_text("week,units\n2026-02-02,20\n2026-02-09,20\n2026-02-16,20\n2026-02-23,20\n")
        app = AppTest.from_file(APP).run()
        self.assertEqual(app.number_input[0].value, 180)
        sys.argv.extend(["--csv", str(csv)])
        app.run()
        self.assertIsNone(app.number_input[0].value)
        self.assertFalse(app.exception or app.metric or app.code)
        app.number_input[0].set_value(0).run()
        self.assertIn("+120 units", app.markdown[0].value)
        self.assertEqual([m.value for m in app.metric], ["80 units", "200 units"])
        self.assertIn('"$weekly_csv" --horizon 10', app.code[0].value)
        self.assertNotIn(csv.name, app.code[0].value)
        app.number_input[0].set_value(100).run()
        app.slider[0].set_value((2, 6)).run()
        self.assertEqual(app.number_input[0].value, 100)
        self.assertIn("+20 units", app.markdown[0].value)

        # Replace the contents without changing the filename or file length.
        csv.write_text(csv.read_text().replace(",20", ",30"))
        app.run()
        self.assertIsNone(app.number_input[0].value)
        self.assertFalse(app.exception or app.metric or app.code)
        app.number_input[0].set_value(0).run()
        self.assertEqual([m.value for m in app.metric], ["60 units", "180 units"])
        restored = csv.read_bytes()
        csv.write_text("week,units\ninvalid\n")
        app.run()
        self.assertTrue(app.error)
        self.assertFalse(app.exception or app.metric or app.code)
        self.assertNotIn(csv.name, app.error[0].value)
        csv.write_bytes(restored)
        app.run()
        self.assertIsNone(app.number_input[0].value)
        self.assertFalse(app.exception or app.metric or app.code)

    def test_unsafe_launch_settings_stop_before_file_access(self):
        sys.argv.extend(["--csv", "/unused.csv"])
        for key, value in [
            ("server.address", "0.0.0.0"),
            ("browser.gatherUsageStats", True),
            ("server.enableAgentApi", True),
        ]:
            with self.subTest(key=key), patch("stockroom.__main__.read_file") as read:
                original = config.get_option(key)
                config.set_option(key, value)
                app = AppTest.from_file(APP).run()
                config.set_option(key, original)
                read.assert_not_called()
                self.assertTrue(app.error)
                self.assertFalse(app.exception or app.metric or app.code)
