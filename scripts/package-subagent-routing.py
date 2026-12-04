"""Build the downloadable subagent-routing skill from its tracked source."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / '.agents' / 'skills' / 'subagent-routing'
OUTPUT = ROOT / 'public' / 'ai-skills' / 'subagent-routing.zip'

if __name__ == '__main__':
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(OUTPUT, 'w') as archive:
        for path in sorted(p for p in SOURCE.rglob('*') if p.is_file()):
            info = ZipInfo(f'subagent-routing/{path.relative_to(SOURCE).as_posix()}', date_time=(2026, 12, 4, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes())
    print(OUTPUT.relative_to(ROOT))
