#!/usr/bin/env python3
"""L-072 主实现：按 SPEC.md（冻结提交 37657f75）计算确认候选 C1 / C2、对照与探索网格。

只读 signals.json 与 return-objective-2026-11-28/inputs.json，写 results.json。
用法：python3 docs/research/divergent-late-cycle-2026-11-30/run.py
"""
import hashlib
import json
import math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
RO_PATH = HERE.parent / 'return-objective-2026-11-28' / 'inputs.json'
SIG_PATH = HERE / 'signals.json'
RO = json.loads(RO_PATH.read_text())
SIG = json.loads(SIG_PATH.read_text())

SPREAD = 0.015
COST = 0.001
FIRST, LAST = '1973-03', '2026-10'
SPLIT = '2000-01'
SHARE = RO['equityShare']
TIERS = RO['tierOrder']


def add_month(d, k):
    y, m = map(int, d.split('-'))
    t = y * 12 + (m - 1) + k
    return f'{t // 12:04d}-{t % 12 + 1:02d}'


RET = {d: (r, c) for d, r, c in RO['monthly']['returns']}
PRICE = dict(RO['monthly']['price'])
S = {r['d']: r for r in SIG['rows']}
MONTHS = []
k = FIRST
while k <= LAST:
    MONTHS.append(k)
    k = add_month(k, 1)
assert len(MONTHS) == 644
SIGNAL_MONTHS = [add_month(m, -2) for m in MONTHS]  # 1973-01 … 2026-08


def share(t):
    return SHARE[S[t]['tier']]


def m13(t):
    return min(1.3, 1.3 * share(t))


def down1(t):
    i = TIERS.index(S[t]['tier'])
    return SHARE[TIERS[min(len(TIERS) - 1, i + 1)]]


# ---------------------------------------------------------------- 状态与规则
def all_clear(t, nmax=1):
    s = S[t]
    return bool(s['trendUp']) and s['n'] <= nmax


def brk(t, nmin=3, price='trend'):
    s = S[t]
    conf = (not s['trendUp']) if price == 'trend' else (s['dd12'] <= -0.10)
    return conf and s['n'] >= nmin


def state_c1(t):
    return 'F' if all_clear(t) else '0'


def state_c2(t):
    if all_clear(t):
        return 'F'
    if brk(t):
        return 'X'
    return '0'


def apply_c(state, t, floor=1.0, cut=0.30, base=share):
    b = base(t)
    if state == 'F':
        return max(b, floor)
    if state == 'X':
        return min(b, cut)
    return b


def votes(t):
    s = S[t]
    v = s['n']
    v += 1 if s['heat'] == 'hot' else 0
    v += 1 if (s['realM2'] is not None and s['realM2'] < 0) else 0
    v += 1 if (s['vol'] is not None and s['vol'] >= 0.20) else 0
    v += 1 if (s['gsr6'] is not None and s['gsr6'] >= 0.15) else 0
    v += 1 if (s['netLiq13'] is not None and s['netLiq13'] <= -0.02) else 0
    return v


def e9_mask(base_floor):
    """反向用压力：n ≥ 3 且 dd12 ≤ −10% 的信号月 t → t…t+5 都至少 base_floor。"""
    on = set()
    for t in sorted(S):
        s = S[t]
        if s['n'] >= 3 and s['dd12'] is not None and s['dd12'] <= -0.10:
            for j in range(6):
                on.add(add_month(t, j))
    return on


E9_ON = e9_mask(1.0)


def heat_cool(t):
    p = S.get(add_month(t, -1))
    return p is not None and p['heat'] == 'hot' and S[t]['heat'] != 'hot'


RULES = {
    'hold': lambda t: 1.0,
    'v22': share,
    'M13': m13,
    'T': lambda t: 1.0 if S[t]['trendUp'] else share(t),
    'C1': lambda t: apply_c(state_c1(t), t),
    'C2': lambda t: apply_c(state_c2(t), t),
    # 探索
    'E1a': lambda t: 1.0 if all_clear(t, 0) else share(t),
    'E1b': lambda t: 1.0 if all_clear(t, 2) else share(t),
    'E1c': lambda t: max(share(t), 0.85) if all_clear(t) else share(t),
    'E1d': lambda t: 1.3 if all_clear(t) else m13(t),
    'E2a': lambda t: 1.0 if all_clear(t) else (min(share(t), 0.30) if brk(t, price='dd') else share(t)),
    'E2b': lambda t: 1.0 if all_clear(t) else (min(share(t), 0.30) if brk(t, nmin=2) else share(t)),
    'E2c': lambda t: 1.0 if all_clear(t) else (min(share(t), 0.50) if brk(t) else share(t)),
    'E2d': lambda t: min(share(t), 0.30) if brk(t) else share(t),
    'E3a': lambda t: 1.0 if (S[t]['heat'] == 'hot' and S[t]['trendUp']) else share(t),
    'E3b': lambda t: max(share(t), 0.85) if S[t]['heat'] == 'hot' else share(t),
    'E4': lambda t: min(m13(t), 1.0) if S[t]['heat'] == 'hot' else m13(t),
    'E5a': lambda t: min(share(t), 0.50) if (S[t]['heat'] == 'hot' and S[t]['realM2'] is not None and S[t]['realM2'] < 0) else share(t),
    'E5b': lambda t: min(share(t), 0.50) if (S[t]['heat'] == 'hot' and S[t]['netLiq13'] is not None and S[t]['netLiq13'] <= -0.02) else share(t),
    'E6': lambda t: 0.30 if votes(t) >= 5 else (1.0 if (votes(t) <= 1 and S[t]['trendUp']) else share(t)),
    'E7a': lambda t: down1(t) if (S[t]['posChg3'] is not None and S[t]['posChg3'] <= -25 and S[t]['dd12'] >= -0.05) else share(t),
    'E7b': lambda t: down1(t) if heat_cool(t) else share(t),
    'E8a': lambda t: 0.30 if (S[t]['baa'] >= 0.10 and S[t]['gsr6'] is not None and S[t]['gsr6'] >= 0.10 and not S[t]['trendUp']) else share(t),
    'E8b': lambda t: 1.0 if all_clear(t) else (0.30 if (S[t]['baa'] >= 0.10 and S[t]['gsr6'] is not None and S[t]['gsr6'] >= 0.10 and not S[t]['trendUp']) else share(t)),
    'E9a': lambda t: max(share(t), 1.0) if t in E9_ON else share(t),
    'E9b': lambda t: max(m13(t), 1.3) if t in E9_ON else m13(t),
}
LABELS = {
    'hold': '持有标普', 'v22': '现行 v2.2', 'M13': 'M13（v2.2 × 1.3，参考）', 'T': 'T 只看趋势的地板',
    'C1': 'C1 全清满仓', 'C2': 'C2 全清满仓 + 双确认减仓',
    'E1a': 'I1 全清要求 0 道裂缝', 'E1b': 'I1 全清允许 2 道裂缝', 'E1c': 'I1 地板 85%', 'E1d': 'I1 加杠杆版（M13 底座，全清 1.3 倍）',
    'E2a': 'I2 价格确认改为离高点 ≥ 10%', 'E2b': 'I2 裂缝 ≥ 2', 'E2c': 'I2 减到 50%', 'E2d': 'I2 单独在 v2.2 上（无地板）',
    'E3a': 'I3 偏热且趋势向上 → 满仓', 'E3b': 'I3 偏热时最低 85%', 'E4': 'I4 M13 偏热时去掉杠杆',
    'E5a': 'I5 偏热 + 实际 M2 < 0 → 50%', 'E5b': 'I5 偏热 + 净流动性 ≤ −2% → 50%', 'E6': 'I6 十票计数（≥ 5 防守、≤ 1 满仓）',
    'E7a': 'I7 宽度 3 个月骤降且仍近高点 → 降一档', 'E7b': 'I7 热度刚退 → 降一档',
    'E8a': 'I8 利差 + 金银比 + 破位 → 30%', 'E8b': 'I8 同上放在 C1 底座', 'E9a': 'I9 压力确认后 6 个月满仓', 'E9b': 'I9 M13 底座压力确认后 1.3 倍',
}


# ---------------------------------------------------------------- 月度引擎
def run_monthly(efun, months=MONTHS, lag=2, cost=COST):
    out = []
    prev_drift = None
    for m in months:
        t = add_month(m, -lag)
        if t not in S:  # 晚一个月口径：1973-03 没有 1972-12 的信号，从 1973-04 起算（所有规则同一窗口）
            continue
        e = efun(t)
        r, c = RET[m]
        R = e * r + (1 - e) * c - max(0.0, e - 1) * SPREAD / 12
        cst = 0.0 if prev_drift is None else cost * abs(e - prev_drift)
        Rn = (1 + R) * (1 - cst) - 1
        prev_drift = e * (1 + r) / (1 + R)
        out.append((m, Rn, c, e))
    return out


def stats(rows):
    n = len(rows)
    w, peak, mdd = 1.0, 1.0, 0.0
    for _, R, _, _ in rows:
        w *= 1 + R
        peak = max(peak, w)
        mdd = min(mdd, w / peak - 1)
    ex = [R - c for _, R, c, _ in rows]
    mu = sum(ex) / n
    sd = math.sqrt(sum((x - mu) ** 2 for x in ex) / (n - 1))
    return {'cagr': w ** (12 / n) - 1, 'maxDd': mdd, 'sharpe': mu / sd * math.sqrt(12), 'avgE': sum(e for *_, e in rows) / n, 'months': n}


def split_stats(rows):
    return {
        'full': stats(rows),
        'h1': stats([x for x in rows if x[0] < SPLIT]),
        'h2': stats([x for x in rows if x[0] >= SPLIT]),
    }


# ---------------------------------------------------------------- 日收盘复核
DAILY = RO['daily']['rows']
DAYS_BY_MONTH = {}
for d, px, _ in DAILY:
    DAYS_BY_MONTH.setdefault(d[:7], []).append((d, px))


def run_daily(efun, lag=2):
    start_month = add_month(FIRST, -1)
    last_px = DAYS_BY_MONTH[start_month][-1][1]
    nav = 1.0
    peak, mdd = 1.0, 0.0
    ve = vc = None
    first = True
    n_days = 0
    for m in MONTHS:
        e = efun(add_month(m, -lag))
        if first:
            ve, vc = e * nav, (1 - e) * nav
            first = False
        else:
            tgt = e * nav
            cst = COST * abs(tgt - ve)
            nav -= cst
            ve, vc = e * nav, (1 - e) * nav
        r, c = RET[m]
        div = r - (PRICE[m] / PRICE[add_month(m, -1)] - 1)
        days = DAYS_BY_MONTH[m]
        nk = len(days)
        for d, px in days:
            ve *= px / last_px + div / nk
            vc_before = vc
            vc *= 1 + c / nk
            if vc_before < 0:
                vc -= abs(vc_before) * SPREAD / 12 / nk
            last_px = px
            nav = ve + vc
            peak = max(peak, nav)
            mdd = min(mdd, nav / peak - 1)
            n_days += 1
    from datetime import date
    d0 = date.fromisoformat(DAYS_BY_MONTH[start_month][-1][0])
    d1 = date.fromisoformat(DAYS_BY_MONTH[MONTHS[-1]][-1][0])
    return {'maxDd': mdd, 'nav': nav, 'cagr': nav ** (365.25 / (d1 - d0).days) - 1}


# ---------------------------------------------------------------- 安慰剂与集中度
def cagr_of(efun, lag=2):
    return stats(run_monthly(efun, lag=lag))['cagr']


V22_CAGR = None


def placebo_one(args):
    states, tau, kind = args
    n = len(SIGNAL_MONTHS)
    shifted = {SIGNAL_MONTHS[i]: states[(i - tau) % n] for i in range(n)}
    if kind == 'C':
        f = lambda t: apply_c(shifted[t], t)
    else:
        f = lambda t: (max(share(t), 1.0) if shifted[t] == 'F' else (min(share(t), 0.30) if shifted[t] == 'X' else share(t)))
    return cagr_of(f)


def generic_states(efun):
    """探索规则的「状态」= 与 v2.2 的差异：记录该月的暴露差，平移时把差值加到平移后的 v2.2 上。"""
    return [efun(t) - share(t) for t in SIGNAL_MONTHS]


def placebo_generic_one(args):
    diffs, tau, base = args
    n = len(SIGNAL_MONTHS)
    shifted = {SIGNAL_MONTHS[i]: diffs[(i - tau) % n] for i in range(n)}
    bfun = share if base == 'v22' else m13
    return cagr_of(lambda t: min(1.3, max(0.0, bfun(t) + shifted[t])))


def placebo(states_or_diffs, obs_delta, base_cagr, generic=False, base='v22', pool=None):
    taus = list(range(12, 633))
    if generic:
        args = [(states_or_diffs, tau, base) for tau in taus]
        vals = list(pool.map(placebo_generic_one, args, chunksize=20))
    else:
        args = [(states_or_diffs, tau, 'C') for tau in taus]
        vals = list(pool.map(placebo_one, args, chunksize=20))
    deltas = [v - base_cagr for v in vals]
    ge = sum(1 for d in deltas if d >= obs_delta - 1e-15)
    deltas.sort()
    return {'p': (1 + ge) / (len(taus) + 1), 'n': len(taus), 'median': deltas[len(deltas) // 2], 'q90': deltas[int(0.9 * len(deltas))]}


def episodes(efun, base=share):
    eps, cur = [], None
    for m in MONTHS:
        t = add_month(m, -2)
        diff = abs(efun(t) - base(t)) > 1e-12
        if diff:
            if cur is None:
                cur = [m, m]
            else:
                cur[1] = m
        elif cur is not None:
            eps.append(tuple(cur))
            cur = None
    if cur is not None:
        eps.append(tuple(cur))
    return eps


def concentration(efun, base_cagr, hold_cagr):
    obs = cagr_of(efun) - base_cagr
    rows = []
    for a, b in episodes(efun):
        ta, tb = add_month(a, -2), add_month(b, -2)
        f = (lambda ta=ta, tb=tb: (lambda t: share(t) if ta <= t <= tb else efun(t)))()
        c = cagr_of(f)
        rows.append({'from': a, 'to': b, 'months': (int(b[:4]) - int(a[:4])) * 12 + int(b[5:]) - int(a[5:]) + 1, 'contribution': obs - (c - base_cagr), 'cagrWithout': c})
    rows.sort(key=lambda r: -r['contribution'])
    best = rows[0] if rows else None
    return {
        'episodes': len(rows),
        'top': rows[:5],
        'bottom': sorted(rows, key=lambda r: r['contribution'])[:3],
        'withoutBest': None if best is None else {'cagr': best['cagrWithout'], 'delta': best['cagrWithout'] - base_cagr, 'beatsHold': best['cagrWithout'] > hold_cagr},
    }


# ---------------------------------------------------------------- 下跌段（日收盘，自前高 ≥ 15%）
def drawdown_episodes():
    rows = [(d, px) for d, px, _ in DAILY if '1973-02' <= d[:7] <= LAST]
    out, ath, ath_d, cur = [], -1, None, None
    for d, px in rows:
        if px >= ath:
            if cur:
                cur['recover'] = d
                out.append(cur)
                cur = None
            ath, ath_d = px, d
            continue
        if cur is None and px <= 0.85 * ath:
            cur = {'peak': ath_d, 'trough': d, 'troughPx': px, 'peakPx': ath}
        if cur and px < cur['troughPx']:
            cur['trough'], cur['troughPx'] = d, px
    if cur:
        cur['recover'] = None
        out.append(cur)
    return out


def avg_exposure(efun, a, b):
    ms = [m for m in MONTHS if a[:7] <= m <= b[:7]]
    return sum(efun(add_month(m, -2)) for m in ms) / len(ms) if ms else None


# ---------------------------------------------------------------- 主流程
def main():
    res = {
        'spec': 'docs/research/divergent-late-cycle-2026-11-30/SPEC.md',
        'prereg': '37657f75',
        'ledger': 'L-072',
        'inputs': {
            'returnObjective': hashlib.sha256(RO_PATH.read_bytes()).hexdigest(),
            'signals': hashlib.sha256(SIG_PATH.read_bytes()).hexdigest(),
        },
        'window': [FIRST, LAST],
    }
    runs = {k: run_monthly(f) for k, f in RULES.items()}
    perf = {k: split_stats(v) for k, v in runs.items()}

    # 复现锚点
    m13_nocost = stats(run_monthly(m13, cost=0.0))['cagr']
    anchors = {
        'M13_nocost_cagr': m13_nocost,
        'M13': (perf['M13']['full']['cagr'], perf['M13']['full']['maxDd']),
        'v22': (perf['v22']['full']['cagr'], perf['v22']['full']['maxDd']),
        'hold': (perf['hold']['full']['cagr'], perf['hold']['full']['maxDd']),
    }
    ok = (abs(m13_nocost - 0.116401) < 5e-6 and abs(anchors['M13'][0] - 0.1153) < 5e-5 and abs(anchors['M13'][1] + 0.2597) < 5e-5
          and abs(anchors['v22'][0] - 0.1005) < 5e-5 and abs(anchors['v22'][1] + 0.1999) < 5e-5
          and abs(anchors['hold'][0] - 0.1109) < 5e-5 and abs(anchors['hold'][1] + 0.4895) < 5e-5)
    if not ok:
        raise SystemExit(f'复现失败：{anchors}')
    daily = {k: run_daily(RULES[k]) for k in ['hold', 'v22', 'M13', 'T', 'C1', 'C2']}
    if abs(daily['hold']['maxDd'] + 0.5525) > 5e-5 or abs(daily['M13']['maxDd'] + 0.3696) > 5e-5:
        raise SystemExit(f"日收盘复现失败：{daily['hold']['maxDd']} {daily['M13']['maxDd']}")
    res['reproduction'] = {'anchors': anchors, 'dailyHoldMaxDd': daily['hold']['maxDd'], 'dailyM13MaxDd': daily['M13']['maxDd'], 'ok': True}

    lag3 = {k: split_stats(run_monthly(RULES[k], lag=3)) for k in RULES}
    res['perf'] = perf
    res['lag3'] = lag3
    res['daily'] = daily
    res['labels'] = LABELS

    hold, v22, M13 = perf['hold']['full'], perf['v22']['full'], perf['M13']['full']

    with ProcessPoolExecutor() as pool:
        st1 = [state_c1(t) for t in SIGNAL_MONTHS]
        st2 = [state_c2(t) for t in SIGNAL_MONTHS]
        pl = {
            'C1': placebo(st1, perf['C1']['full']['cagr'] - v22['cagr'], v22['cagr'], pool=pool),
            'C2': placebo(st2, perf['C2']['full']['cagr'] - v22['cagr'], v22['cagr'], pool=pool),
        }
        explore_ids = [k for k in RULES if k.startswith('E')] + ['T']
        for k in explore_ids:
            base = 'M13' if k in ('E1d', 'E4', 'E9b') else 'v22'
            bc = M13['cagr'] if base == 'M13' else v22['cagr']
            pl[k] = placebo(generic_states(RULES[k]), perf[k]['full']['cagr'] - bc, bc, generic=True, base=base, pool=pool)
    # Holm（C1、C2）
    ps = sorted(['C1', 'C2'], key=lambda k: pl[k]['p'])
    run_max = 0
    for i, k in enumerate(ps):
        run_max = max(run_max, min(1.0, (2 - i) * pl[k]['p']))
        pl[k]['holm'] = run_max
    res['placebo'] = pl

    conc = {k: concentration(RULES[k], v22['cagr'], hold['cagr']) for k in ['C1', 'C2', 'T']}
    res['concentration'] = conc

    # 同平均暴露恒定
    kbar = {}
    for k in ['C1', 'C2']:
        K = perf[k]['full']['avgE']
        s = stats(run_monthly(lambda t, K=K: K))
        kbar[k] = {'K': K, **s}
    res['kbar'] = kbar

    # 判定
    gates = {}
    for k in ['C1', 'C2']:
        p, l3 = perf[k], lag3[k]
        g = {}
        g['G1'] = p['full']['cagr'] > hold['cagr'] and p['full']['maxDd'] > hold['maxDd'] and daily[k]['maxDd'] > daily['hold']['maxDd'] and daily[k]['nav'] > daily['hold']['nav']
        g['G2'] = all(p[h]['cagr'] > perf['hold'][h]['cagr'] and p[h]['maxDd'] > perf['hold'][h]['maxDd'] for h in ('h1', 'h2'))
        g['G3'] = all(p[h]['cagr'] > perf['v22'][h]['cagr'] for h in ('full', 'h1', 'h2')) and not (p['full']['cagr'] < M13['cagr'] and p['full']['maxDd'] < M13['maxDd'])
        g['G4'] = p['full']['cagr'] > kbar[k]['cagr'] and p['full']['maxDd'] > kbar[k]['maxDd']
        g['G5'] = l3['full']['cagr'] > lag3['hold']['full']['cagr'] and l3['full']['maxDd'] > lag3['hold']['full']['maxDd'] and l3['full']['cagr'] - lag3['v22']['full']['cagr'] > 0
        g['G6'] = pl[k]['holm'] <= 0.10
        wb = conc[k]['withoutBest']
        g['G7'] = wb is not None and wb['beatsHold'] and wb['delta'] > 0
        if k == 'C1':
            T = perf['T']['full']
            g['G8'] = p['full']['cagr'] >= T['cagr'] or p['full']['maxDd'] - T['maxDd'] >= 0.01
        else:
            c1 = perf['C1']['full']
            g['G8'] = p['full']['cagr'] >= c1['cagr'] or (p['full']['maxDd'] - c1['maxDd'] >= 0.01 and c1['cagr'] - p['full']['cagr'] <= 0.0025)
        if not g['G1']:
            verdict = '不通过'
        elif not all(g[x] for x in ('G2', 'G3', 'G4', 'G5', 'G6', 'G7')):
            verdict = '不通过（字面满足目标但不稳健）'
        elif not g['G8']:
            verdict = '不通过：作用来自趋势，不是预警' if k == 'C1' else '不通过：双确认减仓没有增量'
        else:
            verdict = '历史未证伪'
        gates[k] = {'gates': g, 'verdict': verdict}
    res['gates'] = gates

    # 描述：状态计数、下跌段暴露
    res['stateCounts'] = {
        'C1': {'F': st1.count('F'), 'total': len(st1)},
        'C2': {'F': st2.count('F'), 'X': st2.count('X'), 'total': len(st2)},
        'T': {'F': sum(1 for t in SIGNAL_MONTHS if S[t]['trendUp'])},
    }
    eps = drawdown_episodes()
    res['drawdowns'] = [{
        'peak': e['peak'], 'trough': e['trough'], 'depth': e['troughPx'] / e['peakPx'] - 1,
        'exposure': {k: avg_exposure(RULES[k], e['peak'], e['trough']) for k in ['v22', 'T', 'C1', 'C2', 'M13']},
        'allClearAtPeakSignal': all_clear(add_month(e['peak'][:7], -1)),
    } for e in eps]

    # 描述：趋势向上的月份里，按裂缝数分组的标普 d+2 月收益（月均价含息，年化 = 月均 × 12）
    groups = {'trendUp_n<=1': [], 'trendUp_n>=2': [], 'trendDown_n>=3': [], 'trendDown_n<=2': []}
    for m in MONTHS:
        t = add_month(m, -2)
        s_ = S[t]
        if s_['trendUp']:
            groups['trendUp_n<=1' if s_['n'] <= 1 else 'trendUp_n>=2'].append(RET[m][0])
        else:
            groups['trendDown_n>=3' if s_['n'] >= 3 else 'trendDown_n<=2'].append(RET[m][0])
    res['describe'] = {k: {'months': len(v), 'meanAnnual': sum(v) / len(v) * 12, 'negShare': sum(1 for x in v if x < 0) / len(v)} for k, v in groups.items()}

    res['noCost'] = {k: stats(run_monthly(RULES[k], cost=0.0)) for k in ['hold', 'v22', 'M13', 'T', 'C1', 'C2']}
    res['current'] = [{
        'd': t, 'tier': S[t]['tier'], 'heat': S[t]['heat'], 'n': S[t]['n'], 'cracks': S[t]['c'], 'trendUp': S[t]['trendUp'],
        'C1': state_c1(t), 'C2': state_c2(t), 'eC1': RULES['C1'](t), 'eC2': RULES['C2'](t), 'eV22': share(t), 'eT': RULES['T'](t),
    } for t in ['2026-07', '2026-08', '2026-09', '2026-10']]

    out = HERE / 'results.json'
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1) + '\n')

    # 简表
    def line(k):
        p = perf[k]
        return f"{k:5s} {p['full']['cagr']*100:6.2f}% {p['full']['maxDd']*100:7.2f}% S {p['full']['sharpe']:.3f} E {p['full']['avgE']:.3f} | h1 {p['h1']['cagr']*100:6.2f}% {p['h1']['maxDd']*100:7.2f}% | h2 {p['h2']['cagr']*100:6.2f}% {p['h2']['maxDd']*100:7.2f}% | lag3Δ {(lag3[k]['full']['cagr']-lag3['v22']['full']['cagr'])*100:+.2f} | p {pl.get(k, {}).get('p', float('nan')):.3f}"
    for k in RULES:
        print(line(k))
    print('daily', {k: round(v['maxDd'] * 100, 2) for k, v in daily.items()})
    print(json.dumps(gates, ensure_ascii=False))
    print('kbar', kbar)
    print('conc', json.dumps({k: (v['episodes'], v['top'][:2], v['withoutBest']) for k, v in conc.items()}, ensure_ascii=False))
    print('states', res['stateCounts'])


if __name__ == '__main__':
    main()
