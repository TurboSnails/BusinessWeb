#!/usr/bin/env python3
"""L-121：长版复刻在 1974–1989 年的首次检验，V0 原样 / V1 压力退了再买 / V2 趋势没坏才买（口径见 SPEC-L121.md）。

用法：research-py/.venv/bin/python -I -W ignore docs/research/bofa-css-2026-12-01/opt.py
输出：opt.json
"""
import json
import runpy
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
g = runpy.run_path(str(HERE / 'run.py'))
yahoo, fred, rvol = g['yahoo'], g['fred'], g['rvol']
comp0, sh_l119 = g['comp'], g['sh']
RNG = np.random.default_rng(20261202)
COST = 0.0005

# ---------- 长版分项 ----------
spx_rows = json.loads((ROOT / 'data-raw/macro-posture-daily/spx-daily.json').read_text())['rows']
spx = pd.Series({pd.Timestamp(d): float(v) for d, v in spx_rows}).sort_index()
comp = {k: v for k, v in comp0.items() if k not in ('R1 VIX', 'R8 欧元美元波动', 'S2 VIX/VIX3M')}
comp["R1' 标普已实现波动"] = rvol(spx)
chf = rvol(fred('DEXSZUS'))
eur = rvol(fred('DEXUSEU'))
comp["R8' 瑞郎→欧元波动"] = pd.concat([chf[chf.index < '1999-01-04'], eur[eur.index >= '1999-01-04']])

world = yahoo('990100-USD-STRD')
acwi = g['acwi']


def build(axis_px):
    AX = axis_px.index

    def align(s):
        s = s.dropna()
        s = s[~s.index.duplicated(keep='last')]
        idx = np.searchsorted(s.index.values, AX.values, side='right') - 1  # 不晚于当天的最近读数
        ok = idx >= 0
        vals = np.full(len(AX), np.nan)
        vals[ok] = s.values[idx[ok]]
        src = np.full(len(AX), -1)
        src[ok] = np.searchsorted(AX.values, s.index.values[idx[ok]], side='left')
        age = np.arange(len(AX)) - src
        vals[(~ok) | (age > 5)] = np.nan
        return pd.Series(vals, index=AX)

    X = pd.DataFrame({k: align(s) for k, s in comp.items()})
    z = (X - X.expanding(min_periods=504).mean()) / X.expanding(min_periods=504).std()
    d10 = z - z.shift(10)
    avail = d10.notna()
    n = avail.sum(axis=1)
    sh = ((d10 > 0.5) & avail).sum(axis=1) / n.replace(0, np.nan)
    sh[n < 8] = np.nan
    return AX, sh, n


def episodes(trig):
    on = trig.fillna(False).astype(bool).rolling(10, min_periods=1).max().astype(bool).values
    eps, cur = [], None
    for i, o in enumerate(on):
        if o and cur is None:
            cur = i
        if not o and cur is not None:
            eps.append((cur, i - 1))
            cur = None
    if cur is not None:
        eps.append((cur, None))
    return eps


def ten_month_ok(px):
    """t 日：上一个完整月的月均价 ≥ 最近 10 个完整月月均价的平均"""
    m = px.groupby(px.index.to_period('M')).mean()
    ok = (m >= m.rolling(10, min_periods=10).mean())
    per = px.index.to_period('M') - 1
    return pd.Series(ok.reindex(per).values, index=px.index).fillna(False).astype(bool).values


def entries(eps, variant, trend_ok):
    out = []
    for s, e in eps:
        if variant == 'V0':
            out.append(s)
        elif variant == 'V1':
            if e is not None:
                out.append(e)  # e 为最后一个开启日；关闭在 e+1 日确认 → 下面统一在 i+1 收盘买，这里取 e+1 作为「知道」日
        elif variant == 'V2':
            if trend_ok[s]:
                out.append(s)
    if variant == 'V1':
        out = [i + 1 for i in out]
    return out


def evaluate(px, AX, ents, lo, hi, cash):
    P = px.values
    lo_i = int(np.searchsorted(AX.values, np.datetime64(pd.Timestamp(lo))))
    hi_i = int(np.searchsorted(AX.values, np.datetime64(pd.Timestamp(hi)), side='right')) - 1
    ev = [i for i in ents if lo_i <= i <= hi_i]
    o = {'n': len(ev)}
    for h in (21, 63):
        f = lambda i: P[i + 1 + h] / P[i + 1] - 1 if i + 1 + h < len(P) else np.nan
        r = np.array([f(i) for i in ev])
        r = r[~np.isnan(r)]
        allr = np.array([f(i) for i in range(lo_i, hi_i + 1)])
        allr = allr[~np.isnan(allr)]
        if len(r):
            perm = allr[RNG.integers(0, len(allr), (10_000, len(r)))].mean(axis=1)
            o[h] = {'mean': round(r.mean() * 100, 2), 'excess': round((r.mean() - allr.mean()) * 100, 2),
                    'win': round(float((r > 0).mean()), 3), 'p': round(float((perm >= r.mean()).mean()), 4)}
    # 策略
    w = np.full(len(AX), 0.8)
    for i in ents:
        w[i + 1:min(i + 1 + 63, len(AX))] = 1.0
    w = pd.Series(w, index=AX)
    ra = px.pct_change().fillna(0)

    def run(wt):
        wl = wt.shift(1).fillna(wt.iloc[0])
        return wl * ra + (1 - wl) * cash - wt.diff().abs().fillna(0) * COST

    m = (AX >= lo) & (AX <= hi)

    def met(r):
        r = r[m]
        eq = (1 + r).cumprod()
        ex = r - cash[m]
        return {'cagr': round((eq.iloc[-1] ** (252 / len(r)) - 1) * 100, 2),
                'mdd': round(float((eq / eq.cummax() - 1).min()) * 100, 2),
                'sharpe': round(float(ex.mean() / r.std() * np.sqrt(252)), 3)}

    avg = float(w[m].mean())
    o['strategy'] = met(run(w))
    o['const'] = met(run(pd.Series(avg, index=AX)))
    o['avg_w'] = round(avg, 3)
    return o


res = {'spec': 'SPEC-L121.md'}
for label, px, lo, hi in [('1974-1989', world, '1974-01-01', '1989-12-31'), ('1990-2026', acwi, '1990-01-01', '2026-12-31')]:
    AX, sh, n = build(px)
    cash = fred('DTB3').reindex(AX).ffill().shift(1).fillna(0) / 100 / 252
    eps = episodes(sh >= 0.40)
    tok = ten_month_ok(px)
    seg = {'first_share_date': str(sh.first_valid_index().date()),
           'n_components_range': [int(n[(AX >= lo) & (AX <= hi) & sh.notna()].min()),
                                  int(n[(AX >= lo) & (AX <= hi) & sh.notna()].max())],
           'episodes': [[str(AX[s].date()), str(AX[e].date()) if e is not None else None] for s, e in eps
                        if pd.Timestamp(lo) <= AX[s] <= pd.Timestamp(hi)]}
    for v in ('V0', 'V1', 'V2'):
        seg[v] = evaluate(px, AX, entries(eps, v, tok), lo, hi, cash)
    if label == '1990-2026':
        both = pd.concat([sh, sh_l119.reindex(AX)], axis=1).dropna()
        seg['corr_with_L119_share'] = round(float(both.corr().iloc[0, 1]), 3)
        l119 = [str(s.date()) for s, _ in g['eps_rep']]
        mine = [AX[s] for s, _ in eps]
        seg['l119_starts_matched_within5'] = sum(
            any(abs((m_ - pd.Timestamp(d)).days) <= 7 for m_ in mine) for d in l119)
        seg['l119_starts'] = len(l119)
    res[label] = seg

(HERE / 'opt.json').write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str) + '\n')
for label in ('1974-1989', '1990-2026'):
    s = res[label]
    print('==', label, 'first', s['first_share_date'], 'n comps', s['n_components_range'], 'episodes', len(s['episodes']),
          {k: s[k] for k in ('corr_with_L119_share', 'l119_starts_matched_within5', 'l119_starts') if k in s})
    for v in ('V0', 'V1', 'V2'):
        o = s[v]
        print(f"  {v}: n{o['n']} 21d {o.get(21)} 63d {o.get(63)}")
        print(f"      策略 {o['strategy']} 同平均({o['avg_w']}) {o['const']}")
print(res['1974-1989']['episodes'])
