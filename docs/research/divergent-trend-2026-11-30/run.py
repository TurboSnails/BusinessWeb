#!/usr/bin/env python3
"""L-071 发散性再研究 · A 组（美股趋势 / 防下跌族）：主计算。

按 SPEC.md（预注册冻结提交 8d0f4349）执行。只读仓库内冻结输入（R1–R7）与 build_tiers.mjs 输出的 tiers.json。
主口径完全沿用 RETURN-OBJECTIVE 月度主口径：信号月 d 作用于 d+2 月；收益 = 标普月均价涨跌 + 股息率 / 12；
现金 = 3 个月国库券；借款 RF + 1.5%；成本单边 0.1% × 暴露变化（对所有规则一律计）。

用法：
  node docs/research/divergent-trend-2026-11-30/build_tiers.mjs
  python3 docs/research/divergent-trend-2026-11-30/run.py
输出：results.json、src/features/strategy-lab/data/divergent-trend.json
"""
import bisect
import csv
import hashlib
import json
import math
import statistics
from multiprocessing import Pool
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = {
    'R1': ROOT / 'docs/research/return-objective-2026-11-28/inputs.json',
    'R2': ROOT / 'docs/research/robustness-2026-11-25/inputs.json',
    'R3': ROOT / 'scripts/lib/macro-posture/model.mjs',
    'R4': ROOT / 'data-raw/sp500-backtest/shiller.csv',
    'R5': ROOT / 'docs/research/option-hedge-2026-11-26/inputs/processed/cboe_daily.csv',
    'R6': ROOT / 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json',
    'R7': ROOT / 'docs/research/trend-overlay-2026-11-25/inputs-industry.json',
}
EXPECTED_SHA = {
    'R1': '1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38',
    'R2': '701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41',
    'R3': '6b54993a3b99d14b89da9d0343eb7548cfbcaca80eb4b2d0ac70956c92d225b7',
    'R4': 'b2f1189b5185e898f81c98297d32b56db109d8b85a85723f244099d6daca5452',
    'R5': '30b4356a03073f690fc66230c6b6cdc0d2c6c03b43f4d4fe601fd3279cfe7dd6',
    'R6': 'a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215',
    'R7': '074a415e19d01ecdc4f0cbfb6dcbbff4d3bc87bcaab0e51b7eb201d231b60d64',
}
PREREG_COMMIT = '8d0f4349'

SPREAD, COST = 0.015, 0.001
SPREAD_HI, COST_HI = 0.03, 0.002
MAIN_START, MAIN_END = '1973-03', '2026-10'
HALVES = {'first': ('1973-03', '1999-12'), 'second': ('2000-01', '2026-10')}
EARLY = ('1935-01', '1972-12')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


for key, path in SRC.items():
    assert sha(path) == EXPECTED_SHA[key], f'{key} 哈希不符'

R1 = json.loads(SRC['R1'].read_text())
R2 = json.loads(SRC['R2'].read_text())
TIERS = json.loads((HERE / 'tiers.json').read_text())


def add_month(d, k):
    y, m = map(int, d.split('-'))
    m += k
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return f'{y:04d}-{m:02d}'


def month_range(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


# ------------------------------------------------------------------ 数据
RET = {d: (r, c) for d, r, c in R2['returns']}
for d, r, c in R1['monthly']['returns']:          # R1 与 R2 的月收益必须相同
    assert abs(RET[d][0] - r) < 1e-12 and abs(RET[d][1] - c) < 1e-12, d
PRICE = dict(R2['price'])
for d, p in R1['monthly']['price']:
    assert abs(PRICE[d] - p) < 1e-9, d
SHARE = [1.0, 0.85, 0.7, 0.5, 0.3]
SIG_MONTHS = TIERS['months']                       # 1973-01 … 2026-10
assert TIERS['checks'] == {'belowMismatch': 0, 'pageMismatch': 0}
page_final = [R1['tierOrder'].index(t) for _, t in R1['monthly']['timeline']]
# R1（页面 2026-11-28 版）与 R2（2026-11-25 实时读数重算）有 3 个月档位不同（数据版本更新），记录下来；
# M13 / v2.2 对照按 SPEC 用 R1；另报用 R2 重算的 M13′，C2 与它只差趋势标记一处。
R1_VS_R2 = [(d, R1['tierOrder'][int(c)], t) for (d, t), c in zip(R1['monthly']['timeline'], TIERS['base'])
            if R1['tierOrder'][int(c)] != t]
assert len(R1_VS_R2) == 3, R1_VS_R2


def tier_series(key):
    return dict(zip(SIG_MONTHS, (int(c) for c in TIERS[key])))


def P(d):
    return PRICE[d]


def sig(d):
    p = P(d)
    ma10 = sum(P(add_month(d, -k)) for k in range(10)) / 10
    hi12 = max(P(add_month(d, -k)) for k in range(12))
    return {
        'below': p < ma10, 'mom3': p > P(add_month(d, -3)), 'mom6': p > P(add_month(d, -6)),
        'mom12': p > P(add_month(d, -12)), 'dd12': p / hi12 - 1,
    }


SIG_ALL = month_range('1934-01', '2026-10')
SIG = {d: sig(d) for d in SIG_ALL}
for i, r in enumerate(R2['realtime']):
    assert SIG[r['d']]['below'] == r['below'], r['d']

# CAPE（E5a）：盈利滞后 6 个月，10 年平均实际盈利
shiller = list(csv.DictReader(SRC['R4'].open()))
real_p = {row['date']: float(row['P']) / float(row['CPI']) for row in shiller if row['P'] and row['CPI']}
real_e = {row['date']: float(row['E']) / float(row['CPI']) for row in shiller if row['E'] and row['CPI']}
CAPE = {}
for d in month_range('1881-01', '2026-10'):
    js = [add_month(d, -k) for k in range(6, 126)]
    if d in real_p and all(j in real_e for j in js):
        CAPE[d] = real_p[d] / (sum(real_e[j] for j in js) / 120)
cape_months = sorted(CAPE)
CAPE_HIGH = {}
hist = []
for d in cape_months:
    bisect.insort(hist, CAPE[d])
    CAPE_HIGH[d] = CAPE[d] >= statistics.median(hist)

BAA_CHANGE = {r['d']: (r['components'].get('baaChange') or {}).get('value') for r in R2['realtime']}
REGIME = tier_series('regime')

# 国债（E8）：GS5 近似 5 年期国债月收益
gs5 = dict(R2['gs5'])
BOND_RET = {}
gm = sorted(gs5)
for a, b in zip(gm, gm[1:]):
    dy = (gs5[b] - gs5[a]) / 100
    BOND_RET[b] = gs5[a] / 1200 - 4.4 * dy + 0.5 * 22 * dy * dy
BOND_IDX, w = {}, 1.0
for d in sorted(BOND_RET):
    w *= 1 + BOND_RET[d]
    BOND_IDX[d] = w
BOND_UP = {}
for d in sorted(BOND_IDX):
    win = [BOND_IDX.get(add_month(d, -k)) for k in range(10)]
    if all(v is not None for v in win):
        BOND_UP[d] = BOND_IDX[d] >= sum(win) / 10

# 行业广度（E6b）
ind = json.loads(SRC['R7'].read_text())
IND = {d: row for d, row in ind['returns']}
BREADTH = {}
for d in sorted(IND):
    ms = [add_month(d, -k) for k in range(3)]
    if not all(m in IND for m in ms):
        continue
    pos = tot = 0
    for j in range(len(ind['industries'])):
        vals = [IND[m][j] for m in ms]
        if any(v is None or v <= -99 for v in vals):
            continue
        tot += 1
        g = 1.0
        for v in vals:
            g *= 1 + v / 100
        pos += g > 1
    BREADTH[d] = pos / tot if tot else None


# ------------------------------------------------------------------ 规则：信号月 → 暴露（股票 e，国债 b）
R1_TIERS = {d: R1['tierOrder'].index(t) for d, t in R1['monthly']['timeline']}


def from_tiers(key, mult=1.3):
    ts = R1_TIERS if key == 'R1' else tier_series(key)
    return {d: (min(SHARE[t] * mult, 1.3), 0.0) for d, t in ts.items()}


def price_rule(fn, months=None):
    months = months or SIG_ALL
    return {d: (fn(SIG[d], d), 0.0) for d in months}


def state_rebound(reentry):
    """E6：破位进入防守；防守中不破位或 reentry(d, 最低价) 成立就回场；回场后再创新低或先不破位再破位才重新防守。"""
    out, mode, low, armed = {}, 'on', None, True
    for d in SIG_ALL:
        s, p = SIG[d], P(d)
        if mode == 'on':
            if s['below'] and (armed or (low is not None and p < low)):
                mode, low = 'def', p if armed else min(low, p)
            if not s['below']:
                armed, low = True, None
        else:
            low = min(low, p)
            if not s['below']:
                mode, armed, low = 'on', True, None
            elif reentry(d, low):
                mode, armed = 'on', False
        out[d] = (1.3 if mode == 'on' else 0.5, 0.0)
    return out


def with_bonds(rule):
    out = {}
    for d, (e, _) in rule.items():
        b = (1 - e) if (e < 1 and BOND_UP.get(d)) else 0.0
        out[d] = (e, b)
    return out


def rule_c1(up=1.3, down=0.5):
    return price_rule(lambda s, d: down if s['below'] else up)


m13_tiers = R1_TIERS
RULES = {
    'hold': price_rule(lambda s, d: 1.0),
    'v22': from_tiers('R1', 1.0),
    'M13': from_tiers('R1', 1.3),
    'M13r': from_tiers('base', 1.3),
    'C1': rule_c1(),
    'C2': from_tiers('C2', 1.3),
}
EXPLORE = {}
for up in (1.0, 1.15, 1.3):
    for down in (0.0, 0.3, 0.5, 0.7, 1.0):
        if (up, down) in ((1.3, 0.5), (1.0, 1.0)):
            continue
        EXPLORE[f'E1_{up}_{down}'] = rule_c1(up, down)
EXPLORE['E2'] = price_rule(lambda s, d: 0.5 if (s['below'] and not s['mom3']) else 1.3)
EXPLORE['E3'] = price_rule(lambda s, d: 0.5 if (s['below'] and s['dd12'] <= -0.10) else 1.3)
EXPLORE['E4'] = price_rule(lambda s, d: 0.5 + 0.2 * sum([not s['below'], s['mom12'], s['mom6'], s['mom3']]))
EXPLORE['E5a'] = price_rule(lambda s, d: 0.5 if (s['below'] and CAPE_HIGH[d]) else 1.3, SIG_MONTHS)
EXPLORE['E5b'] = price_rule(lambda s, d: 0.5 if (s['below'] and (BAA_CHANGE[d] or 0) > 0) else 1.3, SIG_MONTHS)
EXPLORE['E5c'] = price_rule(lambda s, d: 0.5 if (s['below'] and REGIME[d] >= 2) else 1.3, SIG_MONTHS)
EXPLORE['E6a'] = state_rebound(lambda d, low: P(d) >= 1.10 * low)
EXPLORE['E6b'] = state_rebound(lambda d, low: (BREADTH.get(d) or 0) >= 0.75)
EXPLORE['E7'] = {d: (min(SHARE[t] * (1.0 if SIG[d]['below'] else 1.3), 1.3), 0.0) for d, t in m13_tiers.items()}
EXPLORE['E8a'] = with_bonds(RULES['C1'])
EXPLORE['E8b'] = with_bonds(RULES['M13'])
EXPLORE['E10a'] = from_tiers('E10a')
EXPLORE['E10b'] = from_tiers('E10b')
EXPLORE['E10c'] = from_tiers('E10c')


# ------------------------------------------------------------------ 引擎
def series(rule, start, end, lag=2):
    """返回 [(收益月, 股票收益 r, 现金 c, 国债 rb, e, b)]。"""
    out = []
    for d in month_range(start, end):
        e, b = rule[add_month(d, -lag)]
        r, c = RET[d]
        out.append((d, r, c, BOND_RET.get(d, 0.0) if b else 0.0, e, b))
    return out


def simulate(rows, spread=SPREAD, cost=COST):
    rp, prev = [], None
    for d, r, c, rb, e, b in rows:
        turn = 0.0 if prev is None else abs(e - prev[0]) + abs(b - prev[1])
        x = e * r + b * rb + (1 - e - b) * c - max(e - 1, 0) * spread / 12 - cost * turn
        rp.append(x)
        prev = (e, b)
    return rp


def cagr(rp):
    w = 1.0
    for x in rp:
        w *= 1 + x
    return w ** (12 / len(rp)) - 1 if w > 0 else -1.0


def mdd(rp):
    w = peak = 1.0
    worst = 0.0
    for x in rp:
        w *= 1 + x
        peak = max(peak, w)
        worst = min(worst, w / peak - 1)
    return worst


def longest_underwater(rp, months):
    w = peak = 1.0
    peak_i, best = -1, (0, None, None, True)
    for i, x in enumerate(rp):
        w *= 1 + x
        if w >= peak:
            if i - peak_i - 1 > best[0]:
                best = (i - peak_i - 1, months[peak_i] if peak_i >= 0 else None, months[i], True)
            peak, peak_i = w, i
    tail = len(rp) - 1 - peak_i
    if tail > best[0]:
        best = (tail, months[peak_i] if peak_i >= 0 else None, months[-1], False)
    return {'months': best[0], 'from': best[1], 'to': best[2], 'recovered': best[3]}


def stats(rows, spread=SPREAD, cost=COST):
    rp = simulate(rows, spread, cost)
    cs = [row[2] for row in rows]
    ex = [x - c for x, c in zip(rp, cs)]
    n = len(rp)
    sd = statistics.stdev(ex)
    es = [row[4] for row in rows]
    turn = sum(abs(a[4] - b[4]) + abs(a[5] - b[5]) for a, b in zip(rows, rows[1:]))
    fin = sum(max(row[4] - 1, 0) * (row[2] + spread / 12) for row in rows)
    return {
        'months': n, 'cagr': cagr(rp), 'maxDd': mdd(rp), 'sharpe': statistics.mean(ex) / sd * math.sqrt(12),
        'vol': statistics.stdev(rp) * math.sqrt(12), 'avgExposure': sum(es) / n,
        'leveredShare': sum(e > 1.005 for e in es) / n, 'turnoverPerYear': turn / (n / 12),
        'financingPerYear': fin / (n / 12), 'longestUnderwater': longest_underwater(rp, [row[0] for row in rows]),
    }


def year_return(rows, year):
    rp = simulate(rows)
    w = 1.0
    for row, x in zip(rows, rp):
        if row[0].startswith(year):
            w *= 1 + x
    return w - 1


def drop_best_year(rows, hold_rows):
    rp, hp = simulate(rows), simulate(hold_rows)
    by = {}
    for row, x, h in zip(rows, rp, hp):
        by[row[0][:4]] = by.get(row[0][:4], 0.0) + math.log1p(x) - math.log1p(h)
    best = max(by, key=by.get)
    keep = [i for i, row in enumerate(rows) if not row[0].startswith(best)]
    return {'year': best, 'logExcess': by[best], 'cagr': cagr([rp[i] for i in keep]), 'holdCagr': cagr([hp[i] for i in keep])}


# ------------------------------------------------------------------ 按日补充口径（E1 执行）
def daily_engine(rule, spread=SPREAD, cost=COST):
    rows = R1['daily']['rows']
    by_month = {}
    for dt, close, _ in rows:
        by_month.setdefault(dt[:7], []).append((dt, close))
    prev_close, prev_e, w, peak, worst = None, None, 1.0, 1.0, 0.0
    start_w, n_days, peak_dt, dd_from, dd_to = None, 0, None, None, None
    for m in month_range('1973-02', '2026-10'):
        days = by_month[m]
        r, c = RET[m]
        div = r - (P(m) / P(add_month(m, -1)) - 1)
        n = len(days)
        for k, (dt, close) in enumerate(days):
            if prev_close is None:
                prev_close = close
                continue
            sig_m = add_month(m, -1) if k >= 3 else add_month(m, -2)
            if sig_m < '1973-01':
                prev_close = close
                continue
            e = rule[sig_m][0]
            sp = close / prev_close - 1 + div / n
            turn = 0.0 if prev_e is None else abs(e - prev_e)
            x = e * sp + (1 - e) * c / n - max(e - 1, 0) * spread / 12 / n - cost * turn
            if start_w is None:
                start_w = dt
            w *= 1 + x
            n_days += 1
            if w >= peak:
                peak, peak_dt = w, dt
            if w / peak - 1 < worst:
                worst, dd_from, dd_to = w / peak - 1, peak_dt, dt
            prev_close, prev_e = close, e
    years = n_days / 252
    return {'cagr': w ** (1 / years) - 1, 'maxDd': worst, 'ddFrom': dd_from, 'ddTo': dd_to, 'from': start_w, 'days': n_days}


# ------------------------------------------------------------------ 下跌段
def episodes(hold_rows):
    hp = simulate(hold_rows)
    months = [row[0] for row in hold_rows]
    w = 1.0
    wealth = []
    for x in hp:
        w *= 1 + x
        wealth.append(w)
    out, i = [], 0
    running_peak, running_peak_i = 1.0, -1
    while i < len(wealth):
        if wealth[i] >= running_peak:
            running_peak, running_peak_i = wealth[i], i
            i += 1
            continue
        j = i
        while j < len(wealth) and wealth[j] < running_peak:
            j += 1
        seg = range(i, j)
        trough = min(seg, key=lambda k: wealth[k])
        if wealth[trough] / running_peak - 1 <= -0.15:
            out.append({'peak': months[running_peak_i] if running_peak_i >= 0 else add_month(months[0], -1), 'peakIdx': running_peak_i,
                        'trough': months[trough], 'troughIdx': trough, 'holdDd': wealth[trough] / running_peak - 1})
        i = j
    return out


def window_return(rp, a, b):
    w = 1.0
    for x in rp[a + 1: b + 1]:
        w *= 1 + x
    return w - 1


# ------------------------------------------------------------------ 安慰剂
def _shift_cagr(args):
    es, rets, k = args
    n = len(es)
    rows = [(None, r, c, 0.0, es[(i + k) % n], 0.0) for i, (r, c) in enumerate(rets)]
    return cagr(simulate(rows))


def _tier_cagr(args):
    tiers_str, rets, sig_months_idx = args
    es = [min(SHARE[int(tiers_str[j])] * 1.3, 1.3) for j in sig_months_idx]
    rows = [(None, r, c, 0.0, e, 0.0) for (r, c), e in zip(rets, es)]
    return cagr(simulate(rows))


def main():
    main_hold = series(RULES['hold'], MAIN_START, MAIN_END)
    late_hold = series(RULES['hold'], add_month(MAIN_START, 1), MAIN_END, lag=3)
    hold_full = stats(main_hold)
    hold_late = stats(late_hold)
    hold_hi = stats(main_hold, SPREAD_HI, COST_HI)
    halves_hold = {h: stats(series(RULES['hold'], a, b)) for h, (a, b) in HALVES.items()}

    def evaluate(rule):
        rows = series(rule, MAIN_START, MAIN_END)
        full = stats(rows)
        late = stats(series(rule, add_month(MAIN_START, 1), MAIN_END, lag=3))
        hi = stats(rows, SPREAD_HI, COST_HI)
        halves = {h: stats(series(rule, a, b)) for h, (a, b) in HALVES.items()}
        dby = drop_best_year(rows, main_hold)
        daily = daily_engine(rule)
        return {
            'full': full, 'late': late, 'stress': hi, 'halves': halves, 'dropBestYear': dby, 'daily': daily,
            'years': {y: year_return(rows, y) for y in ('2008', '2020', '2022')},
            'gates': {
                'G1': full['cagr'] > hold_full['cagr'],
                'G2': full['maxDd'] > hold_full['maxDd'],
                'G3': late['cagr'] > hold_late['cagr'] and late['maxDd'] > hold_late['maxDd'],
                'G5': dby['cagr'] > dby['holdCagr'],
                'G6': all(halves[h]['cagr'] >= halves_hold[h]['cagr'] - 0.005 and halves[h]['maxDd'] > halves_hold[h]['maxDd'] for h in HALVES),
                'G7': hi['cagr'] > hold_hi['cagr'],
            },
        }

    res = {k: evaluate(v) for k, v in RULES.items()}

    # 安慰剂（并行）
    rets = [RET[d] for d in month_range(MAIN_START, MAIN_END)]
    c1_es = [RULES['C1'][add_month(d, -2)][0] for d in month_range(MAIN_START, MAIN_END)]
    n = len(c1_es)
    sig_idx = [SIG_MONTHS.index(add_month(d, -2)) for d in month_range(MAIN_START, MAIN_END)]
    with Pool() as pool:
        shifts = pool.map(_shift_cagr, [(c1_es, rets, k) for k in range(12, n - 12 + 1)])
        c2_draws = pool.map(_tier_cagr, [(s, rets, sig_idx) for s in TIERS['C2placebo']['series']], chunksize=50)
    c1_actual, c2_actual = res['C1']['full']['cagr'], res['C2']['full']['cagr']
    p1 = (1 + sum(x >= c1_actual for x in shifts)) / (1 + len(shifts))
    p2 = (1 + sum(x >= c2_actual for x in c2_draws)) / (1 + len(c2_draws))
    ps = {'C1': p1, 'C2': p2}
    lo, hi_ = sorted(ps, key=ps.get)
    adj = {lo: min(1.0, 2 * ps[lo])}
    adj[hi_] = max(adj[lo], ps[hi_])
    placebo = {
        'C1': {'method': '循环平移 k = 12 … n − 12', 'n': len(shifts), 'p': p1, 'pHolm': adj['C1'],
               'median': statistics.median(shifts), 'p90': sorted(shifts)[int(0.9 * len(shifts))]},
        'C2': {'method': '破位月里随机解除同样多的月份', 'n': len(c2_draws), 'p': p2, 'pHolm': adj['C2'],
               'median': statistics.median(c2_draws), 'p90': sorted(c2_draws)[int(0.9 * len(c2_draws))],
               'overrideMonths': TIERS['C2placebo']['overrideMonths'], 'belowMonths': TIERS['C2placebo']['belowMonths'],
               'overrideList': TIERS['C2placebo']['overrideList']},
    }
    for k in ('C1', 'C2'):
        res[k]['gates']['G4'] = adj[k] <= 0.10

    # 结论
    m13 = res['M13']['full']
    verdicts = {}
    for k in ('C1', 'C2'):
        g = res[k]['gates']
        if not (g['G1'] and g['G2']):
            v = '不通过'
        elif not all(g[x] for x in ('G3', 'G4', 'G5', 'G6', 'G7')):
            v = '不稳定'
        else:
            f = res[k]['full']
            better = f['cagr'] >= m13['cagr'] and f['maxDd'] >= m13['maxDd'] - 0.01
            v = '历史未证伪，且不劣于现行 M13' if better else '历史未证伪，但不优于现行 M13'
        verdicts[k] = v
    found = any(v == '历史未证伪，且不劣于现行 M13' for v in verdicts.values())

    # 探索（并行意义不大，顺序算）
    explore = {}
    for k, rule in EXPLORE.items():
        rows = series(rule, MAIN_START, MAIN_END)
        full = stats(rows)
        late = stats(series(rule, add_month(MAIN_START, 1), MAIN_END, lag=3))
        halves = {h: stats(series(rule, a, b)) for h, (a, b) in HALVES.items()}
        explore[k] = {
            'full': full, 'late': {'cagr': late['cagr'], 'maxDd': late['maxDd']},
            'halves': {h: {'cagr': v['cagr'], 'maxDd': v['maxDd']} for h, v in halves.items()},
            'dropBestYear': drop_best_year(rows, main_hold),
            'daily': daily_engine(rule) if all(b == 0 for _, b in rule.values()) else None,
            'meetsObjective': full['cagr'] > hold_full['cagr'] and full['maxDd'] > hold_full['maxDd'],
            'beatsM13': full['cagr'] > m13['cagr'] and full['maxDd'] >= m13['maxDd'] - 0.01,
        }

    # 补充报告（看过结果后加，不进判定）：同平均暴露的恒定持有
    const_ref = {}
    for k, avg in (('C1', res['C1']['full']['avgExposure']), ('M13', res['M13']['full']['avgExposure']),
                   ('E5c', explore['E5c']['full']['avgExposure'])):
        rows = series(price_rule(lambda s, d, a=avg: a), MAIN_START, MAIN_END)
        st = stats(rows)
        const_ref[k] = {'exposure': avg, 'cagr': st['cagr'], 'maxDd': st['maxDd'], 'sharpe': st['sharpe']}

    # 下跌段
    eps = episodes(main_hold)
    rp_all = {k: simulate(series(v, MAIN_START, MAIN_END)) for k, v in {**RULES, 'E2': EXPLORE['E2'], 'E8a': EXPLORE['E8a']}.items()}
    ep_table = []
    for e in eps:
        a, b = e['peakIdx'], e['troughIdx']
        c = min(b + 12, n - 1)
        ep_table.append({
            'peak': e['peak'], 'trough': e['trough'], 'holdDd': e['holdDd'],
            'down': {k: window_return(rp, a, b) for k, rp in rp_all.items()},
            'rebound12': {k: window_return(rp, b, c) for k, rp in rp_all.items()},
        })

    # 早期旁证 1935–1972（只 C1 与持有）
    early = {k: stats(series(RULES[k], *EARLY)) for k in ('hold', 'C1')}
    early_late = {k: stats(series(RULES[k], add_month(EARLY[0], 1), EARLY[1], lag=3)) for k in ('hold', 'C1')}

    # 期权探索 E9
    e9 = options_explore()

    out = {
        'note': 'L-071 发散性再研究 A 组主结果。主口径：月度、信号月 d 作用于 d+2 月、借款 RF+1.5%、成本 0.1%（所有规则）。',
        'prereg': PREREG_COMMIT,
        'inputs': {k: {'path': str(p.relative_to(ROOT)), 'sha256': EXPECTED_SHA[k]} for k, p in SRC.items()},
        'window': {'main': [MAIN_START, MAIN_END], 'halves': HALVES, 'early': EARLY},
        'holdRef': {'full': hold_full, 'late': hold_late, 'stress': hold_hi, 'halves': halves_hold},
        'rules': res, 'placebo': placebo, 'verdicts': verdicts, 'foundBetter': found,
        'explore': explore, 'options': e9, 'constExposure': const_ref, 'episodes': ep_table,
        'early': {'main': early, 'late': early_late},
        'r1VsR2TierDiff': R1_VS_R2,
        'counts': {'confirm': 2, 'explore': len(EXPLORE) + 5,
                   'c2ChangedMonths': sum(1 for a, b in zip(TIERS['C2'], TIERS['base']) if a != b),
                   'belowMonths': TIERS['C2placebo']['belowMonths'], 'c2Overrides': TIERS['C2placebo']['overrideMonths']},
    }
    (HERE / 'results.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
    export_ui(out)
    print(json.dumps({'verdicts': verdicts, 'found': found, 'placebo': {k: (v['p'], v['pHolm']) for k, v in placebo.items()}}, ensure_ascii=False))
    for k in RULES:
        f = res[k]['full']
        print(f"{k:5s} cagr {f['cagr']:.4%} mdd {f['maxDd']:.2%} sharpe {f['sharpe']:.3f} avgE {f['avgExposure']:.3f} "
              f"late {res[k]['late']['cagr']:.4%}/{res[k]['late']['maxDd']:.2%} daily {res[k]['daily']['cagr']:.4%}/{res[k]['daily']['maxDd']:.2%} gates {res[k]['gates']}")
    for k, v in explore.items():
        f = v['full']
        print(f"{k:12s} cagr {f['cagr']:.4%} mdd {f['maxDd']:.2%} late {v['late']['cagr']:.4%} obj {v['meetsObjective']} >M13 {v['beatsM13']}")
    print('early', {k: (round(v['cagr'], 4), round(v['maxDd'], 4)) for k, v in early.items()})
    print('E9', json.dumps({k: (round(v['cagr'], 4), round(v['maxDd'], 4)) for k, v in e9['rules'].items()}))
    return out


def _r(x, k=6):
    return None if x is None else round(x, k)


def export_ui(out):
    """前端卡片数据：只抽页面要用的数字。"""
    rules = out['rules']

    def brief(r):
        f = r['full']
        return {'cagr': _r(f['cagr']), 'maxDd': _r(f['maxDd']), 'sharpe': _r(f['sharpe'], 4),
                'avgExposure': _r(f['avgExposure'], 4), 'dailyMaxDd': _r(r['daily']['maxDd']),
                'dailyCagr': _r(r['daily']['cagr']), 'lateCagr': _r(r['late']['cagr']), 'lateMaxDd': _r(r['late']['maxDd']),
                'firstCagr': _r(r['halves']['first']['cagr']), 'secondCagr': _r(r['halves']['second']['cagr']),
                'stressCagr': _r(r['stress']['cagr']), 'dropYear': r['dropBestYear']['year'],
                'dropCagr': _r(r['dropBestYear']['cagr']), 'dropHoldCagr': _r(r['dropBestYear']['holdCagr'])}

    ui = {
        'ledger': 'L-071', 'date': '2026-11-30', 'prereg': out['prereg'], 'window': out['window']['main'],
        'foundBetter': out['foundBetter'], 'verdicts': out['verdicts'],
        'rules': {k: brief(rules[k]) for k in ('hold', 'v22', 'M13', 'C1', 'C2')},
        'gates': {k: rules[k]['gates'] for k in ('C1', 'C2')},
        'placebo': {k: {'p': _r(v['p'], 4), 'pHolm': _r(v['pHolm'], 4), 'n': v['n'], 'median': _r(v['median'])}
                    for k, v in out['placebo'].items()},
        'c2': {'overrides': out['counts']['c2Overrides'], 'belowMonths': out['counts']['belowMonths'],
               'changedMonths': out['counts']['c2ChangedMonths']},
        'constExposure': {k: {kk: _r(vv, 4 if kk == 'exposure' else 6) for kk, vv in v.items()} for k, v in out['constExposure'].items()},
        'explore': {k: {'cagr': _r(v['full']['cagr']), 'maxDd': _r(v['full']['maxDd']), 'lateCagr': _r(v['late']['cagr']),
                        'avgExposure': _r(v['full']['avgExposure'], 4), 'dailyMaxDd': _r(v['daily']['maxDd']) if v['daily'] else None,
                        'meetsObjective': v['meetsObjective'], 'beatsM13': v['beatsM13']} for k, v in out['explore'].items()},
        'options': {'window': out['options']['window'],
                    'rules': {k: {'cagr': _r(v['cagr']), 'maxDd': _r(v['maxDd'])} for k, v in out['options']['rules'].items()},
                    'pputShare': _r(out['options']['rules']['E9b']['pputShare'], 4)},
        'early': {k: {'cagr': _r(out['early']['main'][k]['cagr']), 'maxDd': _r(out['early']['main'][k]['maxDd']),
                      'lateCagr': _r(out['early']['late'][k]['cagr']), 'lateMaxDd': _r(out['early']['late'][k]['maxDd'])}
                  for k in ('hold', 'C1')},
        'episodes': [{'peak': e['peak'], 'trough': e['trough'],
                      'down': {k: _r(e['down'][k], 4) for k in ('hold', 'M13', 'C1', 'C2')},
                      'rebound': {k: _r(e['rebound12'][k], 4) for k in ('hold', 'M13', 'C1', 'C2')}} for e in out['episodes']],
        'trials': out['counts']['confirm'] + out['counts']['explore'],
    }
    target = ROOT / 'src/features/strategy-lab/data/divergent-trend.json'
    target.write_text(json.dumps(ui, ensure_ascii=False, indent=1) + '\n')


def options_explore():
    rows = list(csv.DictReader(SRC['R5'].open()))
    last = {}
    for row in rows:
        m = row['date'][:7]
        rec = last.setdefault(m, {})
        for col in ('PPUT', 'sp500tr_yahoo'):
            if row[col]:
                rec[col] = float(row[col])
    vix_rows = json.loads(SRC['R6'].read_text())['daily']['vix']
    vix = [(r[0], r[1]) for r in vix_rows if r[1] is not None]
    vix_end, vix_med = {}, {}
    for i, (dt, v) in enumerate(vix):
        vix_end[dt[:7]] = v
        hist = [x for _, x in vix[max(0, i - 252):i]]
        vix_med[dt[:7]] = statistics.median(hist) if len(hist) >= 60 else None
    months = month_range('1990-02', '2026-10')
    sig_m = month_range('1989-01', '2026-10')

    def ret(col, m):
        return last[m][col] / last[add_month(m, -1)][col] - 1

    tr_up = {}
    for d in sig_m:
        win = [last.get(add_month(d, -k), {}).get('sp500tr_yahoo') for k in range(10)]
        if all(x is not None for x in win):
            tr_up[d] = last[d]['sp500tr_yahoo'] >= sum(win) / 10

    def run(choice):
        """choice(d) -> (暴露, PPUT 占暴露的比例)"""
        rp, prev = [], None
        for m in months:
            d = add_month(m, -1)
            e, f = choice(d)
            c = RET[m][1]
            x = e * (f * ret('PPUT', m) + (1 - f) * ret('sp500tr_yahoo', m)) + (1 - e) * c - max(e - 1, 0) * SPREAD / 12
            if prev is not None:
                x -= COST * (abs(e - prev[0]) + abs(e * f - prev[0] * prev[1]))
            rp.append(x)
            prev = (e, f)
        return {'cagr': cagr(rp), 'maxDd': mdd(rp), 'pputShare': None}

    def cheap(d):
        return vix_end.get(d) is not None and vix_end[d] < 20

    rules = {
        'hold': lambda d: (1.0, 0.0),
        'E9a': lambda d: (1.0, 1.0),
        'E9b': lambda d: (1.0, 1.0 if cheap(d) else 0.0),
        'E9c': lambda d: (1.0, 1.0 if (vix_med.get(d) is not None and vix_end[d] < vix_med[d]) else 0.0),
        'E9d0': lambda d: (1.3, 0.0) if tr_up[d] else (0.5, 0.0),
        'E9d': lambda d: (1.3, 1.0 if cheap(d) else 0.0) if tr_up[d] else (0.5, 0.0),
    }
    out = {k: run(v) for k, v in rules.items()}
    out['E9b']['pputShare'] = sum(cheap(add_month(m, -1)) for m in months) / len(months)
    return {'window': [months[0], months[-1]], 'rules': out,
            'note': '月末口径：信号月末 t 作用于 t+1 月；持有 = 标普含息总收益（Yahoo ^SP500TR）；E9c 的中位数用前 252 个交易日（不足 60 天时不买）。'}


if __name__ == '__main__':
    main()
