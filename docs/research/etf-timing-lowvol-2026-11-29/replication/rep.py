#!/usr/bin/env python3
"""L-062 独立第二实现（复核）：「择时 + 只认金叉」空仓时改持红利低波。

规则来源只有 ../SPEC.md（冻结于 68e2ca1c）与它引用的 L-056 PREREG.md / CLARIFY-1.md；
SPEC 没写死之处的读法见 NOTES.md。不 import、不读取主实现的任何代码或结果。

用法（仓库任意目录，一条命令，确定性）：
    python3 docs/research/etf-timing-lowvol-2026-11-29/replication/rep.py
输出：同目录 results.json（规定的顶层结构）、extras.json（结构以外的并列数字与另一种读法）。
依赖：Python 标准库 + numpy（只用于标准差与中位数）。
"""
import hashlib
import json
import math
import os
from datetime import date

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
P_CLEAN = os.path.join(REPO, 'docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json')
P_L018 = os.path.join(REPO, 'docs/research/etf-volume-2026-11-25/inputs.json')
P_EXTRA = os.path.join(HERE, 'inputs-extra.json')
P_L056 = os.path.join(REPO, 'docs/research/etf-timing-confirm-2005-2026-11-28/results.json')
SHA_CLEAN = '353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0'  # L-056 PREREG
SHA_L018 = '3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5'   # L-056 PREREG

TARGETS = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987', 'H00988',
           'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
TIMING = ['000300', '000922']
LV = 'H20269'
WINDOWS = {'A': ['2006-01-04', '2010-12-31'], 'B': ['2011-01-04', '2026-11-27'], 'ALL': ['2006-01-04', '2026-11-27']}
CRASHES = {'2008': ['2007-10-16', '2008-11-04'], '2015': ['2015-06-08', '2016-01-28'],
           '2018': ['2018-01-24', '2019-01-03'], '2021-24': ['2021-02-10', '2024-02-02']}
FIRST, LAST = '2004-12-31', '2026-11-27'
WARMUP = 120
FEE = 0.001


def sha256(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


# ---------------------------------------------------------------- 数据
def assemble():
    """17 个序列 2004-12-31 至 2026-11-27，L-056 主口径清洗；另加 H20269。"""
    assert sha256(P_CLEAN) == SHA_CLEAN and sha256(P_L018) == SHA_L018
    clean = json.load(open(P_CLEAN))['series']
    l018 = json.load(open(P_L018))
    extra = json.load(open(P_EXTRA))
    fake = {f'{y}-01-01' for y in range(2004, 2028, 4)}   # 每段查询起始日的假行
    series = {}
    for code in TIMING + TARGETS:
        src = (l018['timing'] if code in TIMING else l018['targets'])[code]['rows']
        mid = [[r[0], r[1]] for r in src if r[0] not in fake and r[1] is not None and r[1] > 0 and r[0] >= FIRST]
        assert all(d[5:] != '01-01' for d, _ in mid)
        head = [[d, c] for d, c in clean[code]]
        # 2010 年底以前：L-018 去掉假行后必须与 L-056 冻结输入逐日相同
        assert [r for r in mid if r[0] <= '2010-12-31'] == head, code
        tail = extra['tail'][code]
        # 2026-11 重叠日：新取的必须与 L-018 逐日相同
        assert [r for r in mid if r[0] >= tail[0][0]] == [r for r in tail if r[0] <= mid[-1][0]], code
        rows = head + [r for r in mid if r[0] > '2010-12-31'] + [r for r in tail if r[0] > mid[-1][0]]
        assert rows[0][0] == FIRST and rows[-1][0] == LAST
        assert all(rows[i][0] < rows[i + 1][0] for i in range(len(rows) - 1))
        series[code] = rows
    dates = [d for d, _ in series['H00300']]
    for code in TARGETS + ['000922']:   # 15 个标的与 000922 的交易日历完全相同
        assert [d for d, _ in series[code]] == dates, code
    # 000300 价格指数比其余序列少的日子（中证对全收益指数与 000922 在个别休市日也给一行，见 NOTES 第 16 条）
    d300 = {d for d, _ in series['000300']}
    assert d300 <= set(dates)
    missing300 = [d for d in dates if d not in d300]
    assert missing300 == ['2018-06-18'], missing300
    lv = extra[LV]
    i_lv = dates.index(lv[0][0])
    assert [d for d, _ in lv] == dates[i_lv:], 'H20269 calendar'
    closes = {c: [float(x) for _, x in series[c]] for c in TARGETS}
    closes[LV] = [None] * i_lv + [float(x) for _, x in lv]
    timing = {c: {d: float(x) for d, x in series[c]} for c in TIMING}
    canon = json.dumps({'dates': dates, 'closes': {c: closes[c] for c in sorted(closes)},
                        'timing': {c: series[c] for c in TIMING}}, separators=(',', ':'))
    return dates, closes, timing, i_lv, missing300, hashlib.sha256(canon.encode()).hexdigest()


# ---------------------------------------------------------------- 信号与引擎
def ratio_timing(dates, a, b):
    """比值 = a ÷ b，只在两者都有收盘的日子计算（按 b 的日期迭代）；最近 20 个比值（含当天）
    从旧到新求和 ÷ 20；严格大于为牛；不足 20 个比值时没有定义。返回 {日期: 牛?}。"""
    days = [d for d in dates if d in b and d in a]
    ratio = [a[d] / b[d] for d in days]
    out, ties = {}, []
    for i in range(19, len(ratio)):
        s = 0.0
        for v in ratio[i - 19:i + 1]:
            s += v
        ma = s / 20
        out[days[i]] = ratio[i] > ma
        if abs(ratio[i] - ma) / ma < 1e-12:
            ties.append(days[i])
    return out, ties


def macd_cross(close):
    e12 = e26 = close[0]
    dea = 0.0
    dif_l, dea_l = [], []
    for c in close:
        e12 = e12 + (2 / 13) * (c - e12)
        e26 = e26 + (2 / 27) * (c - e26)
        dif = e12 - e26
        dea = dea + 0.2 * (dif - dea)
        dif_l.append(dif)
        dea_l.append(dea)
    n = len(close)
    gold, dead = [False] * n, [False] * n
    for i in range(1, n):
        gold[i] = dif_l[i - 1] <= dea_l[i - 1] and dif_l[i] > dea_l[i]
        dead[i] = dif_l[i - 1] >= dea_l[i - 1] and dif_l[i] < dea_l[i]
    return gold, dead, dif_l, dea_l


def run_rule(dates, close, bull_by_date):
    """返回 pos（各日收盘后的持仓 0/1）、买入成交日、卖出成交日的下标。"""
    n = len(close)
    gold, dead, dif, dea = macd_cross(close)
    # 没有择时值时沿用最近一次状态；从未有过状态视为牛
    bull, last = [], True
    for d in dates:
        b = bull_by_date.get(d)
        if b is not None:
            last = b
        bull.append(last)
    pos = [0] * n
    buys, sells = [], []
    holding = False
    pend_buy = pend_sell = False
    for i in range(n):
        bought_today = False
        if pend_buy:
            holding, pend_buy, bought_today = True, False, True
            buys.append(i)
        elif pend_sell:
            holding, pend_sell = False, False
            sells.append(i)
        if i >= WARMUP:
            if holding and dead[i]:
                if bought_today:
                    pend_sell = True
                else:
                    holding = False
                    sells.append(i)
            if (not holding) and (not pend_buy) and gold[i] and bull[i]:
                pend_buy = True
        pos[i] = 1 if holding else 0
    near = [i for i in range(n) if abs(dif[i] - dea[i]) < 1e-12]
    return pos, buys, sells, near


def equity_r0(close, pos, fee=FEE):
    """原版：空仓现金收益 0；买、卖成交日收盘各扣 fee。净值从第 0 根起为 1。"""
    eq = [1.0]
    for t in range(1, len(close)):
        v = eq[-1] * (close[t] / close[t - 1]) if pos[t - 1] else eq[-1]
        if pos[t] != pos[t - 1]:
            v *= (1 - fee)
        eq.append(v)
    return eq


def equity_rlv(close, lv, pos, start, fee=FEE, lv_fee=0.0, one_shot=False):
    """红利低波版：空仓时持 H20269；切换日收盘两侧各扣 fee；起点空仓则建仓扣 fee。
    start 以前没有 H20269，净值记 None。lv_fee 为红利低波一侧的年持有成本（每交易日扣 ÷252）。"""
    eq = [None] * len(close)
    v = 1.0
    if not pos[start]:
        v *= (1 - fee)
    eq[start] = v
    for t in range(start + 1, len(close)):
        if pos[t - 1]:
            v *= close[t] / close[t - 1]
        else:
            v *= lv[t] / lv[t - 1] - lv_fee / 252
        if pos[t] != pos[t - 1]:
            if one_shot:          # 只用于 extras 的另一种读法：一次性扣 2 × fee
                v *= (1 - 2 * fee)
            else:
                v *= (1 - fee)
                v *= (1 - fee)
        eq[t] = v
    return eq


def equity_lowvol(lv, start, lv_fee=0.0):
    eq = [None] * len(lv)
    v = 1.0
    eq[start] = v
    for t in range(start + 1, len(lv)):
        v *= lv[t] / lv[t - 1] - lv_fee / 252
        eq[t] = v
    return eq


def equity_static(close, lv, dates, i0, i1, k, lv_fee=0.0, month_end=False):
    """同仓位静态混合：窗口首日收盘按 k : 1−k 建仓；每个自然月第一个交易日收盘调回；不计成本。"""
    eq = [None] * len(close)
    vt, vl = k, 1 - k
    eq[i0] = 1.0
    for t in range(i0 + 1, i1 + 1):
        vt *= close[t] / close[t - 1]
        vl *= lv[t] / lv[t - 1] - lv_fee / 252
        tot = vt + vl
        eq[t] = tot
        if month_end:             # 只用于 extras 的另一种读法：上月最后一个交易日收盘调回
            reb = t + 1 < len(dates) and dates[t + 1][:7] != dates[t][:7]
        else:
            reb = dates[t][:7] != dates[t - 1][:7]
        if reb:
            vt, vl = k * tot, (1 - k) * tot
    return eq


# ---------------------------------------------------------------- 统计
def span(dates, lo, hi):
    i0 = next(i for i, d in enumerate(dates) if d >= lo)
    i1 = max(i for i, d in enumerate(dates) if d <= hi)
    return i0, i1


def years_between(d0, d1):
    return (date.fromisoformat(d1) - date.fromisoformat(d0)).days / 365.25


def max_dd(eq, i0, i1):
    peak, dd = eq[i0], 0.0
    for t in range(i0, i1 + 1):
        if eq[t] > peak:
            peak = eq[t]
        x = eq[t] / peak - 1
        if x < dd:
            dd = x
    return dd * 100


def stats(dates, eq, i0, i1):
    yrs = years_between(dates[i0], dates[i1])
    assert yrs >= 1
    rets = np.array([eq[t] / eq[t - 1] - 1 for t in range(i0 + 1, i1 + 1)], dtype=float)
    return {'annual': (math.pow(eq[i1] / eq[i0], 1 / yrs) - 1) * 100,
            'dd': max_dd(eq, i0, i1),
            'vol': float(np.std(rets, ddof=1) * math.sqrt(252) * 100)}


def summarize(per, win, key='RLV'):
    codes = TARGETS
    r = {c: per[c][win] for c in codes}
    ann_ok = {c: r[c][key]['annual'] >= r[c]['hold']['annual'] - 1 for c in codes}
    has08 = '2008' in r[codes[0]]['crash']
    if has08:
        c08 = {c: r[c]['crash']['2008'][key] >= 0.7 * r[c]['crash']['2008']['hold'] for c in codes}
    s_ok = {c: r[c][key]['annual'] >= r[c]['S']['annual'] and
            all(v[key] >= v['S'] for v in r[c]['crash'].values()) for c in codes}
    return {
        'rlvMinusR0': {
            'annualMedian': float(np.median([r[c][key]['annual'] - r[c]['R0']['annual'] for c in codes])),
            'ddMedian': float(np.median([r[c][key]['dd'] - r[c]['R0']['dd'] for c in codes]))},
        'vsHold': {'annOk': sum(ann_ok.values()),
                   'crash2008Ok': sum(c08.values()) if has08 else None,
                   'both': sum(ann_ok[c] and c08[c] for c in codes) if has08 else None},
        'vsS': {'ok': sum(s_ok.values())}}


def build(dates, closes, i_lv, pos_by, switch_fee=FEE, lv_fee=0.0, r0_fee=FEE, one_shot=False,
          month_end=False, k_close_days=False):
    """按给定成本参数算出 perIndex（规定结构）与另一种读法（区间收益）。"""
    lv = closes[LV]
    per, alt = {}, {}
    eq_lv = equity_lowvol(lv, i_lv, lv_fee)
    for code in TARGETS:
        close, pos = closes[code], pos_by[code]
        eq = {'R0': equity_r0(close, pos, r0_fee), 'RLV': equity_rlv(close, lv, pos, i_lv, switch_fee, lv_fee, one_shot),
              'hold': close, 'lowvol': eq_lv}
        per[code], alt[code] = {}, {}
        for win, (lo, hi) in WINDOWS.items():
            i0, i1 = span(dates, lo, hi)
            assert dates[i0] == lo and dates[i1] == hi and i0 > i_lv
            k = sum(pos[i0:i1]) / (i1 - i0)          # t = 2..N 的 e(t) = pos(t−1) 均值
            if k_close_days:                         # 只用于 extras 的另一种读法：收盘持仓天数 ÷ N
                k = sum(pos[i0:i1 + 1]) / (i1 - i0 + 1)
            eq_w = dict(eq, S=equity_static(close, lv, dates, i0, i1, k, lv_fee, month_end))
            row = {'k': k}
            for name in ('R0', 'RLV', 'hold', 'lowvol', 'S'):
                row[name] = stats(dates, eq_w[name], i0, i1)
            row['crash'], alt[code][win] = {}, {}
            for cname, (clo, chi) in CRASHES.items():
                if not (clo >= lo and chi <= hi):
                    continue
                c0, c1 = span(dates, clo, chi)
                assert dates[c0] == clo and dates[c1] == chi
                row['crash'][cname] = {n: max_dd(eq_w[n], c0, c1) for n in ('R0', 'RLV', 'hold', 'lowvol', 'S')}
                alt[code][win][cname] = {n: (eq_w[n][c1] / eq_w[n][c0] - 1) * 100 for n in ('R0', 'RLV', 'hold', 'lowvol', 'S')}
            per[code][win] = row
    return per, alt


# ---------------------------------------------------------------- 自检（对 L-056）
def self_check(dates, closes, pos_by, trades):
    ref = json.load(open(P_L056))
    w0, w1 = span(dates, *ref['windows']['W'])
    c0, c1 = span(dates, *ref['windows']['C'])
    assert (w1 - w0 + 1, c1 - c0 + 1) == (1338, 259)
    worst = 0.0
    for code in TARGETS:
        r = ref['main']['perIndex'][code]
        close, pos = closes[code], pos_by[code]
        eq = equity_r0(close, pos)
        mine = stats(dates, eq, w0, w1)
        hold = stats(dates, close, w0, w1)
        k = sum(pos[w0:w1]) / (w1 - w0)
        diffs = [mine['annual'] - r['W']['rule']['annual'], mine['dd'] - r['W']['rule']['dd'],
                 mine['vol'] - r['W']['vol']['rule'], hold['annual'] - r['W']['hold']['annual'],
                 hold['dd'] - r['W']['hold']['dd'], hold['vol'] - r['W']['vol']['hold'],
                 max_dd(eq, c0, c1) - r['C']['rule']['dd'], max_dd(close, c0, c1) - r['C']['hold']['dd'],
                 k - r['k']]
        worst = max(worst, max(abs(x) for x in diffs))
        b = [dates[i] for i in trades[code][0] if dates[i] <= '2010-12-31']
        s = [dates[i] for i in trades[code][1] if dates[i] <= '2010-12-31']
        assert b == r['trades']['buys'] and s == r['trades']['sells'], code
    assert worst < 1e-9, worst
    return {'maxAbsDiff': worst, 'tradesIdentical': True,
            'fields': 'W 规则/持有 年化·回撤·波动, C 段规则/持有回撤, k；买卖成交日逐日相同',
            'tolerance': 1e-9}


def main():
    dates, closes, timing, i_lv, missing300, sha_assembled = assemble()
    bull, ratio_ties = ratio_timing(dates, timing['000300'], timing['000922'])
    pos_by, trades, near = {}, {}, {}
    for code in TARGETS:
        pos, buys, sells, nr = run_rule(dates, closes[code], bull)
        pos_by[code], trades[code], near[code] = pos, (buys, sells), nr
    check = self_check(dates, closes, pos_by, trades)

    # 四次大跌的起止日确是 H00300 全收益的峰、谷收盘日（前后各看 120 根）
    h = closes['H00300']
    for name, (lo, hi) in CRASHES.items():
        c0, c1 = span(dates, lo, hi)
        assert h[c0] == max(h[max(0, c0 - 120):c1 + 1]) and h[c1] == min(h[c0:min(len(h), c1 + 121)]), name

    per, alt = build(dates, closes, i_lv, pos_by)
    per_fee, alt_fee = build(dates, closes, i_lv, pos_by, lv_fee=0.005)
    per_2x, alt_2x = build(dates, closes, i_lv, pos_by, switch_fee=2 * FEE)

    out = {
        'inputs': {
            'inputs-clean.json': {'path': os.path.relpath(P_CLEAN, REPO), 'sha256': sha256(P_CLEAN)},
            'l018-inputs.json': {'path': os.path.relpath(P_L018, REPO), 'sha256': sha256(P_L018)},
            'inputs-extra.json': {'path': os.path.relpath(P_EXTRA, REPO), 'sha256': sha256(P_EXTRA)},
            'assembled': {'sha256': sha_assembled, 'bars': len(dates), 'first': dates[0], 'last': dates[-1],
                          'lowvolFirst': dates[i_lv], 'datesWithout000300': missing300}},
        'windows': WINDOWS,
        'crashes': CRASHES,
        'perIndex': per,
        'summary': {w: summarize(per, w) for w in WINDOWS},
        'sensitivity': {'lowvolFee05': {w: summarize(per_fee, w) for w in WINDOWS},
                        'switchCost2x': {w: summarize(per_2x, w) for w in WINDOWS}}}
    with open(os.path.join(HERE, 'results.json'), 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write('\n')

    # ---- 结构以外的并列数字
    def crash_medians(p):
        res = {}
        for w in WINDOWS:
            res[w] = {}
            for cname in p[TARGETS[0]][w]['crash']:
                res[w][cname] = {n: float(np.median([p[c][w]['crash'][cname][n] for c in TARGETS]))
                                 for n in ('R0', 'RLV', 'hold', 'lowvol', 'S')}
                res[w][cname]['rlvMinusR0Median'] = float(np.median(
                    [p[c][w]['crash'][cname]['RLV'] - p[c][w]['crash'][cname]['R0'] for c in TARGETS]))
        return res

    def flags(p):
        res = {}
        for w in WINDOWS:
            res[w] = {}
            for c in TARGETS:
                r = p[c][w]
                d = {'annOk': r['RLV']['annual'] >= r['hold']['annual'] - 1,
                     'sAnnOk': r['RLV']['annual'] >= r['S']['annual'],
                     'sCrashOk': {n: v['RLV'] >= v['S'] for n, v in r['crash'].items()},
                     'rlvMinusR0': {'annual': r['RLV']['annual'] - r['R0']['annual'], 'dd': r['RLV']['dd'] - r['R0']['dd'],
                                    'crash': {n: v['RLV'] - v['R0'] for n, v in r['crash'].items()}}}
                if '2008' in r['crash']:
                    d['crash2008Ok'] = r['crash']['2008']['RLV'] >= 0.7 * r['crash']['2008']['hold']
                res[w][c] = d
        return res

    def medians(p):
        return {w: {n: {m: float(np.median([p[c][w][n][m] for c in TARGETS])) for m in ('annual', 'dd', 'vol')}
                    for n in ('R0', 'RLV', 'hold', 'lowvol', 'S')} for w in WINDOWS}

    # ---- 另几种读法（未取，见 NOTES 第一节）：只给汇总与 H00300 一行，方便定位两实现的差异来自哪条读法
    def alt_reading(**kw):
        p, _ = build(dates, closes, i_lv, pos_by, **kw)
        return {'summary': {w: summarize(p, w) for w in WINDOWS}, 'H00300': p['H00300']}

    j = dates.index('2018-06-18')
    dates_d = dates[:j] + dates[j + 1:]
    closes_d = {c: v[:j] + v[j + 1:] for c, v in closes.items()}
    pos_d = {c: run_rule(dates_d, closes_d[c], bull)[0] for c in TARGETS}
    p_d, _ = build(dates_d, closes_d, i_lv, pos_d)
    alt_readings = {
        'switchOneShot(1-0.002)': alt_reading(one_shot=True),
        'sRebalanceAtPrevMonthEndClose': alt_reading(month_end=True),
        'kAsCloseHoldingDays': alt_reading(k_close_days=True),
        'switchCost2x_withR0Also2x': alt_reading(switch_fee=2 * FEE, r0_fee=2 * FEE),
        'lowvolFee05_notOnS': None,
        'drop2018-06-18': {'summary': {w: summarize(p_d, w) for w in WINDOWS}, 'H00300': p_d['H00300'],
                           'tradeDatesDiffer': {c: pos_d[c] != pos_by[c][:j] + pos_by[c][j + 1:] for c in TARGETS}}}
    del alt_readings['lowvolFee05_notOnS']

    extras = {
        'note': '规定顶层结构以外的并列数字；不参与逐项比对。读法见 NOTES.md。',
        'selfCheckL056': check,
        'calendar': {w: span(dates, *v)[1] - span(dates, *v)[0] + 1 for w, v in WINDOWS.items()},
        'posAtWindowStart': {w: {c: pos_by[c][span(dates, *v)[0]] for c in TARGETS} for w, v in WINDOWS.items()},
        'posAtLowvolStart': {c: pos_by[c][i_lv] for c in TARGETS},
        'trades': {c: {'buys': len(trades[c][0]), 'sells': len(trades[c][1]),
                       'lastBuy': dates[trades[c][0][-1]], 'lastSell': dates[trades[c][1][-1]],
                       'posLast': pos_by[c][-1]} for c in TARGETS},
        'tradeDates': {c: {'buys': [dates[i] for i in trades[c][0]], 'sells': [dates[i] for i in trades[c][1]]} for c in TARGETS},
        'nearTies': {'ratio': ratio_ties,
                     'macd': {c: [dates[i] for i in near[c]] for c in TARGETS}},
        'lastCloses': dict({c: closes[c][-1] for c in sorted(closes)}, **{c: timing[c][dates[-1]] for c in TIMING}),
        'medians': medians(per),
        'crashMedians': crash_medians(per),
        'perIndexFlags': flags(per),
        'altReadings': alt_readings,
        'crashTotalReturn': alt,
        'crashTotalReturnMedians': crash_medians({c: {w: {'crash': alt[c][w]} for w in WINDOWS} for c in TARGETS}),
        'sensitivityPerIndex': {'lowvolFee05': per_fee, 'switchCost2x': per_2x},
        'sensitivityCrashMedians': {'lowvolFee05': crash_medians(per_fee), 'switchCost2x': crash_medians(per_2x)}}
    with open(os.path.join(HERE, 'extras.json'), 'w') as f:
        json.dump(extras, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('self-check vs L-056: max abs diff', check['maxAbsDiff'])
    print(json.dumps(out['summary'], ensure_ascii=False))
    print(json.dumps(out['sensitivity'], ensure_ascii=False))


if __name__ == '__main__':
    main()
