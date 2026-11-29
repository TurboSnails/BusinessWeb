#!/usr/bin/env python3
"""把 results.json 精简成前端卡片数据 src/features/strategy-lab/data/divergent-late-cycle.json。
用法：python3 docs/research/divergent-late-cycle-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = json.loads((HERE / 'results.json').read_text())
P, L, D = R['perf'], R['lag3'], R['daily']


def r4(x):
    return None if x is None else round(x, 6)


def row(k):
    p = P[k]
    return {
        'id': k,
        'label': R['labels'][k],
        'cagr': r4(p['full']['cagr']), 'maxDd': r4(p['full']['maxDd']), 'sharpe': r4(p['full']['sharpe']), 'avgE': r4(p['full']['avgE']),
        'h1Cagr': r4(p['h1']['cagr']), 'h2Cagr': r4(p['h2']['cagr']), 'h1MaxDd': r4(p['h1']['maxDd']), 'h2MaxDd': r4(p['h2']['maxDd']),
        'lag3Cagr': r4(L[k]['full']['cagr']),
        'dailyCagr': r4(D[k]['cagr']) if k in D else None, 'dailyMaxDd': r4(D[k]['maxDd']) if k in D else None,
    }


GATE_LABELS = {
    'G1': '年化 > 持有且回撤更浅（月度、日收盘）',
    'G2': '前后两段各自满足',
    'G3': '对 v2.2 全期与两段都多赚，且不被 M13 支配',
    'G4': '胜过同平均仓位的恒定持有',
    'G5': '晚一个月执行仍满足',
    'G6': '时点安慰剂 p ≤ 0.10（Holm）',
    'G7': '去掉贡献最大的一段仍满足',
    'G8': 'C1：不输只看趋势；C2：减仓有增量',
}
explore_ids = ['T'] + [k for k in P if k.startswith('E')]
base_of = {k: ('M13' if k in ('E1d', 'E4', 'E9b') else 'v22') for k in explore_ids}
out = {
    'ledger': 'L-072',
    'prereg': R['prereg'],
    'window': R['window'],
    'main': [row(k) for k in ['C1', 'C2', 'T', 'v22', 'M13', 'hold']],
    'gates': [{'id': g, 'label': GATE_LABELS[g], 'C1': R['gates']['C1']['gates'][g], 'C2': R['gates']['C2']['gates'][g]} for g in GATE_LABELS],
    'verdict': {k: R['gates'][k]['verdict'] for k in ['C1', 'C2']},
    'placebo': {k: {'p': r4(R['placebo'][k]['p']), 'holm': r4(R['placebo'][k].get('holm')), 'median': r4(R['placebo'][k]['median'])} for k in ['C1', 'C2', 'T']},
    'kbar': {k: {'K': r4(v['K']), 'cagr': r4(v['cagr']), 'maxDd': r4(v['maxDd'])} for k, v in R['kbar'].items()},
    'withoutBest': {k: {'from': R['concentration'][k]['top'][0]['from'], 'to': R['concentration'][k]['top'][0]['to'], 'cagr': r4(R['concentration'][k]['withoutBest']['cagr'])} for k in ['C1', 'C2']},
    'stateCounts': R['stateCounts'],
    'describe': [
        {'id': k, 'label': lab, 'months': R['describe'][k]['months'], 'meanAnnual': r4(R['describe'][k]['meanAnnual']), 'negShare': r4(R['describe'][k]['negShare'])}
        for k, lab in [
            ('trendUp_n<=1', '趋势向上、裂缝 ≤ 1（C1 的全清）'),
            ('trendUp_n>=2', '趋势向上、裂缝 ≥ 2'),
            ('trendDown_n>=3', '趋势向下、裂缝 ≥ 3（C2 的双确认破位）'),
            ('trendDown_n<=2', '趋势向下、裂缝 ≤ 2（安静的破位）'),
        ]
    ],
    'explore': [{
        **row(k),
        'base': base_of[k],
        'deltaVsBase': r4(P[k]['full']['cagr'] - P[base_of[k]]['full']['cagr']),
        'lag3Delta': r4(L[k]['full']['cagr'] - L[base_of[k]]['full']['cagr']),
        'placeboP': r4(R['placebo'][k]['p']),
    } for k in explore_ids],
    'drawdowns': [{'peak': e['peak'], 'trough': e['trough'], 'depth': r4(e['depth']), **{k: r4(v) for k, v in e['exposure'].items()}} for e in R['drawdowns']],
    'current': R['current'][-1],
}
dst = ROOT / 'src/features/strategy-lab/data/divergent-late-cycle.json'
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print('wrote', dst.relative_to(ROOT), len(out['explore']), 'explore rows')
