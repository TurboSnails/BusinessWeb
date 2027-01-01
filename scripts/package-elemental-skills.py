"""Build a standalone ZIP. The checker looks up templates in sibling skills."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / '.agents' / 'skills'
OUTPUT = ROOT / 'public' / 'ai-skills' / 'elemental-agent-skills.zip'
TEMPLATES = {
    'design-principles': 'PRINCIPLES.md',
    'project-goals': 'GOALS.md',
    'empirical-research': 'research-note.md',
}


def package():
    entries = {}
    for skill, template in TEMPLATES.items():
        for filename in ('SKILL.md', 'LICENSE', 'scripts/elemental.py', f'templates/{template}'):
            key = f'{skill}/{filename}'
            entries[key] = (SOURCE / key).read_bytes()
    checkers = {entries[f'{skill}/scripts/elemental.py'] for skill in TEMPLATES}
    if len(checkers) != 1 or b'def cmd_check(' not in checkers.pop():
        raise ValueError('Expected three matching standalone checkers from upstream tools/elemental.py')
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(OUTPUT, 'w') as archive:
        for key, data in entries.items():
            info = ZipInfo(key, date_time=(2027, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    print(f'{OUTPUT.relative_to(ROOT)} ({len(entries)} files)')


if __name__ == '__main__':
    package()
