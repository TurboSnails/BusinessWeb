"""只读导出 L-098 C2（3110 恒生高股息率 ETF）与对照 H2（2800 盈富基金）的含息月度收益、原价日收盘、分红，供 export-l098.mjs 使用。

研究入口 run.py 在顶层计算并写 results.json，所以不 import：读源码，在 `res = {"spec"` 之前截断后 exec。
截断点之前只有读冻结输入（校验 SHA-256）、月度收益函数与候选定义，不写任何文件。
用法：research-py/.venv/bin/python -I -B scripts/strategy-kline/export-l098-data.py  → stdout JSON
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / 'docs/research/hk-dividend-2026-11-30/run.py'
src = RUN.read_text()
cut = src.index('\nres = {"spec"')
ns = {'__file__': str(RUN), '__name__': 'l098_readonly'}
exec(compile(src[:cut], str(RUN), 'exec'), ns)

C2W = ns['C2W']
r3110 = ns['R_3110'].reindex(C2W)
r2800 = ns['R_2800'].reindex(C2W)
assert r3110.notna().all() and r2800.notna().all()
D = ns['D']
st3110, st2800 = ns['stats'](r3110), ns['stats'](r2800)


def close_rows(rows, a, b):
    return [[d, float(v)] for d, v in rows if a <= d <= b]


A, B = '2014-04-11', '2026-10-31'
raw3110 = close_rows(D['em_3110_fqt0'], A, B)
raw2800 = close_rows(D['em_2800_fqt0'], A, B)
d3110, d2800 = ns['d3110'], ns['d2800n']
cal = {}
for y in sorted(set(C2W.year)):
    w = C2W[C2W.year == y]
    cal[int(y)] = {'months': len(w), 'C': float(np.prod(1 + r3110.reindex(w).values) - 1), 'B': float(np.prod(1 + r2800.reindex(w).values) - 1)}
out = {
    'months': [str(m) for m in C2W],
    'r3110': [float(x) for x in r3110.values], 'r2800': [float(x) for x in r2800.values],
    'stats': {'C2': st3110, 'H2': st2800},
    'raw3110': raw3110, 'raw2800': raw2800,
    'div3110': [[str(d.date()), float(v)] for d, v in d3110.items()],
    'div2800': [[str(d.date()), float(v)] for d, v in d2800.items()],
    'yahooDiv3110': D['yahoo_3110_divs'], 'yahooDiv2800': D['yahoo_2800_divs'],
    'calendar': cal,
}
json.dump(out, sys.stdout, ensure_ascii=False)
