#!/usr/bin/env python3
"""RETURN-OBJECTIVE 2026-11-28：新目标（年化 > 大盘且最大回撤 < 大盘）下的现有规则对照表。

描述性，不是检验：所有数字都在已经用过多次的同一批数据上计算，不是证据。
不改任何策略参数、不新增规则。映射（M13、M13o）由 manager 在计算前写死。

美股（重算）：
- M13  ：v2.2 每月目标股票仓位 × 1.3，上限 1.30；超出 1.0 的部分借款，利率 = 无风险 + 1.5% / 年
- M13o ：只有进攻档（100%）改为 1.30，其余档不变
- v2.2 ：现行宏观攻守（不加杠杆）
- 持有 ：全程持有标普（含息）
- 敏感性：借款利率 = 无风险 + 3% / 年

月度口径（主口径）完全沿用现行回测：信号月 d 的最终档位作用于 d+2 月收益；收益 = 标普月均价涨跌 + 股息率 / 12；
现金 = 3 个月国库券；每月初调回目标仓位；页面主数字不计成本，另报单边 0.1% × 仓位变化（现行成本表第一档）。
记账顺序同 L-049 CLARIFY-2：先计行情、再计利息、执行目标、强平检查（NAV ≤ 0 或暴露 ≥ 2.0）。

日度口径（补充）：用 public/data/macro-posture-daily.json 的逐日最终档位与标普日收盘；股息与现金按当月月度值平摊到当月交易日；
t 收盘产生指令、t+1 收盘执行（CLARIFY-2 第 1 节）；指令在目标仓位变化或实际暴露偏离目标超过 ±0.05 时产生（偏离带取自 CLARIFY-2 第 3 节）；
这个执行规则是本文为日度补充口径自定的，不是现行规则。

A 股（只摘录，不重算）：L-053、L-056、L-004（ETF 择时影子规则的历史部分）。

用法：python3 docs/research/return-objective-2026-11-28/run.py   → results.json、tables.md
"""
import json
import math
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
INP = json.loads((HERE / 'inputs.json').read_text())

SPREAD_MAIN = 0.015
SPREAD_HIGH = 0.03
COST = 0.001          # 现行成本表第一档：单边 0.1% × 仓位变化
LIQ_EXPOSURE = 2.0
BAND = 0.05           # 日度补充口径的偏离带
LEVERED = 1.005       # 统计「杠杆期」的暴露阈值

SHARE = INP['equityShare']
ORDER = INP['tierOrder']

STRATEGIES = {
    'M13': lambda tier: min(SHARE[tier] * 1.3, 1.3),
    'M13o': lambda tier: 1.3 if tier == 'offense' else SHARE[tier],
    'v22': lambda tier: SHARE[tier],
    'buyhold': lambda tier: 1.0,
}
LABELS = {
    'M13': 'M13（v2.2 × 1.3，上限 1.30）',
    'M13o': 'M13o（仅进攻档 1.30）',
    'v22': '现行 v2.2（不加杠杆）',
    'buyhold': '持有标普（含息）',
}


def add_month(d, k):
    y, m = map(int, d.split('-'))
    m += k
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return f'{y:04d}-{m:02d}'


# ---------------------------------------------------------------- 月度
def monthly_rows():
    ret = {d: (s, c) for d, s, c in INP['monthly']['returns']}
    rows = []
    for d_sig, tier in INP['monthly']['timeline']:
        d = add_month(d_sig, INP['executionLagMonths'])
        if d in ret and ret[d][1] is not None:
            rows.append({'d': d, 'r': ret[d][0], 'c': ret[d][1], 'tier': tier})
    for a, b in zip(rows, rows[1:]):
        assert add_month(a['d'], 1) == b['d'], '月度序列缺月'
    return rows


def sim_monthly(rows, wfun, spread, cost):
    out = []
    prev_e = None
    nav = 1.0
    liquidated = None
    for row in rows:
        e = 0.0 if liquidated else wfun(row['tier'])
        turnover = 0.0 if prev_e is None else abs(e - prev_e)
        r, c = row['r'], row['c']
        borrow = max(e - 1.0, 0.0)
        fin = borrow * (c + spread / 12)                 # 融资成本（占月初净值）
        fin_spread = borrow * spread / 12
        rp = e * r + (1.0 - e) * c - borrow * spread / 12 - cost * turnover
        end_exposure = e * (1 + r) / (1 + rp) if 1 + rp > 0 else math.inf
        nav *= 1 + rp
        if not liquidated and (nav <= 0 or end_exposure >= LIQ_EXPOSURE):
            liquidated = row['d']
            nav = max(nav, 0.0)
        out.append({'d': row['d'], 'rp': rp, 'c': c, 'e': e, 'fin': fin, 'finSpread': fin_spread, 'turnover': turnover})
        prev_e = e
    return out, liquidated


def longest_underwater(wealth, stamps):
    """wealth[0] 是基点；返回最长「从前高到回到前高」的期数与起止，以及是否到期末仍未回到前高。"""
    peak, peak_i = wealth[0], 0
    best = {'periods': 0, 'from': None, 'to': None, 'recovered': True}
    for i in range(1, len(wealth)):
        if wealth[i] >= peak:
            if i - peak_i > best['periods'] and i - peak_i > 1:
                best = {'periods': i - peak_i, 'from': stamps[peak_i], 'to': stamps[i], 'recovered': True}
            peak, peak_i = wealth[i], i
    tail = len(wealth) - 1 - peak_i
    if tail > best['periods'] and wealth[-1] < peak:
        best = {'periods': tail, 'from': stamps[peak_i], 'to': stamps[-1], 'recovered': False}
    return best


def stats(series, per_year, stamps_base, years=None):
    n = len(series)
    rp = [s['rp'] for s in series]
    wealth = [1.0]
    for r in rp:
        wealth.append(wealth[-1] * (1 + r))
    years = years if years is not None else n / per_year
    total = wealth[-1] - 1
    cagr = (wealth[-1]) ** (1 / years) - 1 if wealth[-1] > 0 else -1.0
    peak, mdd = 1.0, 0.0
    for w in wealth:
        peak = max(peak, w)
        mdd = min(mdd, w / peak - 1)
    ex = [s['rp'] - s['c'] for s in series]
    mean = sum(ex) / n
    sd = math.sqrt(sum((x - mean) ** 2 for x in ex) / (n - 1)) if n > 1 else 0.0
    mr = sum(rp) / n
    vol = math.sqrt(sum((x - mr) ** 2 for x in rp) / (n - 1) * per_year) if n > 1 else 0.0
    lev = [s['e'] for s in series if s['e'] > LEVERED]   # 成本从现金扣除会让 1.0 档出现极小负现金，用 1.005 作阈值
    under = longest_underwater(wealth, [stamps_base] + [s['d'] for s in series])
    fin_total = sum(s['fin'] for s in series)
    return {
        'periods': n, 'years': years, 'totalReturn': total, 'cagr': cagr, 'maxDd': mdd, 'vol': vol,
        'sharpe': math.sqrt(per_year) * mean / sd if sd else 0.0,
        'longestUnderwater': under,
        'avgExposure': sum(s['e'] for s in series) / n,
        'leveredShare': len(lev) / n,
        'avgExposureWhenLevered': sum(lev) / len(lev) if lev else None,
        'financingCostSum': fin_total,                       # 各期融资成本占当期期初净值之和
        'financingCostPerYear': fin_total / years,
        'financingSpreadSum': sum(s['finSpread'] for s in series),
        'turnoverPerYear': sum(s['turnover'] for s in series) / years,
    }


M_PERIODS = {
    'full': ('全期', None, None),
    '1973_1999': ('1973–1999', None, '1999-12'),
    '2000_2026': ('2000–2026', '2000-01', None),
    '2008': ('2008', '2008-01', '2008-12'),
    '2020': ('2020', '2020-01', '2020-12'),
    '2022': ('2022', '2022-01', '2022-12'),
}


def diff_vs_buyhold(spread, cost):
    """月度：各规则减持有标普的月收益差（描述用：年化均值、年化跟踪误差、t 值 = 均值 ÷ 标准误）。"""
    rows = monthly_rows()
    bh, _ = sim_monthly(rows, STRATEGIES['buyhold'], spread, cost)
    out = {}
    for key in ('M13', 'M13o', 'v22'):
        sim, _ = sim_monthly(rows, STRATEGIES[key], spread, cost)
        out[key] = {}
        for pid, (_, a, b) in M_PERIODS.items():
            dd = [x['rp'] - y['rp'] for x, y in zip(sim, bh) if (a is None or x['d'] >= a) and (b is None or x['d'] <= b)]
            n = len(dd)
            mean = sum(dd) / n
            sd = math.sqrt(sum((v - mean) ** 2 for v in dd) / (n - 1))
            out[key][pid] = {'months': n, 'meanDiffAnnual': mean * 12, 'trackingError': sd * math.sqrt(12), 't': mean / sd * math.sqrt(n)}
    return out


def monthly_block(spread, cost):
    rows = monthly_rows()
    res = {}
    for key, wfun in STRATEGIES.items():
        sim, liq = sim_monthly(rows, wfun, spread, cost)
        per = {}
        for pid, (_, a, b) in M_PERIODS.items():
            idx = [i for i, s in enumerate(sim) if (a is None or s['d'] >= a) and (b is None or s['d'] <= b)]
            part = sim[idx[0]: idx[-1] + 1]
            base = add_month(part[0]['d'], -1)
            per[pid] = stats(part, 12, base)
        res[key] = {'liquidated': liq, 'periods': per}
    return rows, res


# ---------------------------------------------------------------- 日度
def daily_inputs():
    ret = {d: (s, c) for d, s, c in INP['monthly']['returns']}
    price = dict(INP['monthly']['price'])
    div_m, cash_m = {}, {}
    for d, (s, c) in ret.items():
        prev = add_month(d, -1)
        if d in price and prev in price and c is not None:
            div_m[d] = s - (price[d] / price[prev] - 1)
            cash_m[d] = c
    rows = INP['daily']['rows']
    days_in = {}
    for d, _, _ in rows:
        days_in[d[:7]] = days_in.get(d[:7], 0) + 1
    last_known = max(cash_m)
    carried = sorted({d[:7] for d, _, _ in rows if d[:7] not in cash_m})
    out = []
    for i, (d, close, code) in enumerate(rows):
        m = d[:7]
        key = m if m in cash_m else last_known
        n = days_in[m]
        out.append({'d': d, 'close': close, 'tier': ORDER[code], 'div': div_m[key] / n, 'c': cash_m[key] / n, 'n': n})
    return out, carried


def sim_daily(days, wfun, spread, cost, band=BAND):
    tgt = wfun(days[0]['tier'])
    S, C = tgt, 1.0 - tgt
    nav_prev = 1.0
    pending = None
    liquidated = None
    out = []
    for t in range(1, len(days)):
        day, prev = days[t], days[t - 1]
        r = day['close'] / prev['close'] - 1 + day['div']
        S *= 1 + r
        fin = fin_spread = 0.0
        if C >= 0:
            C *= 1 + day['c']
        else:
            rate = day['c'] + spread / 12 / day['n']
            fin = -C * rate / nav_prev
            fin_spread = -C * (spread / 12 / day['n']) / nav_prev
            C *= 1 + rate
        nav = S + C
        turnover = 0.0
        if pending is not None and not liquidated:
            new_s = pending * nav
            trade = abs(new_s - S)
            C -= (new_s - S) + cost * trade
            S = new_s
            turnover = trade / nav
            nav = S + C
            pending = None
        if not liquidated and (nav <= 0 or (nav > 0 and S / nav >= LIQ_EXPOSURE)):
            liquidated = day['d']
            C = nav - cost * abs(S)
            S = 0.0
            nav = S + C
        e = S / nav if nav > 0 else 0.0
        rp = nav / nav_prev - 1
        out.append({'d': day['d'], 'rp': rp, 'c': day['c'], 'e': e, 'fin': fin, 'finSpread': fin_spread, 'turnover': turnover})
        nav_prev = nav
        new_tgt = 0.0 if liquidated else wfun(day['tier'])
        if not liquidated and (new_tgt != tgt or abs(e - new_tgt) > band):
            pending = new_tgt
        tgt = new_tgt
    return out, liquidated


D_PERIODS = {
    'full': ('全期', None, None),
    '1973_1999': ('1973–1999', None, '1999-12-31'),
    '2000_2026': ('2000–2026', '2000-01-01', None),
    '2008': ('2008', '2008-01-01', '2008-12-31'),
    '2020': ('2020', '2020-01-01', '2020-12-31'),
    '2022': ('2022', '2022-01-01', '2022-12-31'),
}


def ymd(s):
    return date(int(s[:4]), int(s[5:7]), int(s[8:10]))


def daily_block(days, spread, cost):
    res = {}
    for key, wfun in STRATEGIES.items():
        sim, liq = sim_daily(days, wfun, spread, cost)
        per = {}
        for pid, (_, a, b) in D_PERIODS.items():
            idx = [i for i, s in enumerate(sim) if (a is None or s['d'] >= a) and (b is None or s['d'] <= b)]
            part = sim[idx[0]: idx[-1] + 1]
            base = days[0]['d'] if idx[0] == 0 else sim[idx[0] - 1]['d']
            years = (ymd(part[-1]['d']) - ymd(base)).days / 365.25
            st = stats(part, len(part) / years, base, years)
            st['longestUnderwater']['calendarDays'] = (
                (ymd(st['longestUnderwater']['to']) - ymd(st['longestUnderwater']['from'])).days
                if st['longestUnderwater']['from'] else 0)
            per[pid] = st
        res[key] = {'liquidated': liq, 'periods': per}
    return res


def judge(block):
    """每个时期、每个策略：年化 > 持有标普 且 最大回撤更浅？"""
    for key, v in block.items():
        for pid, st in v['periods'].items():
            bh = block['buyhold']['periods'][pid]
            st['beatsReturn'] = st['cagr'] > bh['cagr']
            st['shallowerDd'] = st['maxDd'] > bh['maxDd']
            st['meetsObjective'] = st['beatsReturn'] and st['shallowerDd'] if key != 'buyhold' else None
    return block


# ---------------------------------------------------------------- 复现核对
def reproduce_check(gross):
    page = {v['id']: v for v in INP['pageVariants']}
    v22 = gross['v22']['periods']['full']
    bh = gross['buyhold']['periods']['full']
    checks = {
        'v22CagrVsPage': [v22['cagr'], page['full']['cagr']],
        'v22MaxDdVsPage': [v22['maxDd'], page['full']['maxDd']],
        'v22SharpeVsPage': [v22['sharpe'], page['full']['sharpe']],
        'buyholdCagrVsPage': [bh['cagr'], page['buyhold']['cagr']],
        'buyholdMaxDdVsPage': [bh['maxDd'], page['buyhold']['maxDd']],
    }
    assert abs(v22['cagr'] - page['full']['cagr']) < 1e-12, checks
    assert abs(bh['cagr'] - page['buyhold']['cagr']) < 1e-12, checks
    assert abs(v22['maxDd'] - page['full']['maxDd']) < 5e-5, checks
    assert abs(v22['sharpe'] - page['full']['sharpe']) < 5e-3, checks
    return checks


# ---------------------------------------------------------------- A 股摘录
def read(p):
    return json.loads((ROOT / p).read_text())


def cn_block():
    l053 = read('docs/research/lowvol-core-cn-2026-11-28/results.json')
    l056 = read('docs/research/etf-timing-confirm-2005-2026-11-28/results.json')
    etf = read('public/data/etf-timing.json')['research']

    def l053_row(win, cand, label, rng, seen):
        x = (l053['halves'][win] if win in ('W1a', 'W1b') else l053['explore'][win] if win == 'E1' else l053[win])[cand]
        return {'study': 'L-053', 'rule': label, 'window': rng, 'ann': x['ann']['S'], 'maxDd': x['mdd']['S'],
                'benchAnn': x['ann']['B'], 'benchMaxDd': x['mdd']['B'], 'bench': '沪深 300 全收益（H00300，扣 0.20% 年费、5% 红利税口径）',
                'meets': x['ann']['S'] > x['ann']['B'] and x['mdd']['S'] > x['mdd']['B'], 'dataSeen': seen}

    seen_w1 = '已看过：L-053 主窗口（2026-11-28 首次做组合比较，基准腿与 L-057 重叠）'
    rows053 = []
    for win, rng in [('W1', '2014-01-02 至 2023-10-31'), ('W1a', '2014-01-02 至 2018-12-28'), ('W1b', '2019-01-02 至 2023-10-31'),
                     ('E1', '2006-01-05 至 2013-12-18（回填段，只描述）')]:
        for cand, label in [('C1', 'C1 股票部分 100% 换成红利低波全收益'), ('C2', 'C2 70% 沪深 300 + 30% 红利低波')]:
            seen = seen_w1 if win.startswith('W1') else '已看过：L-053 探索 E1；与 L-056 在 2006–2010 重叠'
            rows053.append(l053_row(win, cand, label, rng, seen))

    # L-056：15 个指数 2005-07-06 至 2010-12-31
    per = l056['main']['perIndex']
    h300_hold = per['H00300']['W']['hold']
    rows056 = []
    for code, v in per.items():
        w = v['W']
        rows056.append({'code': code, 'ruleAnn': w['rule']['annual'], 'ruleDd': w['rule']['dd'], 'holdAnn': w['hold']['annual'],
                        'holdDd': w['hold']['dd'], 'mAnn': w['M']['annual'], 'mDd': w['M']['dd'], 'k': v['k'],
                        'meetsVsOwnHold': w['rule']['annual'] > w['hold']['annual'] and w['rule']['dd'] > w['hold']['dd'],
                        'meetsVsH00300': w['rule']['annual'] > h300_hold['annual'] and w['rule']['dd'] > h300_hold['dd']})
    s056 = {
        'window': '2005-07-06 至 2010-12-31', 'n': len(rows056),
        'meetsVsOwnHold': sum(r['meetsVsOwnHold'] for r in rows056),
        'meetsVsH00300': sum(r['meetsVsH00300'] for r in rows056),
        'medianRuleAnn': sorted(r['ruleAnn'] for r in rows056)[7], 'medianHoldAnn': sorted(r['holdAnn'] for r in rows056)[7],
        'medianRuleDd': sorted(r['ruleDd'] for r in rows056)[7], 'medianHoldDd': sorted(r['holdDd'] for r in rows056)[7],
        'H00300': rows056[[r['code'] for r in rows056].index('H00300')],
        'dataSeen': '已用：L-056 确认检验（2026-11-28 首次计算，一次性）；11/15 指数为回填、择时分母 52% 回填',
        'note': '现金记 0；单边 0.1%；平均仓位 33–41%',
    }

    # L-004：影子规则历史部分（2011-01 起，etf-timing.json research，截至 2026-11-11）
    rows004 = []
    for x in etf['results']:
        out = {'code': x['code'], 'name': x['name'], 'end': x['end']}
        for wname in ('全期 2011-01 起', '2011—2018（规则未见过）', '2019 起（规则设计期）'):
            w = x['windows'][wname]
            out[wname] = {k: {'ann': w[k]['annual'], 'dd': w[k]['dd']} for k in ('hold', 'hs', 'cyb')}
        rows004.append(out)
    h300 = next(r for r in rows004 if r['code'] == 'H00300')
    s004 = {}
    for wname in ('全期 2011-01 起', '2011—2018（规则未见过）', '2019 起（规则设计期）'):
        hb = h300[wname]['hold']
        s004[wname] = {}
        for k in ('hs', 'cyb'):
            s004[wname][k] = {
                'meetsVsOwnHold': sum(r[wname][k]['ann'] > r[wname]['hold']['ann'] and r[wname][k]['dd'] > r[wname]['hold']['dd'] for r in rows004),
                'meetsVsH00300': sum(r[wname][k]['ann'] > hb['ann'] and r[wname][k]['dd'] > hb['dd'] for r in rows004),
                'medianAnn': sorted(r[wname][k]['ann'] for r in rows004)[7],
                'medianDd': sorted(r[wname][k]['dd'] for r in rows004)[7],
            }
        s004[wname]['hold'] = {'medianAnn': sorted(r[wname]['hold']['ann'] for r in rows004)[7],
                               'medianDd': sorted(r[wname]['hold']['dd'] for r in rows004)[7], 'H00300': hb}
    return {
        'L053': {'rows': rows053, 'level': 'C1、C2 预注册等级「不稳定」，按用户要求归「不通过」（未达 G1 / G2 降波动门槛）'},
        'L056': {'summary': s056, 'perIndex': rows056, 'level': '部分确认；页面按用户要求显示「不通过」'},
        'L004': {'summary': s004, 'perIndex': rows004, 'end': h300['end'],
                 'dataSeen': '已用多次：L-003、L-004、L-018 等；2019 年起为规则设计期（样本内）',
                 'level': '部分通过（L-004：回撤 14/15、年化 9/15，对各自持有）；影子运行中，未纳入仓位'},
    }


# ---------------------------------------------------------------- 主程序
def main():
    rows, gross = monthly_block(SPREAD_MAIN, 0.0)
    checks = reproduce_check(gross)
    _, cost = monthly_block(SPREAD_MAIN, COST)
    _, high = monthly_block(SPREAD_HIGH, 0.0)
    _, high_cost = monthly_block(SPREAD_HIGH, COST)
    days, carried = daily_inputs()
    d_gross = daily_block(days, SPREAD_MAIN, 0.0)
    d_cost = daily_block(days, SPREAD_MAIN, COST)
    d_high = daily_block(days, SPREAD_HIGH, 0.0)
    results = {
        'meta': {
            'study': 'RETURN-OBJECTIVE-2026-11-28',
            'nature': '描述性对照表，不是检验；同一批已用数据上的描述，不是证据',
            'generatedBy': 'docs/research/return-objective-2026-11-28/run.py',
            'inputs': 'inputs.json（build_inputs.py 冻结）',
            'inputSources': INP['sources'],
            'macroGeneratedAt': INP['macroGeneratedAt'],
            'ruleVersion': INP['ruleVersion'],
            'mapping': {
                'M13': {t: STRATEGIES['M13'](t) for t in ORDER},
                'M13o': {t: STRATEGIES['M13o'](t) for t in ORDER},
                'v22': {t: STRATEGIES['v22'](t) for t in ORDER},
            },
            'spreadMain': SPREAD_MAIN, 'spreadSensitivity': SPREAD_HIGH, 'costSensitivity': COST,
            'liquidation': 'NAV ≤ 0 或暴露 ≥ 2.0',
            'monthly': {'from': rows[0]['d'], 'to': rows[-1]['d'], 'months': len(rows),
                        'convention': '现行回测：信号月 d → d+2 月收益；标普月均价涨跌 + 股息率 / 12；3 个月国库券现金；月初调回目标'},
            'daily': {'from': days[0]['d'], 'to': days[-1]['d'], 'days': len(days), 'band': BAND,
                      'carriedMonths': carried,
                      'convention': 't 收盘信号、t+1 收盘执行；目标变化或暴露偏离 ±0.05 时下单；股息与现金按当月月度值平摊'},
            'reproduceCheck': checks,
        },
        'us': {
            'monthlyDiffVsBuyhold': diff_vs_buyhold(SPREAD_MAIN, 0.0),
            'monthly': {'gross': judge(gross), 'cost0.1%': judge(cost), 'spread3%': judge(high), 'spread3%_cost0.1%': judge(high_cost)},
            'daily': {'gross': judge(d_gross), 'cost0.1%': judge(d_cost), 'spread3%': judge(d_high)},
        },
        'cn': cn_block(),
    }
    (HERE / 'results.json').write_text(json.dumps(results, ensure_ascii=False, indent=1) + '\n')
    (HERE / 'tables.md').write_text(tables(results))
    print('results.json / tables.md written; reproduce check', checks)


# ---------------------------------------------------------------- 表格（供 RETURN-OBJECTIVE-2026-11-28.md 引用）
def pct(x, d=2):
    return '—' if x is None else f'{x * 100:.{d}f}%'


def under_text(u, unit):
    if not u['from']:
        return '无'
    s = f"{u['periods']} {unit}（{u['from']}→{u['to']}）"
    return s + ('' if u['recovered'] else '，未回到前高')


def us_table(block, unit, periods, names):
    head = '| 时期 | 规则 | 年化 | 最大回撤 | 夏普 | 最长回撤恢复 | 平均暴露 | 杠杆期占比 | 融资成本合计（年均） | 年化 > 标普且回撤更浅 |\n|---|---|---:|---:|---:|---|---:|---:|---:|---|\n'
    lines = []
    for pid, label in periods.items():
        for key in names:
            st = block[key]['periods'][pid]
            meets = '—（基准）' if key == 'buyhold' else ('是' if st['meetsObjective'] else '否') + f"（年化{'高' if st['beatsReturn'] else '低'}、回撤{'浅' if st['shallowerDd'] else '深'}）"
            fin = '—' if key in ('v22', 'buyhold') and st['financingCostSum'] < 1e-4 else f"{pct(st['financingCostSum'])}（{pct(st['financingCostPerYear'])}/年）"
            lines.append(f"| {label} | {LABELS[key]} | {pct(st['cagr'])} | {pct(st['maxDd'])} | {st['sharpe']:.2f} | {under_text(st['longestUnderwater'], unit)} | "
                         f"{st['avgExposure']:.3f} | {pct(st['leveredShare'], 1)} | {fin} | {meets} |")
    return head + '\n'.join(lines) + '\n'


def tables(res):
    us = res['us']
    periods = {pid: v[0] for pid, v in M_PERIODS.items()}
    names = ['M13', 'M13o', 'v22', 'buyhold']
    out = ['<!-- 由 run.py 生成，勿手改 -->\n', '## 美股 · 月度主口径（借款 RF + 1.5%，不计成本）\n', us_table(us['monthly']['gross'], '个月', periods, names)]
    out.append('\n## 美股 · 月度 · 借款 RF + 3%（敏感性，不计成本）\n')
    out.append(us_table(us['monthly']['spread3%'], '个月', periods, ['M13', 'M13o', 'buyhold']))
    out.append('\n## 美股 · 月度 · 单边 0.1% 成本（RF + 1.5%）\n')
    out.append(us_table(us['monthly']['cost0.1%'], '个月', periods, names))
    out.append('\n## 美股 · 日度补充口径（借款 RF + 1.5%，不计成本）\n')
    out.append(us_table(us['daily']['gross'], '个交易日', periods, names))
    out.append('\n## 美股 · 日度 · 借款 RF + 3%（不计成本）\n')
    out.append(us_table(us['daily']['spread3%'], '个交易日', periods, ['M13', 'M13o', 'buyhold']))
    out.append('\n## 美股 · 日度 · 单边 0.1% 成本（RF + 1.5%）\n')
    out.append(us_table(us['daily']['cost0.1%'], '个交易日', periods, names))
    cn = res['cn']
    out.append('\n## A 股 · L-053（摘录）\n| 窗口 | 规则 | 年化 | 最大回撤 | 沪深 300 全收益 年化 | 回撤 | 满足 |\n|---|---|---:|---:|---:|---:|---|\n')
    for r in cn['L053']['rows']:
        out.append(f"| {r['window']} | {r['rule']} | {r['ann']:.2f}% | {r['maxDd']:.2f}% | {r['benchAnn']:.2f}% | {r['benchMaxDd']:.2f}% | {'是' if r['meets'] else '否'} |\n")
    s = cn['L056']['summary']
    h = s['H00300']
    out.append(f"\n## A 股 · L-056（摘录，{s['window']}）\n- H00300：规则 {h['ruleAnn']:.2f}% / {h['ruleDd']:.2f}%，持有 {h['holdAnn']:.2f}% / {h['holdDd']:.2f}%，同仓位静态 {h['mAnn']:.2f}% / {h['mDd']:.2f}%\n")
    out.append(f"- 15 指数中满足（对各自持有）{s['meetsVsOwnHold']}/15，对 H00300 持有 {s['meetsVsH00300']}/15；中位 规则 {s['medianRuleAnn']:.2f}% / {s['medianRuleDd']:.2f}%，持有 {s['medianHoldAnn']:.2f}% / {s['medianHoldDd']:.2f}%\n")
    out.append('\n## A 股 · L-004 影子规则历史部分（摘录）\n| 窗口 | 规则 | 15 指数中满足（对各自持有） | 对 H00300 持有 | 规则中位 年化 / 回撤 | 持有中位 年化 / 回撤 | H00300 持有 |\n|---|---|---:|---:|---|---|---|\n')
    for wname, v in cn['L004']['summary'].items():
        hb = v['hold']['H00300']
        for k, lab in (('hs', '沪深 300 择时 + 金叉'), ('cyb', '创业板择时 + 金叉')):
            x = v[k]
            out.append(f"| {wname} | {lab} | {x['meetsVsOwnHold']}/15 | {x['meetsVsH00300']}/15 | {x['medianAnn']:.2f}% / {x['medianDd']:.2f}% | "
                       f"{v['hold']['medianAnn']:.2f}% / {v['hold']['medianDd']:.2f}% | {hb['ann']:.2f}% / {hb['dd']:.2f}% |\n")
    return ''.join(out)


if __name__ == '__main__':
    main()
