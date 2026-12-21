"""只读导出 L-093 C1 逐期名单、期内个券收益、漂移换手与日净值，供 export-l093.mjs 使用。

导入研究 run.py（有 __main__ 保护，不会写 results.json），直接调用它的 selections_for(rule_c1)、PTS_M、backtest。
逐期循环与 backtest 同一算法，同时断言重放出的日净值、年换手与 backtest 返回值逐点相等。
用法：research-py/.venv/bin/python -I -B scripts/strategy-kline/export-l093-data.py  → stdout JSON
"""
import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / 'docs/research/cbond-double-low-2026-11-30/run.py'
spec = importlib.util.spec_from_file_location('l093_run', RUN)
M = importlib.util.module_from_spec(spec)
sys.modules['l093_run'] = M
spec.loader.exec_module(M)

D, CAL, PTS = M.D, M.CAL, M.PTS_M
sels = M.selections_for(M.rule_c1)
nav_bt, turn_bt = M.backtest(sels)
st, stH = M.stats(nav_bt), M.stats(M.H_NAV)


def f(x):
    x = float(x)
    return None if math.isnan(x) else x


kappa, I_END, W = M.KAPPA, M.I_END, D.W
nav = np.full(len(CAL), np.nan)
nav_val, prev_w, turn = 1.0, None, 0.0
periods = []
for p, (t, e) in enumerate(PTS):
    nxt = PTS[p + 1][1] if p + 1 < len(PTS) else I_END
    sel = sels[p]
    k = len(sel)
    assert k > 0, ('空仓期', p)
    new_w = {int(b): 1.0 / k for b in sel}
    if prev_w is None:
        tr = sum(new_w.values())
    else:
        keys = set(new_w) | set(prev_w)
        tr = sum(abs(new_w.get(b, 0.0) - prev_w.get(b, 0.0)) for b in keys)
    turn += tr
    before = nav_val
    nav_val *= (1 - kappa * tr)
    cols = np.array(sel, dtype=int)
    g = W[e:nxt + 1, cols] / W[e, cols]
    val = g.mean(axis=1)
    nav[e:nxt + 1] = nav_val * val
    endg = g[-1]
    tot = endg.sum()
    alive = (D.last[cols] >= nxt) | D.alive_end[cols]
    prev_w = {int(b): float(endg[q] / tot) for q, b in enumerate(cols) if alive[q]}
    end_val = nav_val * val[-1]
    nav_val = end_val
    picks = []
    for q, b in enumerate(cols):
        code = D.codes[int(b)]
        picks.append({
            'code': code, 'name': D.lst[code]['SECURITY_NAME_ABBR'], 'rank': q + 1,
            'close': f(D.close[t, b]), 'prem': f(D.prem[t, b]), 'score': f(D.close[t, b] + D.prem[t, b]),
            'entryClose': f(D.close[e, b]), 'exitClose': f(D.close[nxt, b]),
            'ret': f(endg[q] - 1), 'endWeight': f(endg[q] / tot),
            'ended': bool(not alive[q]),
        })
    periods.append({
        'decided': str(CAL[t].date()), 'exec': str(CAL[e].date()), 'to': str(CAL[nxt].date()),
        'k': k, 'eligible': int(len(D.eligible(t))), 'turnover': tr,
        'retNet': end_val / before - 1, 'retPostCost': end_val / (before * (1 - kappa * tr)) - 1,
        'benchRet': float(D.h832.iloc[nxt] / D.h832.iloc[e] - 1),
        'picks': picks,
    })

i0 = PTS[0][1]
replay = np.array(nav[i0:M.D.pos[M.END] + 1])
import pandas as pd
replay = pd.Series(replay, index=CAL[i0:M.D.pos[M.END] + 1]).ffill()
replay = replay / replay.iloc[0]
assert len(replay) == len(nav_bt) and float(np.max(np.abs(replay.values - nav_bt.values))) < 1e-12, '重放净值与 backtest 不一致'
years = (M.END - CAL[i0]).days / 365.25
assert abs(turn / 2 / years - turn_bt) < 1e-12, '年换手与 backtest 不一致'

h = M.H_NAV
out = {
    'start': str(M.START.date()), 'end': str(M.END.date()), 'rebalances': len(PTS), 'kappa': kappa,
    'stats': {'C1': st, 'H': stH}, 'turnYear': turn_bt,
    'replayMaxAbs': float(np.max(np.abs(replay.values - nav_bt.values))),
    'periods': periods,
    'nav': {'dates': [str(d.date()) for d in nav_bt.index], 'strategy': [float(v) for v in nav_bt.values], 'bench': [float(v) for v in h.values]},
    'bars': {'dates': [str(d.date()) for d in D.h832.loc[M.START:M.END].index], 'close': [float(v) for v in D.h832.loc[M.START:M.END].values]},
}
assert out['nav']['dates'] == [str(d.date()) for d in h.index]
json.dump(out, sys.stdout, ensure_ascii=False)
