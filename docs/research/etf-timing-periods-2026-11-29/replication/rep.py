#!/usr/bin/env python3
"""L-063 独立复核（ETF 部分重算 + 指数部分核对引用）。

规则只按协调者给的文字实现；没有读 ../run.mjs，也没有读 scripts/research/etf-strategy-oos/strategies.mjs。
读法见 NOTES.md。

用法（确定性，一条命令）：
    python3 docs/research/etf-timing-periods-2026-11-29/replication/rep.py
输出（同目录）：
    results.json  本实现算出的 etfs 节（先写）
    compare.json  与主结果 ../results.json 的逐项比对、指数部分与 L-056 / L-004 的核对（后写）
依赖：Python 标准库 + numpy（只用于中位数）。
"""
import gzip
import hashlib
import json
import math
import os
import re
from datetime import date

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
P_BARS = os.path.join(HERE, '..', 'inputs-bars.json.gz')
P_MAIN = os.path.join(HERE, '..', 'results.json')
P_UNI = os.path.join(REPO, 'scripts/research/etf-strategy-oos/universe.json')
P_GROUPS = [('hs', os.path.join(REPO, 'train/src/data/etfHs300Timing.json')),
            ('cyb', os.path.join(REPO, 'train/src/data/etfMacdGood.json')),
            ('watch', os.path.join(REPO, 'train/src/data/etfWatchPool.json'))]
P_L056 = os.path.join(REPO, 'docs/research/etf-timing-confirm-2005-2026-11-28/results.json')
P_L004 = os.path.join(REPO, 'data-raw/etf-timing-research/long-history.json')

BENCH = ['510300', '510880', '159915']
NON_A = '纳指|标普|亚太|日经|德国|法国|黄金|中概|恒生|港股|香港|豆粕|原油|油气'
WINDOW = ['2021-11-29', '2026-11-27']
PERIODS = [('2019-01-01', '2021-11-29', '牛市'), ('2021-11-29', '2024-09-23', '慢熊'),
           ('2024-09-24', '2026-06-30', '大涨'), ('2026-07-01', '2026-11-27', '急跌'),
           ('2019-01-01', '2026-11-27', '2019 年起合计'), ('2021-11-29', '2026-11-27', '近五年合计')]
WARMUP = 120
FEE = 0.001


def sha256(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


def days(d0, d1):
    return (date.fromisoformat(d1) - date.fromisoformat(d0)).days


# ---------------------------------------------------------------- 规则
def timing(b300, b880):
    """按 510880 的交易日逐日取 510300 收盘 ÷ 510880 收盘；攒满 20 个后，
    当天比值 > 最近 20 个（含当天）的均值为牛。返回 {日期: 牛?}。"""
    c300 = {d: c for d, _, c in b300}
    ratios, out = [], {}
    for d, _, c in b880:
        if d not in c300:
            continue
        ratios.append(c300[d] / c)
        if len(ratios) >= 20:
            s = 0.0
            for v in ratios[-20:]:
                s += v
            out[d] = ratios[-1] > s / 20
    return out


def run_rule(bars, bull_by_date):
    n = len(bars)
    close = [b[2] for b in bars]
    e12 = e26 = close[0]
    dea = 0.0
    dif_l, dea_l = [], []
    for c in close:
        e12 += (2 / 13) * (c - e12)
        e26 += (2 / 27) * (c - e26)
        dif = e12 - e26
        dea += 0.2 * (dif - dea)
        dif_l.append(dif)
        dea_l.append(dea)
    cash, shares, holding = 1.0, 0.0, False
    pend = None
    last_bull = True
    eq, pos, trades = [], [], []
    for i in range(n):
        d, o, c = bars[i]
        b = bull_by_date.get(d)
        if b is not None:
            last_bull = b
        bought_today = False
        if pend == 'buy':
            shares, cash, holding, bought_today = cash * (1 - FEE) / o, 0.0, True, True
            trades.append((d, 'B'))
        elif pend == 'sell':
            cash, shares, holding = shares * o * (1 - FEE), 0.0, False
            trades.append((d, 'S'))
        pend = None
        if i >= WARMUP:
            gold = dif_l[i - 1] <= dea_l[i - 1] and dif_l[i] > dea_l[i]
            dead = dif_l[i - 1] >= dea_l[i - 1] and dif_l[i] < dea_l[i]
            if (not holding) and gold and last_bull:
                pend = 'buy'
            elif holding and dead:
                if bought_today:
                    pend = 'sell'
                else:
                    cash, shares, holding = shares * c * (1 - FEE), 0.0, False
                    trades.append((d, 'S'))
        eq.append(shares * c if holding else cash)
        pos.append(1 if holding else 0)
    return eq, pos, trades


def window_stats(dates, eq, lo, hi):
    idx = [i for i, d in enumerate(dates) if lo <= d <= hi]
    if not idx:
        return None
    i0, i1 = idx[0], idx[-1]
    years = days(dates[i0], dates[i1]) / 365.25
    total = eq[i1] / eq[i0] - 1
    peak, dd = eq[i0], 0.0
    for t in range(i0, i1 + 1):
        if eq[t] > peak:
            peak = eq[t]
        x = eq[t] / peak - 1
        if x < dd:
            dd = x
    return {'i0': i0, 'i1': i1, 'from': dates[i0], 'to': dates[i1], 'years': years, 'total': total * 100,
            'annual': (math.pow(1 + total, 1 / years) - 1) * 100 if years >= 1 else None, 'dd': dd * 100}


def med(xs):
    return float(np.median(xs)) if xs else None


def summary(rows, in_market=False):
    out = {'n': len(rows),
           'ruleAnnMed': med([r['rule'] for r in rows]), 'holdAnnMed': med([r['hold'] for r in rows]),
           'diffMed': med([r['rule'] - r['hold'] for r in rows]),
           'higher': sum(r['rule'] > r['hold'] for r in rows),
           'within1': sum(r['rule'] >= r['hold'] - 1 for r in rows),
           'ruleDdMed': med([r['ruleDd'] for r in rows]), 'holdDdMed': med([r['holdDd'] for r in rows]),
           'shallower': sum(r['ruleDd'] > r['holdDd'] for r in rows)}
    if in_market:
        out['inMarketMed'] = med([r['inMarket'] for r in rows])
    return out


def compute():
    bars = json.load(gzip.open(P_BARS))
    names = {i['code']: i['name'] for i in json.load(open(P_UNI))['items']}
    groups = {}
    for g, p in P_GROUPS:
        items = json.load(open(p))['items']
        groups[g] = [i['code'] for i in items]
        for i in items:                      # 冻结名单里没有的，名称取 Train 名单里的
            names.setdefault(i['code'], i['name'])
    bull = timing(bars['510300'], bars['510880'])
    etf = {}
    for code in sorted(bars):
        if code in BENCH or len(bars[code]) < WARMUP + 1:
            continue
        b = bars[code]
        dates = [x[0] for x in b]
        eq, pos, trades = run_rule(b, bull)
        hold = [x[2] / b[0][2] for x in b]
        name = names[code]
        group = next((g for g in ('hs', 'cyb', 'watch') if code in groups[g]), 'none')
        etf[code] = {'dates': dates, 'eq': eq, 'pos': pos, 'hold': hold, 'name': name, 'group': group,
                     'nonA': re.search(NON_A, name) is not None, 'warm': dates[WARMUP], 'trades': trades}

    # ---- 近五年
    rows = []
    for code, e in etf.items():
        start = max(e['warm'], WINDOW[0])
        r = window_stats(e['dates'], e['eq'], start, WINDOW[1])
        h = window_stats(e['dates'], e['hold'], start, WINDOW[1])
        if r is None or r['years'] < 1:
            continue
        p = e['pos'][r['i0']:]
        rows.append({'code': code, 'name': e['name'], 'group': e['group'], 'nonA': e['nonA'], 'from': r['from'],
                     'years': r['years'], 'rule': r['annual'], 'hold': h['annual'], 'ruleDd': r['dd'],
                     'holdDd': h['dd'], 'inMarket': sum(p) / len(p)})
    five = {'window': WINDOW,
            'fullFiveYearsDefinition': '预热结束日不晚于近五年窗口起点',
            'all': summary(rows, True),
            'aShare': summary([r for r in rows if not r['nonA']], True),
            'nonA': summary([r for r in rows if r['nonA']], True),
            # 文字里没给定义；本实现的读法：预热结束日 ≤ 窗口起点（整个五年窗口都在场内）
            'fullFiveYears': summary([r for r in rows if etf[r['code']]['warm'] <= WINDOW[0]], True),
            'byGroup': {g: summary([r for r in rows if r['group'] == g], True) for g in ('hs', 'cyb', 'watch', 'none')},
            'rows': rows}

    # ---- 分时段
    periods = []
    for lo, hi, label in PERIODS:
        unit = 'total' if days(lo, hi) / 365.25 < 1 else 'annual'
        prow = []
        for code, e in etf.items():
            if e['nonA'] or e['warm'] > lo:
                continue
            r = window_stats(e['dates'], e['eq'], lo, hi)
            h = window_stats(e['dates'], e['hold'], lo, hi)
            if r is None:
                continue
            key = 'total' if unit == 'total' else 'annual'
            prow.append({'code': code, 'name': e['name'], 'rule': r[key], 'hold': h[key], 'ruleDd': r['dd'], 'holdDd': h['dd']})
        periods.append(dict({'from': lo, 'to': hi, 'label': label, 'unit': unit}, **summary(prow), rows=prow))
    out = {'count': len(etf), 'nonARegex': NON_A, 'fiveYear': five, 'periods': periods}
    diag = {'warm': {c: e['warm'] for c, e in etf.items()}, 'bars': {c: len(e['dates']) for c, e in etf.items()},
            'trades': {c: len(e['trades']) for c, e in etf.items()},
            'bullDays': [sum(bull.values()), len(bull)]}
    return out, diag


# ---------------------------------------------------------------- 比对
def cmp_summary(tag, mine, main, diffs, bad):
    for k in sorted(set(mine) | set(main)):
        if k == 'rows':
            continue
        a, b = mine.get(k), main.get(k)
        if isinstance(a, float) and isinstance(b, (int, float)) and not isinstance(b, bool):
            diffs.append((abs(a - b), f'{tag}.{k}'))
            if abs(a - b) > 1e-9:
                bad.append({'item': f'{tag}.{k}', 'mine': a, 'main': b})
        elif a != b:
            bad.append({'item': f'{tag}.{k}', 'mine': a, 'main': b})


def cmp_rows(tag, mine, main, fields, diffs, bad):
    m1, m2 = {r['code']: r for r in mine}, {r['code']: r for r in main}
    for c in sorted(set(m1) ^ set(m2)):
        bad.append({'item': f'{tag}[{c}]', 'mine': c in m1, 'main': c in m2, 'note': '只有一边有这只'})
    if [r['code'] for r in mine] != [r['code'] for r in main] and set(m1) == set(m2):
        bad.append({'item': f'{tag} 行顺序', 'note': '两边顺序不同（内容另比）'})
    for c in sorted(set(m1) & set(m2)):
        for k in fields:
            a, b = m1[c].get(k), m2[c].get(k)
            if isinstance(a, float) and isinstance(b, (int, float)) and not isinstance(b, bool):
                diffs.append((abs(a - b), f'{tag}[{c}].{k}'))
                if abs(a - b) > 1e-9:
                    bad.append({'item': f'{tag}[{c}].{k}', 'mine': a, 'main': b})
            elif a != b:
                bad.append({'item': f'{tag}[{c}].{k}', 'mine': a, 'main': b})


def compare(mine):
    main_all = json.load(open(P_MAIN))
    main = main_all['etfs']
    diffs, bad = [], []
    for k in ('count', 'nonARegex'):
        if mine[k] != main[k]:
            bad.append({'item': f'etfs.{k}', 'mine': mine[k], 'main': main[k]})
    f1, f2 = mine['fiveYear'], main['fiveYear']
    for k in ('window', 'fullFiveYearsDefinition'):
        if f1[k] != f2[k]:
            bad.append({'item': f'etfs.fiveYear.{k}', 'mine': f1[k], 'main': f2[k]})
    for k in ('all', 'aShare', 'nonA', 'fullFiveYears'):
        cmp_summary(f'etfs.fiveYear.{k}', f1[k], f2[k], diffs, bad)
    for g in sorted(set(f1['byGroup']) | set(f2['byGroup'])):
        cmp_summary(f'etfs.fiveYear.byGroup.{g}', f1['byGroup'].get(g, {}), f2['byGroup'].get(g, {}), diffs, bad)
    cmp_rows('etfs.fiveYear.rows', f1['rows'], f2['rows'],
             ('name', 'group', 'nonA', 'from', 'years', 'rule', 'hold', 'ruleDd', 'holdDd', 'inMarket'), diffs, bad)
    if len(mine['periods']) != len(main['periods']):
        bad.append({'item': 'etfs.periods 段数', 'mine': len(mine['periods']), 'main': len(main['periods'])})
    for i, (p1, p2) in enumerate(zip(mine['periods'], main['periods'])):
        cmp_summary(f'etfs.periods[{i}]', p1, p2, diffs, bad)
        cmp_rows(f'etfs.periods[{i}].rows', p1['rows'], p2['rows'], ('name', 'rule', 'hold', 'ruleDd', 'holdDd'), diffs, bad)
    worst = max(diffs) if diffs else (0.0, None)
    etf_cmp = {'numbersCompared': len(diffs), 'maxAbsDiff': worst[0],
               'maxAbsDiffAt': worst[1], 'mismatches': bad}

    # ---- 指数部分：只核对它引用的数与原出处是否逐数一致，并重算汇总
    idx = main_all['indices']
    l056 = json.load(open(P_L056))['main']['perIndex']
    l004 = {r['code']: r for r in json.load(open(P_L004))['results']}
    wname = {'2011-2018': '2011—2018（规则未见过）', '2019-2026': '2019 起（规则设计期）', '2011-2026': '全期 2011-01 起'}
    ibad, idiffs = [], []
    for p in idx['periods']:
        for r in p['rows']:
            if p['source'] == 'L-056':
                src = l056[r['code']]['W']
                ref = {'rule': src['rule']['annual'], 'hold': src['hold']['annual'], 'ruleDd': src['rule']['dd'], 'holdDd': src['hold']['dd']}
            else:
                key = wname.get(p['id']) or next(k for k in l004[r['code']]['windows'] if k.startswith(p['id'][:4]))
                src = l004[r['code']]['windows'][key]
                ref = {'rule': src['hs']['annual'], 'hold': src['hold']['annual'], 'ruleDd': src['hs']['dd'], 'holdDd': src['hold']['dd']}
            for k, v in ref.items():
                idiffs.append(abs(r[k] - v))
                if r[k] != v:
                    ibad.append({'item': f"indices.{p['id']}[{r['code']}].{k}", 'main': r[k], 'source': v})
        s = summary(p['rows'])
        for k, v in s.items():
            if isinstance(v, float):
                idiffs.append(abs(v - p[k]))
                if abs(v - p[k]) > 1e-9:
                    ibad.append({'item': f"indices.{p['id']}.{k}", 'main': p[k], 'recomputed': v})
            elif v != p[k]:
                ibad.append({'item': f"indices.{p['id']}.{k}", 'main': p[k], 'recomputed': v})
        if len(p['rows']) != 15 or len({r['code'] for r in p['rows']}) != 15:
            ibad.append({'item': f"indices.{p['id']} 行数", 'main': len(p['rows'])})
    idx_cmp = {'periods': [{'id': p['id'], 'source': p['source'], 'from': p['from'], 'to': p['to']} for p in idx['periods']],
               'numbersCompared': len(idiffs), 'maxAbsDiff': max(idiffs), 'mismatches': ibad,
               'l004WindowUsed': wname}
    inputs = {k: {'path': v['path'], 'recorded': v['sha256'], 'actual': sha256(os.path.join(REPO, v['path']))}
              for k, v in main_all['inputs'].items()}
    for k, v in inputs.items():
        v['ok'] = v['recorded'] == v['actual']
    return {'etfs': etf_cmp, 'indices': idx_cmp, 'inputs': inputs}


def main():
    mine, diag = compute()
    with open(os.path.join(HERE, 'results.json'), 'w') as f:
        json.dump(mine, f, ensure_ascii=False, indent=1)
        f.write('\n')
    cmp = compare(mine)
    cmp['diagnostics'] = diag
    with open(os.path.join(HERE, 'compare.json'), 'w') as f:
        json.dump(cmp, f, ensure_ascii=False, indent=1)
        f.write('\n')
    e, i = cmp['etfs'], cmp['indices']
    print('ETF: compared', e['numbersCompared'], 'max abs diff', e['maxAbsDiff'], 'at', e['maxAbsDiffAt'], 'mismatches', len(e['mismatches']))
    for m in e['mismatches'][:40]:
        print('  ', json.dumps(m, ensure_ascii=False))
    print('indices: compared', i['numbersCompared'], 'max abs diff', i['maxAbsDiff'], 'mismatches', len(i['mismatches']))
    for m in i['mismatches'][:40]:
        print('  ', json.dumps(m, ensure_ascii=False))
    print('inputs sha ok:', {k: v['ok'] for k, v in cmp['inputs'].items()})


if __name__ == '__main__':
    main()
