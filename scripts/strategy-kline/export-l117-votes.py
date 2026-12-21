"""只读导出 L-117 逐月四张票（V/T/L/G）、有利票比例 f 与月末指数收盘，供 export-l117.mjs 使用。

不 import 研究入口（它在顶层写 results.json）：读取 run.py 源码，在 `RULES = {` 之前截断后 exec。
截断点之前只有读取冻结输入与 votes() 定义；frac() 在此之前定义。不会写任何文件。
用法：research-py/.venv/bin/python -I scripts/strategy-kline/export-l117-votes.py  → stdout JSON
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / 'docs/research/three-market-sizing-2026-12-01/run.py'
src = RUN.read_text()
cut = src.index('\nRULES = {')
ns = {'__file__': str(RUN), '__name__': 'l117_readonly'}
exec(compile(src[:cut], str(RUN), 'exec'), ns)

import math
MAIN = ns['MAIN']
VOTES = ns['VOTES']
frac = ns['frac']
out = {'months': [str(t) for t in MAIN], 'markets': {}}
for m, px in (('A', ns['P300']), ('H', ns['hsi'])):
    f = frac(VOTES[m], 'prop')
    rows = {}
    for t in MAIN:
        s = t - 1  # 信号月；收益月 t 使用上月票
        tick = {k: VOTES[m][k][s] for k in ('V', 'T', 'L', 'G')}
        assert not any(isinstance(v, float) and math.isnan(v) for v in tick.values()), (m, s)
        rows[str(t)] = {'signal': str(s), 'unfavorable': {k: int(v) for k, v in tick.items()}, 'f': float(f[s])}
    out['markets'][m] = rows
    out.setdefault('close', {})[m] = {str(t): float(px[t]) for t in px.index if t >= MAIN[0] - 1 and t <= MAIN[-1]}
json.dump(out, sys.stdout, ensure_ascii=False)
