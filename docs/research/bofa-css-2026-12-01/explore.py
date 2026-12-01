#!/usr/bin/env python3
"""L-119 探索格（主读数算完后才加，只作参考，不据此采用）。

共 3 × 3 × 3 = 27 格：θ ∈ {0.35, 0.40, 0.45} × 跌幅过滤（无 / ACWI 距 252 日高点 ≥ 5% / ≥ 10%）
× 持有 {21, 63, 126} 日。每格报告各段信号数、持有期平均收益减同段无条件平均、置换 p（单侧，10,000 次），
以及逆向买入（平时 80%，信号后持有期内 100%）相对同平均恒定仓位的年化差与夏普差。
用法：research-py/.venv/bin/python -I docs/research/bofa-css-2026-12-01/explore.py
"""
import json
import runpy
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
g = runpy.run_path(str(HERE / 'run.py'))
AX, P, sh, acwi = g['AX'], g['P'], g['sh'], g['acwi']
episodes, axpos, fwd, SEGS = g['episodes'], g['axpos'], g['fwd'], g['SEGS']
run_weights, metrics = g['run_weights'], g['metrics']
rng = np.random.default_rng(7)
dd252 = (acwi / acwi.rolling(252, min_periods=126).max() - 1).values

STRAT_SEGS = dict(SEGS, **{'全期': ('1990-01-01', '2026-12-31')})
rows = []
for th in (0.35, 0.40, 0.45):
    _, _, eps = episodes(sh >= th)
    base = [axpos(s) for s, _ in eps]
    for filt in (0.0, 0.05, 0.10):
        starts = [i for i in base if filt == 0 or (not np.isnan(dd252[i]) and dd252[i] <= -filt)]
        for h in (21, 63, 126):
            cell = {'theta': th, 'dd_filter': filt, 'hold': h, 'segs': {}}
            for seg, (lo, hi) in SEGS.items():
                lo_i = axpos(lo)
                hi_i = min(axpos(hi), len(P) - 1)
                if AX[hi_i] > pd.Timestamp(hi):
                    hi_i -= 1
                ev = [i for i in starts if lo_i <= i <= hi_i]
                r = np.array([fwd(i, h) for i in ev])
                r = r[~np.isnan(r)]
                allr = np.array([fwd(i, h) for i in range(lo_i, hi_i + 1)])
                allr = allr[~np.isnan(allr)]
                if len(r) == 0:
                    cell['segs'][seg] = {'n': 0}
                    continue
                perm = allr[rng.integers(0, len(allr), (10_000, len(r)))].mean(axis=1)
                cell['segs'][seg] = {'n': int(len(r)), 'excess_mean': round((r.mean() - allr.mean()) * 100, 2),
                                     'excess_median': round((np.median(r) - np.median(allr)) * 100, 2),
                                     'perm_p': round(float((perm >= r.mean()).mean()), 4)}
            w = np.full(len(AX), 0.8)
            for i in starts:
                w[i + 1:min(i + 1 + h, len(AX))] = 1.0
            w = pd.Series(w, index=AX)
            rr = run_weights(w)
            for seg, (lo, hi) in STRAT_SEGS.items():
                m = (AX >= lo) & (AX <= hi)
                c = run_weights(pd.Series(float(w[m].mean()), index=AX))
                a, b = metrics(rr[m]), metrics(c[m])
                cell['segs'].setdefault(seg, {})
                cell['segs'][seg]['strat_minus_const'] = {'cagr': round(a['cagr'] - b['cagr'], 2),
                                                          'sharpe': round(a['sharpe'] - b['sharpe'], 3),
                                                          'mdd': round(a['mdd'] - b['mdd'], 2)}
            rows.append(cell)

(HERE / 'explore.json').write_text(json.dumps({'cells': len(rows), 'rows': rows}, ensure_ascii=False, indent=1) + '\n')
for c in rows:
    s = c['segs']
    print(c['theta'], c['dd_filter'], c['hold'], ' | '.join(
        f"{k}: n{v.get('n')} ex{v.get('excess_mean')} p{v.get('perm_p')} Δcagr{v['strat_minus_const']['cagr']}"
        for k, v in s.items() if k != '全期'), '| 全期 Δcagr', s['全期']['strat_minus_const']['cagr'],
          'Δsh', s['全期']['strat_minus_const']['sharpe'])
