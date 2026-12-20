#!/usr/bin/env python3
"""Offline behavior tests; never starts Orca or a paid model."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


HELPER = Path(__file__).with_name("swarm_state.py")


class SwarmStateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name) / "project with spaces"
        self.project.mkdir()
        self.run_path = self.project / ".dev-swarm/runs/payment"
        self.goal = "支付接口联调：保留旧字段\n原始用户要求不丢失。"

    def call(self, *args, ok=True):
        result = subprocess.run([sys.executable, str(HELPER), *map(str, args)], capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return json.loads(result.stdout) if ok else result.stderr

    def init(self):
        return self.call("init", "--project", self.project, "--id", "payment", "--goal", self.goal)

    def snapshot(self):
        return self.call("snapshot", "--project", self.project, "--id", "payment")

    def test_original_goal_and_existing_state_preserved(self):
        self.init()
        original = (self.run_path / "BRIEF.md").read_bytes()
        self.assertIn(self.goal.encode(), original)
        self.call("init", "--project", self.project, "--id", "payment", "--goal", "different", ok=False)
        self.assertEqual((self.run_path / "BRIEF.md").read_bytes(), original)

    def test_snapshot_revision_and_reuse(self):
        self.init()
        first = self.snapshot()
        copied = self.snapshot()
        self.assertEqual(first["context_id"], copied["context_id"])
        self.assertTrue(copied["reused"])
        self.assertEqual(first["version"], "v0001")
        with (self.run_path / "DECISIONS.md").open("a", encoding="utf-8") as file:
            file.write("用户确认保留旧字段。\n")
        second = self.snapshot()
        self.assertEqual(second["version"], "v0002")
        self.assertNotEqual(first["context_id"], second["context_id"])
        self.assertNotIn("用户确认", (Path(first["snapshot_path"]) / "DECISIONS.md").read_text())
        self.call("verify", "--snapshot-dir", first["snapshot_path"], "--context-id", first["context_id"])
        self.call("verify", "--snapshot-dir", second["snapshot_path"], "--context-id", first["context_id"], ok=False)

    def test_tamper_is_detected(self):
        self.init()
        first = self.snapshot()
        (Path(first["snapshot_path"]) / "BRIEF.md").write_text("changed")
        self.call("verify", "--snapshot-dir", first["snapshot_path"], ok=False)
        self.call("snapshot", "--project", self.project, "--id", "payment", ok=False)

    def test_path_traversal_and_symlinks_refused(self):
        self.call("init", "--project", self.project, "--id", "../escape", "--goal", self.goal, ok=False)
        outside = Path(self.temp.name) / "outside"
        outside.mkdir()
        (self.project / ".dev-swarm").symlink_to(outside, target_is_directory=True)
        self.call("init", "--project", self.project, "--id", "payment", "--goal", self.goal, ok=False)
        self.assertEqual(list(outside.iterdir()), [])

    def test_worker_report_not_part_of_context(self):
        self.init()
        first = self.snapshot()
        (self.run_path / "WORKERS.md").write_text("status changed")
        self.assertTrue(self.snapshot()["reused"])
        self.assertEqual(first["context_id"], self.snapshot()["context_id"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
