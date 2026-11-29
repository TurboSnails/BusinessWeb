#!/usr/bin/env python3
"""L-074 主实现：严格按冻结的 SPEC.md（提交 f7002525）计算。自包含，不导入其他脚本。

输入（开头核对 SHA-256）：
- docs/research/return-objective-2026-11-28/inputs.json
- docs/research/gsr-vix-bottom-2026-11-29/inputs.json
- 本目录 inputs.json
输出：本目录 results.json；页面数据 src/features/strategy-lab/data/divergent-vol.json。
用法：python3 -I docs/research/divergent-vol-2026-11-30/run.py
"""
import datetime as dt
import hashlib
import json
import math
from bisect import bisect_right
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
P_RO = ROOT / 'docs/research/return-objective-2026-11-28/inputs.json'
P_G = ROOT / 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json'
P_N = HERE / 'inputs.json'
SHA = {
    P_RO: '1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38',
    P_G: 'a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215',
    P_N: '8150e35b8c0e9aa59a1a812b70de1f51e043c17041b71ec8feb90b7dd9f3fe26',
}
for p, h in SHA.items():
    got = hashlib.sha256(p.read_bytes()).hexdigest()
    assert got == h, f'{p} SHA-256 不符：{got}'
RO = json.loads(P_RO.read_text())
G = json.loads(P_G.read_text())
NI = json.loads(P_N.read_text())

COST = 0.001
SPREAD, SPREAD_STRESS = 0.015, 0.030
SILVER_FEE, EQ_FEE = 0.005, 0.002
MAIN0, MAIN1 = '1973-03', '2026-10'
ASSETS = ('s', 'n', 'x', 'r')  # 标普、纳指、白银、罗素 2000


# ---------------- 月份工具 ----------------
def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


def mrange(a, b):
    out, m = [], a
    while m <= b:
        out.append(m)
        m = madd(m, 1)
    return out


MAIN = mrange(MAIN0, MAIN1)
N = len(MAIN)
assert N == 644
MAINSET = set(MAIN)


def runs(win, months=MAIN):
    out = []
    for m in months:
        if m in win:
            if out and out[-1][-1] == madd(m, -1):
                out[-1].append(m)
            else:
                out.append([m])
    return out


def windows(sig_months, lo=2, hi=7):
    return {madd(s, k) for s in sig_months for k in range(lo, hi + 1)} & MAINSET


# ---------------- 日度读数 ----------------
spx = G['daily']['spx']
dates = [d for d, _ in spx]
closes = [c for _, c in spx]
logs = [0.0] + [math.log(closes[j] / closes[j - 1]) for j in range(1, len(spx))]


def realized(i, n):
    w = logs[i - n + 1:i + 1]
    mu = sum(w) / n
    return math.sqrt(sum((x - mu) ** 2 for x in w) / (n - 1)) * math.sqrt(252) * 100


sig20 = [None] * len(spx)
sig60 = [None] * len(spx)
for i in range(20, len(spx)):
    sig20[i] = realized(i, 20)
    if i >= 60:
        sig60[i] = realized(i, 60)
by_m = defaultdict(list)  # 月 → [(日序号)]
for i, d in enumerate(dates):
    by_m[d[:7]].append(i)
months_all = sorted(by_m)
rv = {m: sum(sig20[i] for i in by_m[m] if sig20[i] is not None) / max(1, sum(1 for i in by_m[m] if sig20[i] is not None))
      for m in months_all if any(sig20[i] is not None for i in by_m[m])}
rv_months = sorted(rv)
pRV = {}
for k, m in enumerate(rv_months):
    w = [rv[x] for x in rv_months[max(0, k - 119):k + 1]]
    if len(w) >= 60:
        pRV[m] = sum(v <= rv[m] for v in w) / len(w)
dd_day = []
for i in range(len(spx)):
    dd_day.append(closes[i] / max(closes[max(0, i - 251):i + 1]) - 1)
dd_min_m = {m: min(dd_day[i] for i in by_m[m]) for m in months_all}
mclose = {m: closes[by_m[m][-1]] for m in months_all}


def panic(m, th=0.90):
    return any(pRV.get(madd(m, -k), 0) >= th for k in range(6))


def deep(m, th=-0.15):
    return any(dd_min_m.get(madd(m, -k), 0) <= th for k in range(6))


def fade(m, X=0.40):
    pk = max(sig20[i] for k in range(6) for i in by_m.get(madd(m, -k), []) if sig20[i] is not None)
    return sig20[by_m[m][-1]] <= (1 - X) * pk


def trend(m):
    i = months_all.index(m)
    return mclose[m] >= sum(mclose[x] for x in months_all[i - 9:i + 1]) / 10


def sig(fn):
    return [m for m in MAIN if fn(m)]


SIG_S = sig(lambda m: panic(m) and deep(m) and fade(m) and trend(m))
WIN_S = windows(SIG_S)

# ---------------- 月度收益 ----------------
r_m = {m: r for m, r, c in RO['monthly']['returns']}
c_m = {m: c for m, r, c in RO['monthly']['returns']}
avgP = dict(RO['monthly']['price'])
tier = dict(RO['monthly']['timeline'])
share = RO['equityShare']
wb = {m: (g, s) for m, g, s in G['monthly']['wb']}


def monthly_avg(rows):
    acc = defaultdict(list)
    for d, v in rows:
        acc[d[:7]].append(v)
    return {m: sum(v) / len(v) for m, v in acc.items()}


ixic_avg = monthly_avg(NI['daily']['ixic'])
rut_avg = monthly_avg(NI['daily']['rut'])
n_raw = {m: ixic_avg[m] / ixic_avg[madd(m, -1)] - 1 for m in ixic_avg if madd(m, -1) in ixic_avg}
rut_raw = {m: rut_avg[m] / rut_avg[madd(m, -1)] - 1 for m in rut_avg if madd(m, -1) in rut_avg}
x_raw = {m: wb[m][1] / wb[madd(m, -1)][1] - 1 for m in wb if madd(m, -1) in wb}
ASSET_RET = {
    's': lambda m: r_m[m],
    'n': lambda m: n_raw[m] - EQ_FEE / 12,
    'x': lambda m: x_raw[m] - SILVER_FEE / 12,
    'r': lambda m: rut_raw[m] - EQ_FEE / 12,
}


def v22(m):
    return share[tier[madd(m, -2)]]


def m13(m):
    return min(1.30, 1.30 * v22(m))


def E(**kw):
    return {a: kw.get(a, 0.0) for a in ASSETS}


def overlay(win, inside, base=v22, months=MAIN):
    """窗口内用 inside（dict 或 月→dict 的函数），窗口外 base(m) 倍标普。"""
    out = {}
    for m in months:
        if m in win:
            out[m] = inside(m) if callable(inside) else inside
        else:
            out[m] = E(s=base(m))
    return out


def const(fn, months=MAIN):
    return {m: fn(m) for m in months}


def monthly_run(exp, months=MAIN, spread=SPREAD, cost=True):
    rets = []
    prev = None
    for i, m in enumerate(months):
        w = exp[m]
        rr = {a: ASSET_RET[a](m) for a in ASSETS if w[a] != 0.0}
        tot = sum(w.values())
        R = sum(w[a] * rr[a] for a in rr) + (1 - tot) * c_m[m] - max(0.0, tot - 1) * spread / 12
        k = 0.0 if (i == 0 or not cost) else COST * sum(abs(w[a] - prev[a]) for a in ASSETS)
        rets.append((1 + R) * (1 - k) - 1)
        prev = {a: (w[a] * (1 + rr[a]) / (1 + R) if a in rr else 0.0) for a in ASSETS}
    return rets


def stats(rets, months):
    nav, peak, mdd, at, pkm, mpk = 1.0, 1.0, 0.0, None, madd(months[0], -1), None
    for R, m in zip(rets, months):
        nav *= 1 + R
        if nav >= peak:
            peak, pkm = nav, m
        if nav / peak - 1 < mdd:
            mdd, at, mpk = nav / peak - 1, m, pkm
    ex = [R - c_m[m] for R, m in zip(rets, months)]
    mu = sum(ex) / len(ex)
    sd = math.sqrt(sum((v - mu) ** 2 for v in ex) / (len(ex) - 1))
    return {'cagr': nav ** (12 / len(rets)) - 1, 'mdd': mdd, 'mddPeak': mpk, 'mddTrough': at,
            'sharpe': mu / sd * math.sqrt(12), 'months': len(rets)}


def sub(rets, a, b, months=MAIN):
    idx = [i for i, m in enumerate(months) if a <= m <= b]
    return stats([rets[i] for i in idx], [months[i] for i in idx])


def cagr(rets, months=MAIN):
    return stats(rets, months)['cagr']


def avg_exposure(exp, months=MAIN):
    return sum(sum(exp[m].values()) for m in months) / len(months)


# ---------------- 日收盘引擎 ----------------
daily_px = {
    's': dict(spx),
    'n': dict(NI['daily']['ixic']),
    'x': {d: s for d, g, s in G['daily']['gsrYahoo'] if s is not None},
    'r': dict(NI['daily']['rut']),
}
DAILY_FEE = {'s': 0.0, 'n': EQ_FEE, 'x': SILVER_FEE, 'r': EQ_FEE}


def px_on(a, d, last):
    v = daily_px[a].get(d)
    return v if v is not None else last


def daily_engine(tgt, start_month, end_month=MAIN1, spread=SPREAD, band=None, force=None):
    """tgt(i) = 第 i 日收盘调仓后要持有的目标（dict）；band=None 表示只在 force(i) 为真时调到目标；
    否则任一资产偏离 > band 即调。force(i) 为真时无条件调到目标。"""
    i0 = by_m[madd(start_month, -1)][-1]
    i_end = by_m[end_month][-1]
    nav = 1.0
    w0 = tgt(i0)
    V = {a: w0[a] * nav for a in ASSETS}
    Vc = nav - sum(V.values())
    last = {a: px_on(a, dates[i0], None) for a in ASSETS}
    if last['n'] is None or last['x'] is None or last['r'] is None:
        for a in ('n', 'x', 'r'):
            if last[a] is None:
                prior = [d for d in daily_px[a] if d <= dates[i0]]
                last[a] = daily_px[a][max(prior)] if prior else None
    navs = [(dates[i0], nav)]
    for i in range(i0 + 1, i_end + 1):
        d = dates[i]
        m = d[:7]
        n_days = len(by_m[m])
        div = r_m[m] - (avgP[m] / avgP[madd(m, -1)] - 1)
        V['s'] *= closes[i] / closes[i - 1] + div / n_days
        for a in ('n', 'x', 'r'):
            p = px_on(a, d, last[a])
            if V[a] != 0.0:
                V[a] *= p / last[a] - DAILY_FEE[a] / 252
            last[a] = p
        Vc += Vc * c_m[m] / n_days - (abs(Vc) * spread / 12 / n_days if Vc < 0 else 0.0)
        nav = sum(V.values()) + Vc
        if i < i_end:
            t = tgt(i)
            cur = {a: V[a] / nav for a in ASSETS}
            do = (force is not None and force(i)) or (band is not None and any(abs(t[a] - cur[a]) > band for a in ASSETS))
            if do:
                k = COST * sum(abs(t[a] * nav - V[a]) for a in ASSETS)
                nav -= k
                V = {a: t[a] * nav for a in ASSETS}
                Vc = nav - sum(V.values())
        navs.append((d, nav))
    peak, mdd, at = 1.0, 0.0, None
    for d, v in navs:
        peak = max(peak, v)
        if v / peak - 1 < mdd:
            mdd, at = v / peak - 1, d
    days = (dt.date.fromisoformat(navs[-1][0]) - dt.date.fromisoformat(navs[0][0])).days
    return {'cagr': navs[-1][1] ** (365.25 / days) - 1, 'mdd': mdd, 'mddDate': at, 'start': navs[0][0], 'end': navs[-1][0]}


def month_pos(i):
    """第 i 日在当月是第几个交易日（1 起）"""
    return by_m[dates[i][:7]].index(i) + 1


def daily_monthly(exp, start=MAIN0, delay=0, spread=SPREAD):
    """月度目标的日收盘口径：delay=0 时每月最后一个交易日收盘调到下月目标（L-060 写法）；
    delay=k 时第 k 个交易日收盘才调到当月目标（目标在第 k+1 日起生效，即晚 k 个交易日）。"""
    last_i = {by_m[m][-1] for m in by_m}

    def nxt(i):
        return dates[i + 1][:7] if i + 1 < len(dates) else dates[i][:7]

    if delay == 0:
        def tgt(i):
            m = nxt(i)
            return exp.get(m, exp[start]) if m in exp else exp[dates[i][:7]] if dates[i][:7] in exp else exp[start]
        return daily_engine(tgt, start, spread=spread, force=lambda i: i in last_i)

    def tgt(i):
        m = dates[i][:7]
        return exp[m] if m in exp else exp[start]

    first = tgt
    return daily_engine(lambda i: first(i) if dates[i][:7] in exp else exp[start], start, spread=spread,
                        force=lambda i: month_pos(i) == delay)


# ---------------- 主计算 ----------------
EXP = {
    'BH': const(lambda m: E(s=1.0)),
    'V22': const(lambda m: E(s=v22(m))),
    'M13': const(lambda m: E(s=m13(m))),
    'C1': overlay(WIN_S, E(s=1.30)),
    'C2': overlay(WIN_S, E(n=1.00)),
}
R = {k: monthly_run(v) for k, v in EXP.items()}
S = {}
for k in EXP:
    S[k] = {
        'full': stats(R[k], MAIN),
        'h1': sub(R[k], '1973-03', '1999-12'),
        'h2': sub(R[k], '2000-01', '2026-10'),
        'avgExposure': avg_exposure(EXP[k]),
        'noCost': stats(monthly_run(EXP[k], cost=False), MAIN),
        'stress': stats(monthly_run(EXP[k], spread=SPREAD_STRESS), MAIN),
        'daily': daily_monthly(EXP[k]),
        'dailyLate5': daily_monthly(EXP[k], delay=5),
    }
res = {'meta': {'spec': 'SPEC.md（冻结提交 f7002525）', 'mainWindow': [MAIN0, MAIN1, N],
                'inputsSha256': {str(p.relative_to(ROOT)): h for p, h in SHA.items()}},
       'replication': {'BH_noCost': S['BH']['noCost'], 'V22_noCost': S['V22']['noCost'], 'M13_noCost': S['M13']['noCost']},
       'signal': {'months': SIG_S, 'windowMonths': len(WIN_S), 'windows': [[w[0], w[-1], len(w)] for w in runs(WIN_S)]}}
base = cagr(R['V22'])


def placebo(inside, sig_months, obs):
    J = [m in set(sig_months) for m in MAIN]
    vals = []
    for tau in range(12, N - 12 + 1):
        shifted = [MAIN[i] for i in range(N) if J[(i - tau) % N]]
        vals.append(cagr(monthly_run(overlay(windows(shifted), inside))) - base)
    srt = sorted(vals)
    return {'p': (1 + sum(v >= obs for v in vals)) / (1 + len(vals)), 'shifts': len(vals),
            'nullMedian': srt[len(srt) // 2], 'null90': srt[int(0.9 * len(srt))]}


def concentration(inside, win, obs):
    contrib = []
    for w in runs(win):
        d = cagr(monthly_run(overlay(win - set(w), inside))) - base
        contrib.append({'window': [w[0], w[-1], len(w)], 'contribution': obs - d, 'deltaWithout': d})
    contrib.sort(key=lambda x: -x['contribution'])
    top2 = set(mrange(*contrib[0]['window'][:2])) | set(mrange(*contrib[1]['window'][:2]))
    return contrib, cagr(monthly_run(overlay(win - top2, inside))) - base


gates, pl = {}, {}
INSIDE = {'C1': E(s=1.30), 'C2': E(n=1.00)}
for c in ('C1', 'C2'):
    s, v, bh = S[c], S['V22'], S['BH']
    d_obs = s['full']['cagr'] - v['full']['cagr']
    d_stress = s['stress']['cagr'] - v['stress']['cagr']
    late_m = cagr(monthly_run(overlay(windows(SIG_S, 3, 8), INSIDE[c]))) - base
    late_d = s['dailyLate5']['cagr'] - v['dailyLate5']['cagr']
    contrib, d_top2 = concentration(INSIDE[c], WIN_S, d_obs)
    pl[c] = placebo(INSIDE[c], SIG_S, d_obs)
    K = s['avgExposure']
    ks = stats(monthly_run(const(lambda m: E(s=K))), MAIN)
    kd = daily_monthly(const(lambda m: E(s=K)))
    g = {
        'G1': {'monthlyCagr': [s['full']['cagr'], bh['full']['cagr']], 'monthlyMdd': [s['full']['mdd'], bh['full']['mdd']],
               'dailyCagr': [s['daily']['cagr'], bh['daily']['cagr']], 'dailyMdd': [s['daily']['mdd'], bh['daily']['mdd']]},
        'G2': {'delta': d_obs, 'deltaStress': d_stress},
        'G3': {'monthlyMdd': [s['full']['mdd'], v['full']['mdd']], 'dailyMdd': [s['daily']['mdd'], v['daily']['mdd']]},
        'G4': {'h1': s['h1']['cagr'] - v['h1']['cagr'], 'h2': s['h2']['cagr'] - v['h2']['cagr']},
        'G5': {'lateMonth': late_m, 'late5Days': late_d},
        'G6': dict(pl[c]),
        'G7': {'top': contrib[0], 'all': contrib, 'deltaWithoutTop2': d_top2},
        'G8': {'windows': len(runs(WIN_S))},
        'G9': {'K': K, 'kCagr': ks['cagr'], 'kMdd': ks['mdd'], 'kDailyMdd': kd['mdd']},
        'vsM13': {'delta': s['full']['cagr'] - S['M13']['full']['cagr'], 'mddDiff': s['full']['mdd'] - S['M13']['full']['mdd'],
                  'dailyMddDiff': s['daily']['mdd'] - S['M13']['daily']['mdd']},
    }
    g['G1']['pass'] = (s['full']['cagr'] > bh['full']['cagr'] and s['full']['mdd'] > bh['full']['mdd']
                       and s['daily']['cagr'] > bh['daily']['cagr'] and s['daily']['mdd'] > bh['daily']['mdd'])
    g['G2']['pass'] = d_obs > 0 and (d_stress > 0 if c == 'C1' else True)
    g['G3']['pass'] = s['full']['mdd'] >= v['full']['mdd'] - 0.02 and s['daily']['mdd'] >= v['daily']['mdd'] - 0.02
    g['G4']['pass'] = g['G4']['h1'] > 0 and g['G4']['h2'] > 0
    g['G5']['pass'] = late_m > 0 and late_d > 0
    g['G7']['pass'] = contrib[0]['deltaWithout'] > 0
    g['G8']['pass'] = g['G8']['windows'] >= 8
    g['G9']['pass'] = s['full']['cagr'] > ks['cagr'] and s['full']['mdd'] > ks['mdd']
    gates[c] = g
ps = sorted([(pl['C1']['p'], 'C1'), (pl['C2']['p'], 'C2')])
running = 0.0
for i, (p, c) in enumerate(ps):
    running = max(running, min(1.0, p * (2 - i)))
    gates[c]['G6']['holm'] = running
    gates[c]['G6']['pass'] = running <= 0.10


def verdict(c):
    g = gates[c]
    failed = [k for k in ('G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9') if not g[k]['pass']]
    if failed:
        return {'label': '不通过', 'failed': failed, 'pageStatus': 'fail'}
    strong = g['G6']['holm'] <= 0.05 and g['G7']['deltaWithoutTop2'] > 0 and (c != 'C1' or g['G2']['deltaStress'] >= 0.005)
    return {'label': '历史未证伪（强）' if strong else '历史未证伪', 'failed': [], 'pageStatus': 'partial'}


res['strategies'] = S
res['gates'] = gates
res['verdict'] = {c: verdict(c) for c in ('C1', 'C2')}

# ---------------- 逐窗口读数 ----------------
wrows = []
for w in runs(WIN_S):
    sp = nq = c1 = c2 = vv = 1.0
    for m in w:
        i = MAIN.index(m)
        sp *= 1 + r_m[m]
        nq *= 1 + n_raw[m]
        c1 *= 1 + R['C1'][i]
        c2 *= 1 + R['C2'][i]
        vv *= 1 + R['V22'][i]
    wrows.append({'window': [w[0], w[-1], len(w)], 'v22Exposure': v22(w[0]), 'spx': sp - 1, 'nasdaq': nq - 1,
                  'c1VsV22': c1 / vv - 1, 'c2VsV22': c2 / vv - 1, 'v22': vv - 1, 'c1': c1 - 1, 'c2': c2 - 1})
res['windowTable'] = wrows
res['windowWins'] = {'C1': sum(r['c1VsV22'] > 0 for r in wrows), 'C2': sum(r['c2VsV22'] > 0 for r in wrows), 'n': len(wrows)}


# ---------------- 关键对照与探索 ----------------
def row(label, exp, months=MAIN, extra=None, sig_months=None, win=None, base_rets=None):
    rr = monthly_run(exp, months)
    st = stats(rr, months)
    bv = stats(base_rets if base_rets is not None else monthly_run(const(lambda m: E(s=v22(m)), months), months), months)
    bh = stats(monthly_run(const(lambda m: E(s=1.0), months), months), months)
    out = {'label': label, 'cagr': st['cagr'], 'mdd': st['mdd'], 'sharpe': st['sharpe'],
           'deltaV22': st['cagr'] - bv['cagr'], 'mddVsV22': st['mdd'] - bv['mdd'], 'deltaBH': st['cagr'] - bh['cagr'],
           'mddVsBH': st['mdd'] - bh['mdd'], 'avgExposure': avg_exposure(exp, months),
           'beatsBH': st['cagr'] > bh['cagr'] and st['mdd'] > bh['mdd'], 'withinV22Mdd2': st['mdd'] >= bv['mdd'] - 0.02,
           'period': [months[0], months[-1]]}
    if win is not None:
        out['windows'] = len(runs(win, months))
        out['windowMonths'] = len(win & set(months))
        out['windowList'] = [[w[0], w[-1], len(w)] for w in runs(win, months)]
    if sig_months is not None:
        out['signalMonths'] = len(sig_months)
    if extra:
        out.update(extra)
    return out


key = {}
SIG_PD = sig(lambda m: panic(m) and deep(m))
SIG_PDF = sig(lambda m: panic(m) and deep(m) and fade(m))
for k, sm, lab in (('PD', SIG_PD, '恐慌 + 深跌就加（不等消退）'), ('PDF', SIG_PDF, '恐慌 + 深跌 + 消退（不要趋势）')):
    w = windows(sm)
    key[k] = row(lab + ' · 1.3 倍', overlay(w, E(s=1.30)), win=w, sig_months=sm)
key['S'] = row('主信号 · 1.3 倍（C1）', EXP['C1'], win=WIN_S, sig_months=SIG_S)
res['keyComparison'] = key

X = {}
# X1 信号敏感性
for k, fn, lab in (
    ('F30', lambda m: panic(m) and deep(m) and fade(m, 0.30) and trend(m), '消退 30%'),
    ('F50', lambda m: panic(m) and deep(m) and fade(m, 0.50) and trend(m), '消退 50%'),
    ('noT', lambda m: panic(m) and deep(m) and fade(m), '去掉趋势'),
    ('noD', lambda m: panic(m) and fade(m) and trend(m), '去掉深跌'),
    ('D20', lambda m: panic(m) and deep(m, -0.20) and fade(m) and trend(m), '深跌 20%'),
):
    sm = sig(fn)
    w = windows(sm)
    X['X1_' + k] = row(f'X1 {lab} · 1.3 倍', overlay(w, E(s=1.30)), win=w, sig_months=sm)
for k, (lo, hi), lab in (('W3', (2, 4), '窗口 3 个月'), ('W12', (2, 13), '窗口 12 个月')):
    w = windows(SIG_S, lo, hi)
    X['X1_' + k] = row(f'X1 {lab} · 1.3 倍', overlay(w, E(s=1.30)), win=w)
# X2 同窗口换资产
for k, ins, lab in (
    ('S100', E(s=1.0), '1.0 标普（不借）'),
    ('S115', E(s=1.15), '1.15 倍标普'),
    ('S70X30', E(s=0.7, x=0.3), '0.7 标普 + 0.3 白银（不借）'),
    ('S100X30', E(s=1.0, x=0.3), '1.0 标普 + 0.3 白银（借 0.3）'),
    ('S50N50', E(s=0.5, n=0.5), '0.5 标普 + 0.5 纳指（不借）'),
):
    X['X2_' + k] = row(f'X2 {lab}', overlay(WIN_S, ins), win=WIN_S)


# X3 阶梯
def staged(m):
    s = max(x for x in SIG_S if madd(x, 2) <= m <= madd(x, 7))
    kk = (int(m[:4]) - int(s[:4])) * 12 + int(m[5:7]) - int(s[5:7]) - 1
    return E(s=1.1 if kk <= 2 else 1.2 if kk <= 4 else 1.3)


X['X3'] = row('X3 阶梯加仓 1.1 → 1.2 → 1.3', overlay(WIN_S, staged), win=WIN_S)

# X4 回撤 × 估值
sh = NI['shiller']
cpi_last = [r[3] for r in sh if r[3] is not None][-1]
realE, lastE = {}, None
realP = {}
for m, P, Ev, cpi in sh:
    if cpi is None:
        continue
    lastE = Ev if Ev is not None else lastE
    realP[m] = P * cpi_last / cpi
    realE[m] = lastE * cpi_last / cpi if lastE is not None else None
sh_m = [m for m, *_ in sh if m in realP]
cape = {}
for i, m in enumerate(sh_m):
    if i >= 119:
        es = [realE[x] for x in sh_m[i - 119:i + 1]]
        if all(e is not None for e in es):
            cape[m] = realP[m] / (sum(es) / 120)
cape_m = sorted(cape)
capePct = {}
for i, m in enumerate(cape_m):
    w = [cape[x] for x in cape_m[max(0, i - 239):i + 1]]
    if len(w) >= 120:
        capePct[m] = sum(v <= cape[m] for v in w) / len(w)


def dd12m(m):
    i = months_all.index(m)
    return mclose[m] / max(mclose[x] for x in months_all[i - 12:i + 1]) - 1


SIG_X4 = sig(lambda m: dd12m(m) <= -0.20 and capePct.get(m, 1) <= 0.50)
w = windows(SIG_X4)
X['X4'] = row('X4 回撤 ≥ 20% × CAPE 滚动 20 年下半区 · 1.3 倍', overlay(w, E(s=1.30)), win=w, sig_months=SIG_X4)

# X5 金银比双高 + 消退
g_months = [m for m in sorted(wb) if m >= '1968-04']
gsr = {m: wb[m][0] / wb[m][1] for m in g_months}
pG = {}
for i, m in enumerate(g_months):
    ww = [gsr[x] for x in g_months[max(0, i - 119):i + 1]]
    if len(ww) >= 60:
        pG[m] = sum(v <= gsr[m] for v in ww) / len(ww)
Jm = {m for m in MAIN if pG.get(m, -1) >= 0.90 and pRV.get(m, -1) >= 0.90}
SIG_X5 = sig(lambda m: any(madd(m, -k) in Jm for k in range(6)) and fade(m) and trend(m))
w5 = windows(SIG_X5)
X['X5'] = row('X5 金银比双高 + 消退 + 趋势 · 1.3 倍', overlay(w5, E(s=1.30)), win=w5, sig_months=SIG_X5)
X['X5_silver'] = row('X5 同信号 · 1.0 标普 + 0.3 白银', overlay(w5, E(s=1.0, x=0.3)), win=w5)

# X6 期限结构 / VVIX
vix_d = dict(G['daily']['vix'])
v3 = {d: v for d, v in NI['daily']['vxv'] if d < '2009-09-18'}
v3.update({d: v for d, v in NI['daily']['vix3m']})
ts_by_m = defaultdict(list)
for d in sorted(v3):
    if d in vix_d and v3[d] > 0:
        ts_by_m[d[:7]].append(vix_d[d] / v3[d])
M6 = mrange('2008-01', MAIN1)


def ts_sig(m):
    hist = [x for k in range(3) for x in ts_by_m.get(madd(m, -k), [])]
    return bool(hist) and bool(ts_by_m.get(m)) and max(hist) > 1.0 and ts_by_m[m][-1] < 0.90 and deep(m)


SIG_X6 = [m for m in M6 if ts_sig(m)]
w6 = {madd(s, k) for s in SIG_X6 for k in range(2, 8)} & set(M6)
X['X6_ts'] = row('X6 期限结构由倒挂转正 + 深跌 · 1.3 倍（2008 起）', overlay(w6, E(s=1.30), months=M6), months=M6, win=w6, sig_months=SIG_X6)
vv_by_m = defaultdict(list)
for d, v in NI['daily']['vvix']:
    vv_by_m[d[:7]].append(v)
M6b = mrange('2006-09', MAIN1)
SIG_X6b = [m for m in M6b if vv_by_m.get(m) and vv_by_m[m][-1] <= 0.8 * max(x for k in range(6) for x in vv_by_m.get(madd(m, -k), [])) and deep(m)]
w6b = {madd(s, k) for s in SIG_X6b for k in range(2, 8)} & set(M6b)
X['X6_vvix'] = row('X6 VVIX 回落 20% + 深跌 · 1.3 倍（2006-09 起）', overlay(w6b, E(s=1.30), months=M6b), months=M6b, win=w6b, sig_months=SIG_X6b)

# X8 罗素 2000 替代纳指（1988-01 起）
M8 = mrange('1988-01', MAIN1)
X['X8_rut'] = row('X8 窗口内满仓罗素 2000（1988 起）', overlay(WIN_S, E(r=1.0), months=M8), months=M8, win=WIN_S)
X['X8_c2'] = row('X8 对照：C2 满仓纳指（1988 起）', overlay(WIN_S, E(n=1.0), months=M8), months=M8, win=WIN_S)
res['explore'] = X

# X7 日度波动目标族
ref = [None] * len(spx)
win_sorted = []
for i in range(len(spx)):
    if sig20[i] is None:
        continue
    win_sorted.insert(bisect_right(win_sorted, sig20[i]), sig20[i])
    j = i - 2520
    if j >= 20 and sig20[j] is not None:
        del win_sorted[bisect_right(win_sorted, sig20[j]) - 1]
    if len(win_sorted) >= 1260:
        n_ = len(win_sorted)
        ref[i] = win_sorted[n_ // 2] if n_ % 2 else (win_sorted[n_ // 2 - 1] + win_sorted[n_ // 2]) / 2
ma200 = [None] * len(spx)
acc = 0.0
for i in range(len(spx)):
    acc += closes[i]
    if i >= 200:
        acc -= closes[i - 200]
    if i >= 199:
        ma200[i] = acc / 200


def kval(i):
    return min(1.0, ref[i] / sig20[i]) if ref[i] and sig20[i] else 1.0


def base_m(i, fn):
    """第 i 日收盘调仓、第 i+1 日起持有：用第 i 日（含）为止的信号，所在月份按第 i+1 日。"""
    m = dates[i + 1][:7] if i + 1 < len(dates) else dates[i][:7]
    return fn(m)


def vt_rule(kind, i):
    # 信号用第 i−1 日收盘，第 i 日收盘执行
    j = i - 1
    k = kval(j)
    if kind == 'all':
        return k
    if kind == 'asym':
        return k if sig60[j] and sig20[j] > sig60[j] else 1.0
    if kind == 'cond':
        return k if ref[j] and sig20[j] > ref[j] and ma200[j] and closes[j] < ma200[j] else 1.0
    return 1.0


def vt_target(kind, base_fn, win=frozenset(), inside=None):
    def tgt(i):
        m = dates[i + 1][:7] if i + 1 < len(dates) else dates[i][:7]
        if m in win:
            return inside
        return E(s=base_fn(m) * vt_rule(kind, i))
    return tgt


X7 = {}
for k, kind, bfn, lab in (
    ('base_v22', 'none', v22, 'v2.2（日度执行口径）'),
    ('base_bh', 'none', lambda m: 1.0, '持有标普（日度执行口径）'),
    ('a_all', 'all', v22, '(a) v2.2 × 全时段波动目标'),
    ('b_asym', 'asym', v22, '(b) v2.2 × 只在波动上升时'),
    ('c_cond', 'cond', v22, '(c) v2.2 × 只在高波且跌破 200 日线时'),
    ('d_bh_cond', 'cond', lambda m: 1.0, '(d) 持有标普 × 条件波动目标'),
):
    X7[k] = dict(daily_engine(vt_target(kind, bfn), MAIN0, band=0.05), label=lab)
X7['e_combo'] = dict(daily_engine(vt_target('cond', v22, WIN_S, E(s=1.30)), MAIN0, band=0.05), label='(e) (c) + C1 窗口 1.3 倍')
X7['c1_daily'] = dict(daily_engine(vt_target('none', v22, WIN_S, E(s=1.30)), MAIN0, band=0.05), label='C1（日度执行口径，对照）')
res['exploreDaily'] = X7

(HERE / 'results.json').write_text(json.dumps(res, ensure_ascii=False, indent=1))


# ---------------- 页面数据 ----------------
def P(v, nd=2):
    return None if v is None else round(v * 100, nd)


def srow(k, name):
    s = S[k]
    return {'id': k, 'name': name, 'cagr': P(s['full']['cagr']), 'mdd': P(s['full']['mdd']), 'dailyMdd': P(s['daily']['mdd']),
            'sharpe': round(s['full']['sharpe'], 2), 'h1': P(s['h1']['cagr']), 'h2': P(s['h2']['cagr']),
            'avgExposure': round(s['avgExposure'], 3), 'stressCagr': P(s['stress']['cagr'])}


def gate_view(c):
    g = gates[c]
    return {
        'G1': g['G1']['pass'], 'G2': g['G2']['pass'], 'G3': g['G3']['pass'], 'G4': g['G4']['pass'], 'G5': g['G5']['pass'],
        'G6': g['G6']['pass'], 'G7': g['G7']['pass'], 'G8': g['G8']['pass'], 'G9': g['G9']['pass'],
        'delta': P(g['G2']['delta']), 'deltaStress': P(g['G2']['deltaStress']), 'h1': P(g['G4']['h1']), 'h2': P(g['G4']['h2']),
        'lateMonth': P(g['G5']['lateMonth']), 'late5Days': P(g['G5']['late5Days']), 'p': round(g['G6']['p'], 4),
        'holm': round(g['G6']['holm'], 4), 'nullMedian': P(g['G6']['nullMedian']),
        'topWindow': g['G7']['top']['window'], 'withoutTop': P(g['G7']['top']['deltaWithout']), 'withoutTop2': P(g['G7']['deltaWithoutTop2']),
        'windows': g['G8']['windows'], 'K': round(g['G9']['K'], 3), 'kCagr': P(g['G9']['kCagr']), 'kMdd': P(g['G9']['kMdd']),
        'vsM13': P(g['vsM13']['delta']), 'mddVsM13': P(g['vsM13']['mddDiff']),
    }


def xview(x):
    return {'label': x['label'], 'cagr': P(x['cagr']), 'mdd': P(x['mdd']), 'deltaV22': P(x['deltaV22']), 'mddVsV22': P(x['mddVsV22']),
            'deltaBH': P(x['deltaBH']), 'beatsBH': x['beatsBH'], 'withinV22Mdd2': x['withinV22Mdd2'],
            'windows': x.get('windows'), 'period': f"{x['period'][0][:4]}–{x['period'][1][:4]}"}


ui = {
    'id': 'L-074',
    'date': '2026-11-30',
    'spec': 'f7002525',
    'window': [MAIN0, MAIN1],
    'signal': {'months': len(SIG_S), 'windows': len(runs(WIN_S)), 'windowMonths': len(WIN_S)},
    'verdict': {c: res['verdict'][c] for c in ('C1', 'C2')},
    'rows': [srow('C1', 'C1 恐慌消退后加到 1.3 倍'), srow('C2', 'C2 恐慌消退后满仓纳指（不借钱）'),
             srow('V22', '现行 v2.2'), srow('M13', 'M13（对照，不采用）'), srow('BH', '持有标普')],
    'gates': {c: gate_view(c) for c in ('C1', 'C2')},
    'windows': [{'start': r['window'][0], 'end': r['window'][1], 'months': r['window'][2], 'spx': P(r['spx'], 1),
                 'nasdaq': P(r['nasdaq'], 1), 'c1VsV22': P(r['c1VsV22'], 1), 'c2VsV22': P(r['c2VsV22'], 1)} for r in wrows],
    'windowWins': res['windowWins'],
    'key': {k: xview(v) for k, v in key.items()},
    'explore': [dict(xview(v), id=k) for k, v in X.items()],
    'exploreDaily': [{'id': k, 'label': v['label'], 'cagr': P(v['cagr']), 'mdd': P(v['mdd'])} for k, v in X7.items()],
}
(ROOT / 'src/features/strategy-lab/data/divergent-vol.json').write_text(json.dumps(ui, ensure_ascii=False, indent=1) + '\n')


# ---------------- 终端摘要 ----------------
def pct(v, nd=2):
    return '—' if v is None else f'{v * 100:.{nd}f}%'


print('replication noCost', {k: (round(v['cagr'] * 100, 4), round(v['mdd'] * 100, 2)) for k, v in res['replication'].items()})
print('signal', len(SIG_S), 'windows', len(runs(WIN_S)), 'months', len(WIN_S))
for k in EXP:
    s = S[k]
    print(f"{k:4} cagr {pct(s['full']['cagr'])} mdd {pct(s['full']['mdd'])} ({s['full']['mddPeak']}→{s['full']['mddTrough']}) sh {s['full']['sharpe']:.3f}"
          f" h1 {pct(s['h1']['cagr'])} h2 {pct(s['h2']['cagr'])} daily {pct(s['daily']['cagr'])} / {pct(s['daily']['mdd'])} {s['daily']['mddDate']}"
          f" late5 {pct(s['dailyLate5']['cagr'])} avgExp {s['avgExposure']:.3f} stress {pct(s['stress']['cagr'])}")
for c in ('C1', 'C2'):
    print(c, res['verdict'][c], json.dumps(gate_view(c), ensure_ascii=False))
print('windowWins', res['windowWins'])
for r in wrows:
    print('  ', r['window'], 'v22', r['v22Exposure'], 'spx', pct(r['spx'], 1), 'ndq', pct(r['nasdaq'], 1), 'c1/v22', pct(r['c1VsV22'], 1), 'c2/v22', pct(r['c2VsV22'], 1))
for k, v in list(key.items()) + list(X.items()):
    print(k, v['label'], pct(v['cagr']), pct(v['mdd']), 'dV22', pct(v['deltaV22']), 'ddV22', pct(v['mddVsV22']), 'dBH', pct(v['deltaBH']),
          'beatsBH', v['beatsBH'], 'within2', v['withinV22Mdd2'], 'win', v.get('windows'), v['period'])
for k, v in X7.items():
    print(k, v['label'], pct(v['cagr']), pct(v['mdd']), v['mddDate'])
