"""按目录批量筛模式。只给线索，不当结论。"""
import re, glob, os, json
P = {
 'shift-1': r'shift\(\s*-\s*\d', 'bfill': r'bfill|backfill\(', 'center': r'center\s*=\s*True',
 'fullq': r'np\.(?:nan)?(?:quantile|percentile)\(|(?<!rolling\(\d\d\d\))(?<!expanding\(\))\.quantile\(|\.rank\(pct', 'fullstd': r'-\s*\w+\.mean\(\)\)\s*/\s*\w+\.std',
 'ann252': r'\*\*\s*\(\s*(?:252|250|244|242)', 'ann12': r'\*\*\s*\(\s*12', 'ann365': r'365\.25|365\b',
 'roll': r'np\.roll\(', 'rollrows': r'roll', 'boot': r'bootstrap|自助', 'holm': r'holm',
 'polyfit': r'polyfit|lstsq|\.fit\(', 'dec2026': r'2026-12-0\d', 'asof': r'merge_asof|searchsorted',
}
out = {}
for d in sorted(glob.glob('*/')):
    if d.startswith('full-re'): continue
    r = {}
    for f in glob.glob(d + '**/*.py', recursive=True) + glob.glob(d + '**/*.mjs', recursive=True):
        t = open(f, errors='ignore').read().splitlines()
        for k, p in P.items():
            h = [i + 1 for i, l in enumerate(t) if re.search(p, l, re.I) and not l.strip().startswith(('#', '//'))]
            if h: r.setdefault(k, []).append(f"{f[len(d):]}:{','.join(map(str, h[:6]))}")
    out[d[:-1]] = r
json.dump(out, open('/private/tmp/bwrb/audit/screen.json', 'w'), ensure_ascii=False, indent=1)
for k in ('shift-1', 'bfill', 'center', 'fullstd', 'dec2026'):
    print('==', k)
    for d, r in out.items():
        if k in r: print('  ', d, r[k])
