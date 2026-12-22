"""核对 L-142 手工录入的输入表与各研究 results.json：找不到对应数字的逐行列出。只读。"""
import csv, glob, json, re, sys
from pathlib import Path
R = Path(__file__).resolve().parents[3]
def nums(o, acc):
    if isinstance(o, dict): [nums(v, acc) for v in o.values()]
    elif isinstance(o, list): [nums(v, acc) for v in o]
    elif isinstance(o, (int, float)) and not isinstance(o, bool): acc.append(float(o))
    elif isinstance(o, str):
        for x in re.findall(r'[-−]?\d+\.\d+', o): acc.append(float(x.replace('−', '-')))
def f(x):
    try: return float(str(x).replace('%', '').replace('−', '-').strip())
    except Exception: return None
led = (R / 'LEDGER.md').read_text()
dirs = {}
for d in R.iterdir():
    if not d.is_dir() or d.name.startswith('full-reb'): continue
    t = ''.join(p.read_text(errors='ignore')[:3000] for p in list(d.glob('SPEC*.md')) + list(d.glob('RESULTS*.md')) + list(d.glob('PREREG*.md')))
    for m in set(re.findall(r'L-\d{3}', t)): dirs.setdefault(m, []).append(d)
import bisect
cache = {}
def pool(d):
    if d not in cache:
        a = []
        for p in list(d.glob('**/results*.json')) + list(d.glob('**/summary*.json')):
            try: nums(json.loads(p.read_text()), a)
            except Exception: pass
        for p in d.glob('*.md'):
            nums(p.read_text(errors='ignore'), a)
        cache[d] = sorted({round(abs(x), 6) for x in a} | {round(abs(x) * 100, 6) for x in a if abs(x) <= 5})
    return cache[d]
def has(d, v):
    a = pool(d); v = abs(v); i = bisect.bisect_left(a, v - .0051)
    return i < len(a) and a[i] <= v + .0051
for p in sorted((R / 'objective-rescore-2026-12-06/inputs').glob('out0*.csv')):
    for n, r in enumerate(csv.DictReader(open(p, encoding='utf-8')), 2):
        vals = {k: f(r.get(k)) for k in ('cagr', 'mdd', 'hold_cagr', 'hold_mdd')}
        if None in vals.values(): continue
        ds = [R / Path(r['file']).parts[0]] if r.get('file') and (R / Path(r['file']).parts[0]).is_dir() else dirs.get(r['study'], [])
        miss = [k for k, v in vals.items() if not any(has(d, v) for d in ds)]
        if miss or '-v' in sys.argv: print(p.name, n, r['study'], r['cand_key'], r.get('file', '')[:45], vals, '缺', miss, '目录', [d.name for d in ds][:4])
