import subprocess
import sys
import unittest
from workspace.bridge.agents import command, identify, resumes, snapshot


class Detection(unittest.TestCase):
    def test_nested_and_unrelated(self):
        rows = [(1, 0, 'powershell.exe'), (2, 1, 'node.exe'),
                (3, 2, 'codex.exe'), (4, 8, 'claude.exe'),
                (8, 0, 'powershell.exe'), (7, 0, 'agy.exe')]
        self.assertEqual(identify({1, 8}, rows), {1: 'Codex', 8: 'Claude'})

    def test_unknown_and_cycle(self):
        self.assertEqual(identify({12}, [(1, 2, 'codex.exe'), (2, 1, 'cmd.exe')]), {})

    @unittest.skipUnless(__import__('sys').platform == 'win32', 'Windows only')
    def test_own_process_present(self):
        import os
        self.assertIn(os.getpid(), {pid for pid, _, _ in snapshot()})

    def test_resumed_conversation(self):
        for name, line, want in [
            ("Claude", "claude --resume", True), ("Claude", "claude.exe -c", True), ("Claude", "claude --resume=1a2b", True),
            ("Claude", "claude", False), ("Claude", 'claude "explain -c and --resume"', False), ("Claude", "claude --chrome", False),
            ("Codex", "codex resume --last", True), ("Codex", "codex -c model=x", False), ("Codex", 'codex "please resume work"', False),
            ("Antigravity", "agy --conversation 7", True),
        ]:
            self.assertEqual(resumes(name, line), want, line)
        child = subprocess.Popen([sys.executable, "-c", "input()", "한글 --resume"], stdin=subprocess.PIPE)
        try:
            self.assertTrue(command(child.pid).endswith('-c input() "한글 --resume"'), command(child.pid))
        finally:
            child.communicate(b"\n")
        self.assertEqual(command(0), "")
