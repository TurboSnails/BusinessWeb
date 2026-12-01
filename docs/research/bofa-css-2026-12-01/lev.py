#!/usr/bin/env python3
"""L-120：L-119 触发后加到 1.3 倍（用户要求的事后变体，口径见 SPEC-L120.md）。

用法：research-py/.venv/bin/python -I -W ignore docs/research/bofa-css-2026-12-01/lev.py
输出：lev.json
"""
import json
import runpy
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
g = runpy.run_path(str(HERE / 'run.py'))
AX, acwi, cash, ra = g['AX'], g['acwi'], g['cash'], g['ra']
axpos, episodes, sh, SEGS = g['axpos'], g['episodes'], g['sh'], g['SEGS']
COST = 0.0005
P = acwi.values
dd252 = (acwi / acwi.rolling(252, min_periods=126).max() - 1).values
SEGS_ALL = dict(SEGS, **{'全期': ('1990-01-01', '2026-12-31')})


def run_lev(w, spread):
    """w_t = t 日收盘后的倍数；t→t+1 收益按 w_t。借款部分付 现金利率 + spread"""
    wl = w.shift(1).fillna(w.iloc[0])
    borrow = cash + spread / 252
    fin = np.where(wl > 1, (1 - wl) * borrow, (1 - wl) * cash)
    return wl * ra + fin - w.diff().abs().fillna(0) * COST


def metrics(r):
    eq = (1 + r).cumprod()
    yrs = len(r) / 252
    ex = r - cash.reindex(r.index)
    return {'cagr': round((eq.iloc[-1] ** (1 / yrs) - 1) * 100, 2),
            'mdd': round(float((eq / eq.cummax() - 1).min()) * 100, 2),
            'sharpe': round(float(ex.mean() / r.std() * np.sqrt(252)), 3)}


def weights(starts, h, lev=1.3):
    w = np.ones(len(AX))
    for i in starts:
        w[i + 1:min(i + 1 + h, len(AX))] = lev
    return pd.Series(w, index=AX)


def windows(starts, h):
    out = []
    for i in starts:
        e = min(i + 1 + h, len(P) - 1)
        if i + 1 < len(P):
            out.append({'start': str(AX[i].date()), 'acwi_ret': round((P[e] / P[i + 1] - 1) * 100, 2),
                        'full': i + 1 + h < len(P)})
    return out


bofa_starts = g['bofa_starts']
_, _, eps = episodes(sh >= 0.40)
rep = [axpos(s) for s, _ in eps]
rep_f = [i for i in rep if not np.isnan(dd252[i]) and dd252[i] <= -0.10]
SETS = {'bofa': bofa_starts, 'replica': rep, 'replica_dd10': rep_f}

res = {'spec': 'SPEC-L120.md', 'rows': []}
for name, starts in SETS.items():
    for h in (21, 63, 126):
        for spread in (0.005, 0.010, 0.020):
            w = weights(starts, h)
            r = run_lev(w, spread)
            hold = run_lev(pd.Series(1.0, index=AX), spread)
            row = {'signals': name, 'hold': h, 'spread': spread, 'segs': {}}
            for seg, (lo, hi) in SEGS_ALL.items():
                lo_eff = '2000-01-01' if name == 'bofa' and lo < '2000' else lo
                if name == 'bofa' and seg == '1990-1999':
                    continue
                m = (AX >= lo_eff) & (AX <= hi)
                avg = float(w[m].mean())
                const = run_lev(pd.Series(avg, index=AX), spread)
                row['segs'][seg] = {'strategy': metrics(r[m]), 'hold100': metrics(hold[m]),
                                    'same_avg_const': metrics(const[m]), 'avg_lev': round(avg, 3)}
            wins = windows(starts, h)
            done = [x for x in wins if x['full']]
            row['worst3'] = sorted(done, key=lambda x: x['acwi_ret'])[:3]
            row['n_windows'] = len(done)
            row['win_rate'] = round(sum(x['acwi_ret'] > 0 for x in done) / len(done), 3) if done else None
            res['rows'].append(row)

(HERE / 'lev.json').write_text(json.dumps(res, ensure_ascii=False, indent=1) + '\n')
f = lambda m: f"{m['cagr']}/{m['mdd']}/{m['sharpe']}"
for row in res['rows']:
    if row['spread'] != 0.010 and row['hold'] != 63:
        continue
    print(f"== {row['signals']} H{row['hold']} spread{row['spread']} n{row['n_windows']} win{row['win_rate']} worst {[(x['start'], x['acwi_ret']) for x in row['worst3']]}")
    for seg, o in row['segs'].items():
        print(f"   {seg}: 策略 {f(o['strategy'])} | 持有 {f(o['hold100'])} | 同平均{o['avg_lev']} {f(o['same_avg_const'])}")
