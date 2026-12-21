"""只读导出 L-096（calendar-cn-2026-11-30）原引擎的权重与日收益，供 export-sellmay.mjs / export-cny.mjs 使用。

不调用 run.py 的 main()（它会写 results.json）：把 run.py 源码按模块级 exec，`__name__` 不是 __main__，
模块级只读取冻结输入与定义函数/常量；不写任何文件。
用法：research-py/.venv/bin/python -I scripts/strategy-kline/py/calendar_cn_dump.py  → stdout JSON
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RUN = ROOT / 'docs/research/calendar-cn-2026-11-30/run.py'
ns = {'__file__': str(RUN), '__name__': 'calendar_cn_readonly'}
exec(compile(RUN.read_text(), str(RUN), 'exec'), ns)

np = ns['np']
N, CAL, ASSETS = ns['N'], ns['CAL'], ns['ASSETS']
run, W_single, W_switch, months_frac, window_days = ns['run'], ns['W_single'], ns['W_switch'], ns['months_frac'], ns['window_days']
periods, P_H = ns['periods'], ns['P_H']

frac = months_frac((5, 6, 7, 8, 9, 10))          # sellmay：W_single(0, frac)
r_sell = run(W_single(0, frac))
days = window_days(3, 3)                           # cny
r_cny = run(W_switch(days, 2))
assert len(days) == 132

out = {
    'cal': CAL,
    'assets': ASSETS,
    'closes': {a: [c for _, c in ns['closes'][a]] for a in ASSETS},
    'cash': [float(x) for x in ns['CASH']],
    'kappa': ns['KAPPA'],
    'sha': ns['SHA'],
    'frac': [float(x) for x in frac],
    'sell': {'r': [float(x) for x in r_sell], 'main': periods(r_sell)['main']},
    'cnyDays': sorted(int(i) for i in days),
    'cnyAB': {d: [int(b), int(a)] for d, (b, a) in ns['CNY_AB'].items()},
    'cny': {'r': [float(x) for x in r_cny], 'main': periods(r_cny)['main']},
    'holdMain': {a: P_H['main'] if a == 'H00300' else ns['periods'](ns['H'][a])['main'] for a in ('H00300', 'H00852')},
}
json.dump(out, sys.stdout, ensure_ascii=False)
