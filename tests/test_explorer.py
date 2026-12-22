import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import naranui
from src.explorer import inspect_map


class ExplorerTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.path = self.root / "a.py"
        self.spec = dict(name="test", nodes={"a": ["A", "a.py", "C.go", "note"]},
                         features=[dict(id="F", name="feature", question="?",
                                        paths=[dict(label="path", steps=["a"])])])
        self.path.write_text("raise Exception()\nclass C:\n    async def go(self): pass\n")

    def read(self):
        return inspect_map(self.root, self.spec)["nodes"]["a"]

    def test_moves_without_execution(self):
        before = self.read()
        self.path.write_text("\n" + self.path.read_text())
        after = self.read()
        self.assertEqual((before["start"], after["start"]), (3, 4))
        self.assertEqual(before["digest"], after["digest"])

    def test_bad_sources(self):
        for source in ("class C:\n def go(self): pass\n def go(self): pass", "def", "pass"):
            self.path.write_text(source)
            self.assertIn("error", self.read())
        self.path.unlink()
        self.assertIn("error", self.read())

    def test_literal(self):
        self.spec["nodes"]["a"][1:3] = ["web.js", "~go()"]
        path = self.root / "web.js"
        path.write_text("go();")
        self.assertEqual(self.read()["code"], "go();")
        path.write_text("go();\ngo();")
        self.assertIn("error", self.read())

    def test_escape(self):
        self.spec["nodes"]["a"][1] = "../other.py"
        with self.assertRaises(ValueError):
            self.read()

    def test_broken_route(self):
        self.spec["nodes"].clear()
        with self.assertRaises(ValueError):
            self.read()

    def run_cli(self, *args):
        path = self.root / "map.json"
        path.write_text(json.dumps(self.spec))
        with patch("sys.argv", ["naranui", str(self.root), "--map", str(path), *args]), \
             patch("sys.stdout", new_callable=io.StringIO) as out:
            status = naranui.main()
            return status, out.getvalue()

    def test_export_and_check(self):
        self.assertNotIn("code", json.loads(self.run_cli("--json")[1])["nodes"]["a"])
        self.assertEqual(self.run_cli("--check")[0], 0)
        self.path.unlink()
        self.assertEqual(self.run_cli("--check")[0], 1)

    def test_navigation(self):
        with patch("sys.stdin.isatty", return_value=True), \
             patch("builtins.input", side_effect=["1", "1", "c", "", "r", "q"]):
            self.assertIn("async def go", self.run_cli()[1])
