#!/usr/bin/env python3
"""Offline tests for install-dev-swarm.sh's write-location check.

Every case runs the installer with a temporary HOME (and CODEX_HOME where needed);
the real ~/.agents, ~/.claude and ~/.codex are never touched.
Run: python3 -I .agents/skills/test_install_dev_swarm.py
"""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


INSTALLER = Path(__file__).resolve().with_name("install-dev-swarm.sh")
SOURCE = INSTALLER.with_name("dev-swarm")
BASH = shutil.which("bash") or "/bin/bash"


def tree(root):
    """Every path under root (not following symlinks), to prove nothing was written."""
    found = set()
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            found.add(os.path.relpath(os.path.join(dirpath, name), root))
    return found


class InstallerLocationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        # resolve() so macOS /var -> /private/var matches the installer's real paths.
        self.root = Path(temp.name).resolve()
        self.home = self.root / "home"
        self.home.mkdir()
        self.outside = self.root / "outside"
        self.outside.mkdir()

    def run_installer(self, *args, codex_home=None):
        env = {"HOME": str(self.home), "PATH": os.environ.get("PATH", "/usr/bin:/bin")}
        if codex_home is not None:
            env["CODEX_HOME"] = str(codex_home)
        return subprocess.run([BASH, str(INSTALLER), *args], env=env, capture_output=True, text=True)

    def assert_installed(self, link_parents):
        shared = self.home / ".agents/skills/dev-swarm"
        self.assertTrue((shared / "SKILL.md").is_file())
        self.assertFalse(shared.is_symlink())
        for parent in link_parents:
            link = parent / "dev-swarm"
            self.assertTrue(link.is_symlink(), link)
            self.assertEqual(link.resolve(), shared.resolve())
            self.assertTrue((link / "SKILL.md").is_file())

    def test_normal_install_succeeds_and_prints_real_paths(self):
        result = self.run_installer()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_installed([self.home / ".claude/skills", self.home / ".codex/skills"])
        for line in (f"copy    {self.home}/.agents/skills/dev-swarm",
                     f"symlink {self.home}/.claude/skills/dev-swarm",
                     f"symlink {self.home}/.codex/skills/dev-swarm"):
            self.assertIn(line, result.stdout)
        # Installed copy matches the repo source byte for byte.
        diff = subprocess.run(["diff", "-qr", str(SOURCE), str(self.home / ".agents/skills/dev-swarm")],
                              capture_output=True, text=True)
        self.assertEqual(diff.returncode, 0, diff.stdout)

    def test_symlinked_parent_outside_home_is_refused_without_writes(self):
        (self.home / ".claude").symlink_to(self.outside, target_is_directory=True)
        before_home, before_outside = tree(self.home), tree(self.outside)
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(f"symlink {self.outside}/skills/dev-swarm", result.stdout)
        self.assertIn(f"Outside $HOME ({self.home}): {self.outside}/skills", result.stderr)
        self.assertIn("--allow-redirect", result.stderr)
        self.assertEqual(tree(self.home), before_home)
        self.assertEqual(tree(self.outside), before_outside)

    def test_symlinked_shared_parent_outside_home_is_refused_without_writes(self):
        (self.home / ".agents").symlink_to(self.outside, target_is_directory=True)
        before_home, before_outside = tree(self.home), tree(self.outside)
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(f"copy    {self.outside}/skills/dev-swarm", result.stdout)
        self.assertEqual(tree(self.home), before_home)
        self.assertEqual(tree(self.outside), before_outside)

    def test_allow_redirect_writes_to_resolved_location(self):
        (self.home / ".claude").symlink_to(self.outside, target_is_directory=True)
        result = self.run_installer("--allow-redirect")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"symlink {self.outside}/skills/dev-swarm", result.stdout)
        self.assertIn("--allow-redirect given", result.stdout)
        self.assert_installed([self.outside / "skills", self.home / ".codex/skills"])

    def test_explicit_codex_home_outside_home_is_allowed(self):
        codex_home = self.root / "codex-home"
        result = self.run_installer(codex_home=codex_home)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"symlink {codex_home}/skills/dev-swarm", result.stdout)
        self.assert_installed([self.home / ".claude/skills", codex_home / "skills"])
        self.assertFalse((self.home / ".codex").exists())

    def test_codex_skills_symlinked_outside_codex_home_is_refused(self):
        codex_home = self.root / "codex-home"
        codex_home.mkdir()
        (codex_home / "skills").symlink_to(self.outside, target_is_directory=True)
        before_home, before_outside = tree(self.home), tree(self.outside)
        result = self.run_installer(codex_home=codex_home)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(f"Outside $CODEX_HOME ({codex_home}): {self.outside}", result.stderr)
        self.assertEqual(tree(self.home), before_home)
        self.assertEqual(tree(self.outside), before_outside)

    def test_unknown_argument_is_refused_without_writes(self):
        result = self.run_installer("--force")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(tree(self.home), set())


if __name__ == "__main__":
    unittest.main(verbosity=2)
