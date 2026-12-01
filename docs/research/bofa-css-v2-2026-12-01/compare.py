#!/usr/bin/env python3
"""L-124 第二步：v1 / v2 对照（只描述）。口径见同目录 SPEC.md 第 4 节（冻结提交 19a080528）。

f1_match、event_table、fwd 照抄 L-119 run.py（docs/research/bofa-css-2026-12-01/run.py），只把输入换成 run_v2.mjs 导出的逐日读数。
用法：research-py/.venv/bin/python -I docs/research/bofa-css-v2-2026-12-01/compare.py
输入：signals_v2.csv、components_v2.json（run_v2.mjs）、../bofa-css-2026-12-01/bofa_table.csv、signals.csv、results.json
输出：results_v2.json
"""
import csv
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
L119 = HERE.parent / 'bofa-css-2026-12-01'
RNG = np.random.default_rng(20261201)
NPERM = 10_000

df = pd.read_csv(HERE / 'signals_v2.csv', parse_dates=['date']).set_index('date')
AX = df.index
P = df['acwi'].values


def axpos(d):
    return int(np.searchsorted(AX.values, np.datetime64(pd.Timestamp(d)), side='left'))


def episodes_from_on(on):
    on = on.astype(bool)
    eps, cur, prev = [], None, None
    for d, o in on.items():
        if o and cur is None:
            cur = d
        if not o and cur is not None:
            eps.append((cur, prev))
            cur = None
        prev = d
    if cur is not None:
        eps.append((cur, None))
    return eps


bofa = list(csv.DictReader((L119 / 'bofa_table.csv').open()))
BOFA_START = [axpos(b['start']) for b in bofa]


def f1_match(eps, lo='2000-01-03', hi='2025-12-31'):  # run.py 原样
    starts = [axpos(s) for s, _ in eps if pd.Timestamp(lo) <= s <= pd.Timestamp(hi)]
    used = set()
    hits = []
    for bi, bp in enumerate(BOFA_START):
        best = None
        for j, sp in enumerate(starts):
            if j in used or abs(sp - bp) > 10:
                continue
            if best is None or abs(sp - bp) < abs(starts[best] - bp):
                best = j
        if best is not None:
            used.add(best)
            hits.append((bi + 1, starts[best] - bp))
    f1 = 2 * len(hits) / (len(starts) + len(BOFA_START))
    return {'n_replica': len(starts), 'hits': len(hits), 'f1': round(f1, 4),
            'matched': [{'bofa': n, 'lag_days': l} for n, l in hits]}


HS = (21, 63)
SEGS = {'1990-1999': ('1990-01-01', '1999-12-31'), '2000-2012': ('2000-01-01', '2012-12-31'),
        '2013-2026': ('2013-01-01', '2026-12-31')}


def fwd(i, h):  # run.py 原样：t+1 收盘买入
    e = i + 1
    return P[e + h] / P[e] - 1 if e + h < len(P) else np.nan


def event_table(starts_pos):  # run.py 原样（持有期只取 21 / 63）
    out = {}
    for seg, (lo, hi) in SEGS.items():
        lo_i, hi_i = axpos(lo), min(axpos(hi), len(P) - 1)
        if hi_i >= len(AX) or AX[min(hi_i, len(AX) - 1)] > pd.Timestamp(hi):
            hi_i -= 1
        ev = [i for i in starts_pos if lo_i <= i <= hi_i]
        o = {'n_signals': len(ev)}
        for h in HS:
            r = np.array([fwd(i, h) for i in ev])
            r = r[~np.isnan(r)]
            allr = np.array([fwd(i, h) for i in range(lo_i, hi_i + 1)])
            allr = allr[~np.isnan(allr)]
            if len(r) == 0:
                o[h] = {'n': 0}
                continue
            perm = np.array([allr[RNG.integers(0, len(allr), len(r))].mean() for _ in range(NPERM)])
            o[h] = {'n': int(len(r)), 'mean': round(r.mean() * 100, 2), 'median': round(float(np.median(r)) * 100, 2),
                    'win': round(float((r > 0).mean()), 3), 'uncond_mean': round(allr.mean() * 100, 2),
                    'uncond_median': round(float(np.median(allr)) * 100, 2),
                    'uncond_win': round(float((allr > 0).mean()), 3),
                    'perm_p': round(float((perm >= r.mean()).mean()), 4)}
        out[seg] = o
    return out


def lag_stats(m):
    lags = [x['lag_days'] for x in m['matched']]
    if not lags:
        return None
    return {'mean': round(float(np.mean(lags)), 2), 'median': float(np.median(lags)),
            'early': sum(l < 0 for l in lags), 'same_day': sum(l == 0 for l in lags), 'late': sum(l > 0 for l in lags),
            'abs_mean': round(float(np.mean(np.abs(lags))), 2)}


res = {'spec': 'SPEC.md', 'freeze': '19a080528', 'axis': [str(AX[0].date()), str(AX[-1].date())], 'theta': 0.4}
eps = {v: episodes_from_on(df[f'on_{v}']) for v in ('v1', 'v2')}
for v in ('v1', 'v2'):
    m = f1_match(eps[v])
    starts = [s for s, _ in eps[v]]
    res[v] = {
        'episodes': [[str(s.date()), str(e.date()) if e is not None else None] for s, e in eps[v]],
        'n_since_1990': len(starts),
        'n_since_2000': sum(s >= pd.Timestamp('2000-01-01') for s in starts),
        'n_2000_2025': sum(pd.Timestamp('2000-01-01') <= s <= pd.Timestamp('2025-12-31') for s in starts),
        'match': m,
        'lag': lag_stats(m),
        'events': event_table([axpos(s) for s in starts]),
        'mean_share_2000_2026': round(float(df[f'share_{v}'][df.index >= '2000-01-01'].mean()), 4),
        'days_on_share_1990_2026': round(float(df[f'on_{v}'].mean()), 4),
    }

# v1 / v2 命中差别（按美银编号）
mv1 = {x['bofa']: x['lag_days'] for x in res['v1']['match']['matched']}
mv2 = {x['bofa']: x['lag_days'] for x in res['v2']['match']['matched']}
res['diff'] = {
    'only_v1': [{'n': n, 'start': bofa[n - 1]['start'], 'lag': mv1[n]} for n in sorted(set(mv1) - set(mv2))],
    'only_v2': [{'n': n, 'start': bofa[n - 1]['start'], 'lag': mv2[n]} for n in sorted(set(mv2) - set(mv1))],
    'both_lag_changed': [{'n': n, 'start': bofa[n - 1]['start'], 'v1': mv1[n], 'v2': mv2[n]}
                         for n in sorted(set(mv1) & set(mv2)) if mv1[n] != mv2[n]],
    'neither': [{'n': int(b['n']), 'start': b['start']} for b in bofa if int(b['n']) not in mv1 and int(b['n']) not in mv2],
}


def near(s, others, k=10):
    p = axpos(s)
    return any(abs(axpos(o) - p) <= k for o in others)


s1 = [s for s, _ in eps['v1']]
s2 = [s for s, _ in eps['v2']]
res['overlap'] = {
    'v1_starts_with_v2_within_10d': sum(near(s, s2) for s in s1), 'v1_total': len(s1),
    'v2_starts_with_v1_within_10d': sum(near(s, s1) for s in s2), 'v2_total': len(s2),
    'v2_only_starts': [str(s.date()) for s in s2 if not near(s, s1)],
    'v1_only_starts': [str(s.date()) for s in s1 if not near(s, s2)],
    'share_corr_2000_2026': round(float(df.loc[df.index >= '2000-01-01', ['share_v1', 'share_v2']].corr().iloc[0, 1]), 4),
}

# v1 重算与 L-119 公布结果的差异（数据多了几天，个别来源修订）
ref = pd.read_csv(L119 / 'signals.csv', parse_dates=['date']).set_index('date')
common = ref.index.intersection(df.index)
d = (ref.loc[common, 'share'] - df.loc[common, 'share_v1']).abs()
ref_eps = json.loads((L119 / 'results.json').read_text())['episodes']['replica']
res['v1_vs_L119'] = {
    'days': int(len(common)), 'share_max_abs_diff': round(float(d.max()), 4), 'share_days_diff_gt_1e-4': int((d > 1e-4).sum()),
    'on_days_diff': int((ref.loc[common, 'on'] != df.loc[common, 'on_v1']).sum()),
    'episodes_identical': [list(x) for x in ref_eps] == res['v1']['episodes'][:len(ref_eps)] and len(ref_eps) == len(res['v1']['episodes']),
    'L119_match_hits': 17, 'L119_f1': 0.586,
}

(HERE / 'results_v2.json').write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str) + '\n')
for v in ('v1', 'v2'):
    r = res[v]
    print(v, 'since1990', r['n_since_1990'], 'since2000', r['n_since_2000'], 'match', r['match']['n_replica'], r['match']['hits'], r['match']['f1'], 'lag', r['lag'])
    for seg, o in r['events'].items():
        print('  ', seg, o['n_signals'], {h: (o[h].get('mean'), o[h].get('uncond_mean'), o[h].get('perm_p')) for h in HS})
print('diff', json.dumps(res['diff'], ensure_ascii=False))
print('overlap', json.dumps(res['overlap'], ensure_ascii=False))
print('v1_vs_L119', res['v1_vs_L119'])
