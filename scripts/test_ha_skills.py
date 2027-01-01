"""Exercise the command tree as installed, including a clean ZIP extraction."""
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / '.agents/skills'
ROWS = json.loads((ROOT / 'src/data/haSkills.json').read_text())


class HaSkillsTest(unittest.TestCase):
    def test_routes_and_aliases(self):
        self.assertEqual(len({row['command'] for row in ROWS}), 23)
        self.assertEqual(len({row['source'] for row in ROWS}), 23)
        self.assertEqual({name for row in ROWS for name in row.get('legacy', [])},
                         {'stock-research-expert', 'tencent-stock-research-team'})
        self.assertEqual({row['command'] for row in ROWS if row.get('local')},
                         {'ha-weekly', 'ha-business', 'ha-strategy'})
        for folder in ('.agents', '.claude', '.opencode', '.codebuddy'):
            base = ROOT / folder / 'skills'
            router = (base / 'ha/SKILL.md').read_text()
            for row in ROWS:
                command, source = row['command'], row['source']
                with self.subTest(command=command, folder=folder):
                    self.assertIn(command, router)
                    entry = (base / command / 'SKILL.md').resolve(strict=True)
                    self.assertEqual(entry, SKILLS / command / 'SKILL.md')
                    self.assertIn(f'name: {command}\n', entry.read_text())
                    target = entry.parent / re.search(r'\]\(([^)]+/SKILL.md)\)', entry.read_text())[1]
                    self.assertTrue(target.samefile(SKILLS / source / 'SKILL.md'))
                    self.assertIn(f'name: {source}\n', target.read_text())

    def test_manual_commands_stay_manual(self):
        flag = 'disable-model-invocation: true'
        for row in ROWS:
            entry = SKILLS / row['command']
            source = SKILLS / row['source'] / 'SKILL.md'
            manual = flag in source.read_text().split('---', 2)[1].splitlines()
            self.assertEqual(flag in (entry / 'SKILL.md').read_text().split('---', 2)[1].splitlines(), manual)
            policy = entry / 'agents/openai.yaml'
            self.assertEqual(policy.exists(), manual)
            if manual:
                self.assertIn('allow_implicit_invocation: false', policy.read_text())

    def test_portable_download(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            with ZipFile(ROOT / 'public/ai-skills/ha-skills.zip') as z:
                self.assertIsNone(z.testzip())
                z.extractall(base)
            self.assertEqual((base / 'ha/SKILL.md').read_bytes(), (SKILLS / 'ha/SKILL.md').read_bytes())
            self.assertIn('Matt Pocock', (base / 'matt-workflow/LICENSE').read_text())
            for row in ROWS:
                for name in (row['source'], row['command']):
                    f = base / name / 'SKILL.md'
                    if row.get('local'):
                        self.assertFalse(f.parent.exists())
                    else:
                        self.assertEqual(f.read_bytes(), (SKILLS / name / 'SKILL.md').read_bytes())
            for dep in ['grilling', 'tdd', 'setup-matt-pocock-skills']:
                self.assertEqual((base / dep / 'SKILL.md').read_bytes(),
                                 (ROOT / 'agent-skills/skills' / dep / 'SKILL.md').read_bytes())
            demo = base / 'demo'
            cli = [sys.executable, '-I', str(base / 'project-goals/scripts/elemental.py')]
            subprocess.run(cli + ['init', str(demo)], check=True, capture_output=True)
            subprocess.run(cli + ['research', 'new', '缓存实验', str(demo)], check=True, capture_output=True)
            self.assertTrue(list((demo / 'docs/research').glob('*缓存实验.md')))


if __name__ == '__main__':
    unittest.main()
