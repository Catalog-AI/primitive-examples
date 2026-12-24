"""Run with python -m unittest test_streamlit_stock from python/."""

import shutil
import unittest
from contextlib import chdir
from pathlib import Path
from tempfile import TemporaryDirectory

from streamlit.testing.v1 import AppTest

from first_worker import local


class StreamlitStockTest(unittest.TestCase):
    def test_another_shops_queue_is_not_offered_for_approval(self):
        script = Path(__file__).resolve().with_name("streamlit_stock.py")
        with TemporaryDirectory() as folder, chdir(folder):
            local.init(Path("first-worker.sqlite"))
            wrong = AppTest.from_file(str(script)).run()
            self.assertFalse(wrong.exception)
            self.assertFalse(wrong.button)
            self.assertIn("same folder", wrong.error[0].value)

            here = shutil.copy(script, Path.cwd())
            right = AppTest.from_file(str(here)).run()
            self.assertFalse(right.exception)
            self.assertEqual(right.button[0].label, "Queue forecast")
