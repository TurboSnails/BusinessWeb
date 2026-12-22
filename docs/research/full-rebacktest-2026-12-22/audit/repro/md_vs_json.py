"""每个目录 RESULTS/README 里带两位小数的百分数，能否在同目录 JSON/CSV 的数里找到（容 ±0.0051，或差值）。只给线索。"""
import re, glob, json, os, bisect, csv
def nums(o, out):
    if isinstance(o, dict):
        for v in o.values(): nums(v, out)
    elif isinstance(o, list):
        for v in o: nums(v, out)
    elif isinstance(o, (int, float)) and not isinstance(o, bool): out.append(float(o))
    elif isinstance(o, str):
        for x in re.findall(r'-?\d+\.\d+', o.replace('−', '-')): out.append(float(x))
res = []
for d in sorted(glob.glob('*/')):
    if d.startswith('full-re'): continue
    js = [f for f in glob.glob(d + '**/*.json', recursive=True) if 'input' not in f and os.path.getsize(f) < 3e6]
    md = [f for f in (d + 'RESULTS.md', d + 'README.md') if os.path.exists(f)]
    if not js or not md: continue
    a = []
    for f in js:
        try: nums(json.load(open(f)), a)
        except Exception: pass
    s = sorted({abs(x) for x in a} | {abs(x) * 100 for x in a if abs(x) < 50})
    miss, tot = [], 0
    for f in md:
        for i, l in enumerate(open(f), 1):
            for m in re.finditer(r'(?<![\d.])(\d+\.\d{2})(?!\d)\s*%?', l):
                v = float(m.group(1)); tot += 1
                k = bisect.bisect_left(s, v - 0.0051)
                if not (k < len(s) and s[k] <= v + 0.0051): miss.append(f"{os.path.basename(f)}:{i}:{m.group(1)}")
    res.append((len(miss) / max(tot, 1), len(miss), tot, d, miss[:12]))
for r in sorted(res, reverse=True): print(f"{r[0]:.2f} {r[1]}/{r[2]} {r[3]} {r[4] if r[1] else ''}")
