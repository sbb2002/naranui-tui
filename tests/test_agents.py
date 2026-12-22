import unittest
from workspace.bridge.agents import identify, snapshot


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
