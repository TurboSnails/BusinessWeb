#!/usr/bin/env python3
"""L-060 主实现：严格按冻结的 PREREG.md v2（提交 f09943be）计算。自包含，不导入本目录其他脚本。

输入（开头核对 SHA-256）：
- 本目录 inputs.json
- docs/research/return-objective-2026-11-28/inputs.json
输出：results.json、ui.json（同目录）。
用法：python3 -I docs/research/gsr-vix-bottom-2026-11-29/run.py
"""
import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
P_INP = HERE / 'inputs.json'
P_RO = ROOT / 'docs/research/return-objective-2026-11-28/inputs.json'
SHA = {
    P_INP: 'a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215',
    P_RO: '1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38',
}
for p, h in SHA.items():
    got = hashlib.sha256(p.read_bytes()).hexdigest()
    assert got == h, f'{p} SHA-256 不符：{got}'
INP = json.loads(P_INP.read_text())
RO = json.loads(P_RO.read_text())

TH = 0.90
COST = 0.001
SILVER_FEE = 0.005
SPREAD, SPREAD_STRESS = 0.015, 0.030
MAIN0, MAIN1 = '1973-03', '2026-10'


# ---------------- 月份工具 ----------------
def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


def mdiff(a, b):
    return (int(a[:4]) - int(b[:4])) * 12 + int(a[5:7]) - int(b[5:7])


def mrange(a, b):
    out, m = [], a
    while m <= b:
        out.append(m)
        m = madd(m, 1)
    return out


MAIN = mrange(MAIN0, MAIN1)
N = len(MAIN)
assert N == 644


def rolling_pct(series_months, values, th_min=60, win=120):
    out = {}
    for i, m in enumerate(series_months):
        w = values[max(0, i - win + 1):i + 1]
        if len(w) >= th_min:
            out[m] = sum(v <= values[i] for v in w) / len(w)
    return out


# ---------------- 信号 ----------------
wb = {m: (g, s) for m, g, s in INP['monthly']['wb']}
g_months = [m for m in sorted(wb) if m >= '1968-04']
gsr = {m: wb[m][0] / wb[m][1] for m in g_months}
pG = rolling_pct(g_months, [gsr[m] for m in g_months])

spx = INP['daily']['spx']
rv_acc = defaultdict(list)
logs = [math.log(spx[j][1] / spx[j - 1][1]) for j in range(1, len(spx))]  # logs[j-1] = 第 j 日收益
for i in range(20, len(spx)):
    w = logs[i - 20:i]  # 第 i-19 … i 日的收益
    mu = sum(w) / 20
    rv_acc[spx[i][0][:7]].append(math.sqrt(sum((x - mu) ** 2 for x in w) / 19) * math.sqrt(252) * 100)
rv_months = sorted(rv_acc)
rv = {m: sum(v) / len(v) for m, v in rv_acc.items()}
pRV = rolling_pct(rv_months, [rv[m] for m in rv_months])

iv_acc = defaultdict(list)
for d, v in INP['daily']['vxo']:
    if d <= '1989-12-31':
        iv_acc[d[:7]].append(v)
for d, v in INP['daily']['vix']:
    iv_acc[d[:7]].append(v)
iv_months = sorted(iv_acc)
iv = {m: sum(v) / len(v) for m, v in iv_acc.items()}
pIV = rolling_pct(iv_months, [iv[m] for m in iv_months])

# E8 去趋势金银比
dt_vals = []
for i, m in enumerate(g_months):
    w = [gsr[x] for x in g_months[max(0, i - 35):i + 1]]
    dt_vals.append(gsr[m] / (sum(w) / len(w)))
pDT = rolling_pct(g_months, dt_vals)

# E5 dd12：月末收盘相对含当月在内最近 13 个月末收盘最高值
mclose = {}
for d, c in spx:
    mclose[d[:7]] = c
mc = sorted(mclose)
dd12 = {}
for i, m in enumerate(mc):
    if i >= 12:
        dd12[m] = mclose[m] / max(mclose[x] for x in mc[i - 12:i + 1]) - 1


def sig(fn):
    return [m for m in MAIN if fn(m)]


SIG = {
    'J': sig(lambda m: pG.get(m, -1) >= TH and pRV.get(m, -1) >= TH),
    'VO': sig(lambda m: pRV.get(m, -1) >= TH),
    'G': sig(lambda m: pG.get(m, -1) >= TH),
    'JI': sig(lambda m: pG.get(m, -1) >= TH and pIV.get(m, -1) >= TH),
    'GD': sig(lambda m: pG.get(m, -1) >= TH and dd12.get(m, 0) <= -0.15),
    'DT': sig(lambda m: pDT.get(m, -1) >= TH and pRV.get(m, -1) >= TH),
    'J80': sig(lambda m: pG.get(m, -1) >= 0.80 and pRV.get(m, -1) >= 0.80),
    'J95': sig(lambda m: pG.get(m, -1) >= 0.95 and pRV.get(m, -1) >= 0.95),
}
MAINSET = set(MAIN)


def windows(sig_months, lo=2, hi=7):
    return {madd(s, k) for s in sig_months for k in range(lo, hi + 1)} & MAINSET


def runs(win):
    out = []
    for m in MAIN:
        if m in win:
            if out and out[-1][-1] == madd(m, -1):
                out[-1].append(m)
            else:
                out.append([m])
    return out


# ---------------- 收益数据 ----------------
r_m = {m: r for m, r, c in RO['monthly']['returns']}
c_m = {m: c for m, r, c in RO['monthly']['returns']}
avgP = dict(RO['monthly']['price'])
tier = dict(RO['monthly']['timeline'])
share = RO['equityShare']
x_m = {m: wb[m][1] / wb[madd(m, -1)][1] - 1 - SILVER_FEE / 12 for m in MAIN}
x_raw = {m: wb[m][1] / wb[madd(m, -1)][1] - 1 for m in sorted(wb) if madd(m, -1) in wb}


def m13(m):
    return min(1.30, 1.30 * share[tier[madd(m, -2)]])


def v22(m):
    return share[tier[madd(m, -2)]]


def exposures(rule, win=frozenset(), K=None):
    out = {}
    for m in MAIN:
        inw = m in win
        if rule == 'BH':
            out[m] = (1.0, 0.0)
        elif rule == 'M13':
            out[m] = (m13(m), 0.0)
        elif rule == 'V22':
            out[m] = (v22(m), 0.0)
        elif rule == 'C1':
            out[m] = (1.30, 0.0) if inw else (m13(m), 0.0)
        elif rule == 'C2':
            out[m] = (1.00, 0.30) if inw else (m13(m), 0.0)
        elif rule == 'E6':
            out[m] = (1.30, 0.0) if inw else (1.0, 0.0)
        elif rule == 'E10':
            out[m] = (1.00, 0.0) if inw else (v22(m), 0.0)
        elif rule == 'K':
            out[m] = (K, 0.0)
        else:
            raise ValueError(rule)
    return out


def monthly_run(exp, spread=SPREAD, cost=True):
    rets = []
    pe = ps = None
    for i, m in enumerate(MAIN):
        e, s = exp[m]
        r, c, x = r_m[m], c_m[m], x_m[m]
        R = e * r + s * x + (1 - e - s) * c - max(0.0, e + s - 1) * spread / 12
        k = 0.0 if (i == 0 or not cost) else COST * (abs(e - pe) + abs(s - ps))
        rets.append((1 + R) * (1 - k) - 1)
        pe = e * (1 + r) / (1 + R)
        ps = s * (1 + x) / (1 + R)
    return rets


def stats(rets, months):
    nav, peak, mdd, at, pk, pkm, mpk = 1.0, 1.0, 0.0, None, None, madd(months[0], -1), None
    for R, m in zip(rets, months):
        nav *= 1 + R
        if nav >= peak:
            peak, pkm = nav, m
        if nav / peak - 1 < mdd:
            mdd, at, mpk = nav / peak - 1, m, pkm
    ex = [R - c_m[m] for R, m in zip(rets, months)]
    mu = sum(ex) / len(ex)
    sd = math.sqrt(sum((v - mu) ** 2 for v in ex) / (len(ex) - 1))
    return {'cagr': nav ** (12 / len(rets)) - 1, 'mdd': mdd, 'mddTroughMonth': at, 'mddPeakMonth': mpk,
            'sharpe': mu / sd * math.sqrt(12), 'months': len(rets)}


def sub(rets, a, b):
    idx = [i for i, m in enumerate(MAIN) if a <= m <= b]
    return stats([rets[i] for i in idx], [MAIN[i] for i in idx])


def cagr(rets):
    return stats(rets, MAIN)['cagr']


# ---------------- 日收盘引擎 ----------------
spx_by_month = defaultdict(list)
for d, c in spx:
    spx_by_month[d[:7]].append((d, c))
silver_d = {d: s for d, g, s in INP['daily']['gsrYahoo']}


def daily_run(exp_fn, start_month, end_month=MAIN1, spread=SPREAD):
    months = mrange(start_month, end_month)
    prev_month = madd(start_month, -1)
    d0, p0 = spx_by_month[prev_month][-1]
    last_s = silver_d.get(d0)
    if last_s is None:
        prior = [d for d in silver_d if d <= d0]
        last_s = silver_d[max(prior)] if prior else None
    nav = 1.0
    e, s = exp_fn(months[0])
    Ve, Vs = e * nav, s * nav
    Vc = nav - Ve - Vs
    navs = [(d0, nav)]
    pp, ps_ = p0, last_s
    for mi, m in enumerate(months):
        days = spx_by_month[m]
        n = len(days)
        div = r_m[m] - (avgP[m] / avgP[madd(m, -1)] - 1)
        c = c_m[m]
        for d, p in days:
            sv = silver_d.get(d, ps_)
            Ve *= p / pp + div / n
            if Vs != 0.0:
                Vs *= sv / ps_ - SILVER_FEE / 12 / n
            interest = Vc * c / n - (abs(Vc) * spread / 12 / n if Vc < 0 else 0.0)
            Vc += interest
            nav = Ve + Vs + Vc
            navs.append((d, nav))
            pp, ps_ = p, sv
        if mi + 1 < len(months):
            e2, s2 = exp_fn(months[mi + 1])
            k = COST * (abs(e2 * nav - Ve) + abs(s2 * nav - Vs))
            nav -= k
            Ve, Vs = e2 * nav, s2 * nav
            Vc = nav - Ve - Vs
            navs[-1] = (navs[-1][0], nav)
    peak, mdd, mdd_at = 1.0, 0.0, None
    for d, v in navs:
        peak = max(peak, v)
        if v / peak - 1 < mdd:
            mdd, mdd_at = v / peak - 1, d
    import datetime as dt
    days_cal = (dt.date.fromisoformat(navs[-1][0]) - dt.date.fromisoformat(navs[0][0])).days
    return {'cagr': navs[-1][1] ** (365.25 / days_cal) - 1, 'mdd': mdd, 'mddDate': mdd_at,
            'start': navs[0][0], 'end': navs[-1][0]}


# ---------------- 主计算 ----------------
WIN = {k: windows(v) for k, v in SIG.items()}
WIN_LATE = windows(SIG['J'], 3, 8)

res = {'meta': {'prereg': 'PREREG.md v2（冻结提交 f09943be）', 'mainWindow': [MAIN0, MAIN1, N],
                'inputsSha256': {str(p.relative_to(ROOT)): h for p, h in SHA.items()}}}

R = {}
R['BH'] = monthly_run(exposures('BH'))
R['M13'] = monthly_run(exposures('M13'))
R['V22'] = monthly_run(exposures('V22'))
for name, win in (('C1', WIN['J']), ('VO', WIN['VO'])):
    R[name] = monthly_run(exposures('C1', win))
R['C2'] = monthly_run(exposures('C2', WIN['J']))

# 复现核对：不含成本的 M13 / 持有，应与 RETURN-OBJECTIVE 月度主口径一致（11.64% / −25.94%，11.09% / −48.95%）
res['replication'] = {
    'M13_noCost': stats(monthly_run(exposures('M13'), cost=False), MAIN),
    'BH_noCost': stats(monthly_run(exposures('BH'), cost=False), MAIN),
}


def summary(name, rets, exp, win=None, cand_rule=None, sig_key=None):
    out = {
        'full': stats(rets, MAIN),
        'h1': sub(rets, '1973-03', '1999-12'),
        'h2': sub(rets, '2000-01', '2026-10'),
        's1991': sub(rets, '1991-01', '2026-10'),
        'avgExposure': sum(e + s for e, s in exp.values()) / N,
        'noCost': stats(monthly_run(exp, cost=False), MAIN),
        'stress': stats(monthly_run(exp, spread=SPREAD_STRESS), MAIN),
    }
    if win is not None:
        out['windowMonths'] = len(win)
        out['windows'] = [[w[0], w[-1], len(w)] for w in runs(win)]
    return out


EXP = {
    'BH': exposures('BH'), 'M13': exposures('M13'), 'V22': exposures('V22'),
    'C1': exposures('C1', WIN['J']), 'C2': exposures('C2', WIN['J']), 'VO': exposures('C1', WIN['VO']),
}
S = {k: summary(k, R[k], EXP[k], WIN['J'] if k in ('C1', 'C2') else WIN['VO'] if k == 'VO' else None) for k in R}

# 日收盘口径
D = {}
for k in ('BH', 'M13', 'C1', 'VO', 'V22'):
    D[k] = daily_run(lambda m, k=k: EXP[k][m], MAIN0)
D2000 = {k: daily_run(lambda m, k=k: EXP[k][m], '2000-09') for k in ('BH', 'M13', 'C1', 'C2')}
for k in S:
    S[k]['daily'] = D.get(k)
    S[k]['daily2000'] = D2000.get(k)
res['strategies'] = S


def dcagr(rule, win, spread=SPREAD, base='M13'):
    return cagr(monthly_run(exposures(rule, win), spread=spread)) - cagr(monthly_run(exposures(base), spread=spread))


def placebo(rule, sig_months, obs):
    J = [m in set(sig_months) for m in MAIN]
    base = cagr(R['M13'])
    vals = []
    for tau in range(12, N - 12 + 1):
        shifted = [MAIN[i] for i in range(N) if J[(i - tau) % N]]
        vals.append(cagr(monthly_run(exposures(rule, windows(shifted)))) - base)
    ge = sum(v >= obs for v in vals)
    srt = sorted(vals)
    return {'p': (1 + ge) / (1 + len(vals)), 'shifts': len(vals), 'nullMedian': srt[len(srt) // 2],
            'null90': srt[int(0.9 * len(srt))], 'nullMean': sum(vals) / len(vals)}


def concentration(rule, win, obs):
    base = cagr(R['M13'])
    contrib = []
    for w in runs(win):
        d = cagr(monthly_run(exposures(rule, win - set(w)))) - base
        contrib.append({'window': [w[0], w[-1], len(w)], 'contribution': obs - d, 'deltaWithout': d})
    contrib.sort(key=lambda x: -x['contribution'])
    top2 = set(mrange(contrib[0]['window'][0], contrib[0]['window'][1])) | set(mrange(contrib[1]['window'][0], contrib[1]['window'][1]))
    d2 = cagr(monthly_run(exposures(rule, win - top2))) - base
    return contrib, d2


gates = {}
pl = {}
# (候选, 规则, 信号)；VO 为 E0 报告项：同样算出全部读数，但不进 Holm、不判定
for cand, rule, skey in (('C1', 'C1', 'J'), ('C2', 'C2', 'J'), ('VO', 'C1', 'VO')):
    s, m13s, bh = S[cand], S['M13'], S['BH']
    d_obs = s['full']['cagr'] - m13s['full']['cagr']
    d_stress = s['stress']['cagr'] - m13s['stress']['cagr']
    dd = D2000[cand] if cand == 'C2' else D[cand]
    dbh = D2000['BH'] if cand == 'C2' else D['BH']
    dm13 = D2000['M13'] if cand == 'C2' else D['M13']
    K = s['avgExposure']
    kr = monthly_run(exposures('K', K=K))
    ks = stats(kr, MAIN)
    late = dcagr(rule, windows(SIG[skey], 3, 8))
    contrib, d_top2 = concentration(rule, WIN[skey], d_obs)
    ji = exposures(rule, WIN['JI'] if skey == 'J' else windows(sig(lambda m: pIV.get(m, -1) >= TH)))
    v1 = sub(monthly_run(ji), '1991-01', '2026-10')['cagr'] - sub(R['M13'], '1991-01', '2026-10')['cagr']
    pl[cand] = placebo(rule, SIG[skey], d_obs)
    g = {
        'G1': {'monthlyCagr': [s['full']['cagr'], bh['full']['cagr']], 'monthlyMdd': [s['full']['mdd'], bh['full']['mdd']],
               'dailyCagr': [dd['cagr'], dbh['cagr']], 'dailyMdd': [dd['mdd'], dbh['mdd']]},
        'G2': {'delta': d_obs, 'deltaStress': d_stress},
        'G3': {'monthlyMdd': [s['full']['mdd'], m13s['full']['mdd']], 'dailyMdd': [dd['mdd'], dm13['mdd']]},
        'G4': {'h1': s['h1']['cagr'] - m13s['h1']['cagr'], 'h2': s['h2']['cagr'] - m13s['h2']['cagr']},
        'G5': {'deltaLate': late},
        'G6': {'p': pl[cand]['p'], **{k: v for k, v in pl[cand].items() if k != 'p'}},
        'G7': {'top': contrib[0], 'all': contrib, 'deltaWithoutTop2': d_top2},
        'G8': {'windows': len(runs(WIN[skey]))},
        'G10': {'K': K, 'kCagr': ks['cagr'], 'kMdd': ks['mdd']},
        'V1': {'delta1991': v1},
    }
    g['G1']['pass'] = (s['full']['cagr'] > bh['full']['cagr'] and s['full']['mdd'] > bh['full']['mdd']
                       and dd['cagr'] > dbh['cagr'] and dd['mdd'] > dbh['mdd'])
    g['G2']['pass'] = d_obs > 0 and d_stress >= 0
    g['G3']['pass'] = s['full']['mdd'] >= m13s['full']['mdd'] - 0.02 and dd['mdd'] >= dm13['mdd'] - 0.02
    g['G4']['pass'] = g['G4']['h1'] > 0 and g['G4']['h2'] > 0
    g['G5']['pass'] = late > 0
    g['G7']['pass'] = contrib[0]['deltaWithout'] > 0
    g['G8']['pass'] = g['G8']['windows'] >= 8
    g['G10']['pass'] = s['full']['cagr'] > ks['cagr'] and s['full']['mdd'] > ks['mdd']
    g['V1']['triggered'] = v1 < 0
    gates[cand] = g

res['voReadings'] = gates.pop('VO')
res['voReadings']['note'] = 'E0 报告项：VO 不是候选、不进 Holm、不能采用；p 为未校正值'

# Holm
ps = sorted([(pl['C1']['p'], 'C1'), (pl['C2']['p'], 'C2')])
holm = {}
running = 0.0
for i, (p, c) in enumerate(ps):
    running = max(running, min(1.0, p * (2 - i)))
    holm[c] = running
for c in ('C1', 'C2'):
    gates[c]['G6']['holm'] = holm[c]
    gates[c]['G6']['pass'] = holm[c] <= 0.10

dVO = S['VO']['full']['cagr'] - S['M13']['full']['cagr']
gates['C1']['G9'] = {'deltaC1': gates['C1']['G2']['delta'], 'deltaVO': dVO, 'pass': gates['C1']['G2']['delta'] > dVO}
gates['C2']['G9p'] = {'deltaC2': gates['C2']['G2']['delta'], 'deltaC1': gates['C1']['G2']['delta'],
                      'pass': gates['C2']['G2']['delta'] > gates['C1']['G2']['delta']}


def verdict(c):
    g = gates[c]
    core = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G10']
    failed = [k for k in core if not g[k]['pass']]
    if g['V1']['triggered']:
        failed.append('V1')
    g9 = g['G9' if c == 'C1' else 'G9p']['pass']
    if failed:
        lab = '证伪：不通过'
    elif not g9:
        lab = '不通过：作用来自波动，不是金银比' if c == 'C1' else '不通过：白银没有胜过标普'
    else:
        strong = (g['G6']['holm'] <= 0.05 and g['G2']['deltaStress'] >= 0.005 and g['G7']['deltaWithoutTop2'] > 0)
        lab = '历史未证伪（强）' if strong else '历史未证伪'
    return {'label': lab, 'failedCore': failed, 'g9pass': g9, 'pageStatus': 'fail'}


res['gates'] = gates
res['verdict'] = {c: verdict(c) for c in ('C1', 'C2')}

# ---------------- 报告项 ----------------
rep = {}
base = cagr(R['M13'])
for key, label in (('G', 'E1 只看金银比'), ('JI', 'E3 JI（VIX 版）'), ('GD', 'E5 金银比 + 深跌'), ('DT', 'E8 去趋势金银比'),
                   ('J80', 'E11 门槛 0.80'), ('J95', 'E11 门槛 0.95')):
    rr = monthly_run(exposures('C1', WIN[key]))
    rep[key] = {'label': label, 'signalMonths': len(SIG[key]), 'windows': len(runs(WIN[key])),
                'full': stats(rr, MAIN), 'deltaVsM13': cagr(rr) - base,
                'h1': sub(rr, '1973-03', '1999-12')['cagr'] - sub(R['M13'], '1973-03', '1999-12')['cagr'],
                'h2': sub(rr, '2000-01', '2026-10')['cagr'] - sub(R['M13'], '2000-01', '2026-10')['cagr']}
for lab, (lo, hi) in (('E4_3m', (2, 4)), ('E4_12m', (2, 13))):
    w = windows(SIG['J'], lo, hi)
    rr = monthly_run(exposures('C1', w))
    rep[lab] = {'label': f'E4 持有 {hi - lo + 1} 个月', 'full': stats(rr, MAIN), 'deltaVsM13': cagr(rr) - base}
rr = monthly_run(exposures('E6', WIN['J']))
rep['E6'] = {'label': 'E6 用户字面版（持有底座 + 窗口 1.3 倍）', 'full': stats(rr, MAIN),
             'deltaVsBH': cagr(rr) - cagr(R['BH']), 'daily': daily_run(lambda m: exposures('E6', WIN['J'])[m], MAIN0)}
rr = monthly_run(exposures('E10', WIN['J']))
rep['E10'] = {'label': 'E10 v2.2 底座 + 窗口 1.0 倍', 'full': stats(rr, MAIN), 'deltaVsV22': cagr(rr) - cagr(R['V22'])}
rep['VO_signal'] = {'signalMonths': len(SIG['VO']), 'windows': len(runs(WIN['VO']))}


# E9 事件表
def zigzag(rows, x):
    eps = []
    mode, hi, hid, lo, lod = 'up', rows[0][1], rows[0][0], None, None
    for d, c in rows:
        if mode == 'up':
            if c > hi:
                hi, hid = c, d
            elif c <= hi * (1 - x):
                mode, lo, lod = 'down', c, d
        else:
            if c < lo:
                lo, lod = c, d
            elif c >= lo * (1 + x):
                eps.append((hid, hi, lod, lo, True))
                mode, hi, hid = 'up', c, d
    if mode == 'down':
        eps.append((hid, hi, lod, lo, False))
    return eps


jset = set(SIG['J'])
spx_dates = [d for d, c in spx]
spx_close = dict(spx)


def silver_on(d):
    if d in silver_d:
        return silver_d[d]
    prior = [x for x in silver_d if x <= d]
    return silver_d[max(prior)] if prior else None


events = []
for peak, ph, trough, tl, conf in zigzag([r for r in spx if r[0] >= '1968-01-01'], 0.15):
    mT = trough[:7]
    near = any(madd(mT, k) in jset for k in range(-3, 2))
    first = next((k for k in range(-6, 7) if madd(mT, k) in jset), None)
    row = {'peak': peak, 'trough': trough, 'depth': tl / ph - 1, 'confirmed': conf, 'troughMonth': mT,
           'pG': pG.get(mT), 'pRV': pRV.get(mT), 'pIV': pIV.get(mT), 'jNear': near, 'firstJ': first}
    for h in (3, 6):
        ms = [madd(mT, k) for k in range(1, h + 1)]
        if ms[-1] <= MAIN1 and all(m in r_m for m in ms):
            sp = 1.0
            for m in ms:
                sp *= 1 + r_m[m]
            row[f'spx{h}m'] = sp - 1
        else:
            row[f'spx{h}m'] = None
        mh = madd(mT, h)
        row[f'silver{h}m'] = (wb[mh][1] / wb[mT][1] - 1) if mh <= MAIN1 and mh in wb else None
    if trough >= '2000-09-01':
        i = spx_dates.index(trough)
        for h, n in ((3, 63), (6, 126)):
            if i + n < len(spx_dates):
                d2 = spx_dates[i + n]
                row[f'spx{h}mD'] = spx_close[d2] / spx_close[trough] - 1
                row[f'silver{h}mD'] = silver_on(d2) / silver_on(trough) - 1
    events.append(row)
rep['E9_events'] = events
wrows = []
for w in runs(WIN['J']):
    sp = sv = 1.0
    for m in w:
        sp *= 1 + r_m[m]
        sv *= 1 + x_raw[m]
    wrows.append({'window': [w[0], w[-1], len(w)], 'spx': sp - 1, 'silver': sv - 1, 'silverMinusSpx': sv - sp})
rep['E9_windows'] = wrows
rep['E9_windowWins'] = [sum(r['silverMinusSpx'] > 0 for r in wrows), len(wrows)]
evs = [e for e in events if e['spx6m'] is not None and e['silver6m'] is not None]
rep['E9_eventWins'] = {
    '3m': [sum(e['silver3m'] > e['spx3m'] for e in events if e['spx3m'] is not None and e['silver3m'] is not None),
           sum(1 for e in events if e['spx3m'] is not None and e['silver3m'] is not None)],
    '6m': [sum(e['silver6m'] > e['spx6m'] for e in evs), len(evs)],
}
res['reports'] = rep
res['signals'] = {k: v for k, v in SIG.items() if k in ('J', 'VO', 'JI')}

(HERE / 'results.json').write_text(json.dumps(res, ensure_ascii=False, indent=1))


def r1(v, nd=1):
    return None if v is None else round(v * 100, nd)


def srow(name, k, note=''):
    st = S[k]
    d = st['daily'] if st['daily'] else st['daily2000']
    return {'name': name, 'cagr': r1(st['full']['cagr'], 2), 'mddMonthly': r1(st['full']['mdd']),
            'mddDaily': r1(d['mdd']) if d else None, 'dailyWindow': f"{madd(d['start'][:7], 1)} 起" if d else None,
            'sharpe': round(st['full']['sharpe'], 2), 'cagr1973_1999': r1(st['h1']['cagr'], 2), 'cagr2000_2026': r1(st['h2']['cagr'], 2),
            'note': note}


G1, G2c = gates['C1'], gates['C2']
ui = {
    'id': 'L-060',
    'title': '金银比 + 波动双高：美股加仓与白银替代',
    'date': '2026-11-29',
    'status': 'fail',
    'statusText': 'C1 不通过（回撤比 M13 深 6.9 个百分点）；C2 历史未证伪，按规则仍归不通过',
    'summary': '双高后加到 1.3 倍年化更高但 2009 年回撤更深；加仓部分换白银的版本历史没被证伪，但不能确认',
    'keyFacts': [
        {'label': 'C1 年化 / 月度回撤', 'value': f"{r1(S['C1']['full']['cagr'], 2)}% / {r1(S['C1']['full']['mdd'])}%（M13 {r1(S['M13']['full']['cagr'], 2)}% / {r1(S['M13']['full']['mdd'])}%）"},
        {'label': 'C2 年化 / 月度回撤', 'value': f"{r1(S['C2']['full']['cagr'], 2)}% / {r1(S['C2']['full']['mdd'])}%"},
        {'label': '持有标普 年化 / 月度回撤', 'value': f"{r1(S['BH']['full']['cagr'], 2)}% / {r1(S['BH']['full']['mdd'])}%"},
        {'label': '只看波动 VO 相对 M13', 'value': f"{G1['G9']['deltaVO'] * 100:+.2f} 个百分点（C1 {G1['G2']['delta'] * 100:+.2f}）"},
        {'label': '底部后 6 个月白银跑赢标普', 'value': f"{rep['E9_eventWins']['6m'][0]} / {rep['E9_eventWins']['6m'][1]} 次"},
        {'label': '联合信号独立窗口', 'value': f"{G1['G8']['windows']} 个（1973–2026）"},
    ],
    'events': [{
        'trough': e['trough'], 'depth': r1(e['depth']), 'gsrPct': r1(e['pG'], 0), 'volPct': r1(e['pRV'], 0), 'vixPct': r1(e['pIV'], 0),
        'signal': e['jNear'], 'spx3m': r1(e['spx3m']), 'silver3m': r1(e['silver3m']), 'spx6m': r1(e['spx6m']), 'silver6m': r1(e['silver6m']),
    } for e in events],
    'rows': [
        srow('C1 双高后标普 1.3 倍', 'C1'),
        srow('C2 双高后 1.0 标普 + 0.3 白银', 'C2', '日度回撤只算 2000-09 起'),
        srow('M13（现行按收益目标）', 'M13'),
        srow('VO 只看波动（报告项）', 'VO', '不是候选，不能采用'),
        srow('持有标普', 'BH'),
    ],
    'caveats': [
        '历史只能证伪：金银比叠加标普的图站内早已展示，1973–2026 年数据用过约 90 次，计数阶段也已看过结果',
        '回撤按月均价计算会偏浅；日收盘口径见 mddDaily',
        'C2 的好处集中在 2008–09、2020、2025 等少数几次白银大涨，事后底部之后白银跑赢标普只有 9/21 次',
        '1973–1999 年白银只有月均价，无法核对日内回撤；Yahoo 白银为连续合约',
        '借款按国库券 + 1.5%（压力 + 3%），单边成本 0.1%，白银年费 0.5%；未计税',
        '联合信号约 5 年一次，前推确认需要几十年；只定义前推口径，不建设施',
    ],
}
(HERE / 'ui.json').write_text(json.dumps(ui, ensure_ascii=False, indent=1))


# ---------------- 终端摘要 ----------------
def pct(v, nd=2):
    return '—' if v is None else f'{v * 100:.{nd}f}%'


for k in ('C1', 'C2', 'M13', 'VO', 'BH'):
    print('MDD', k, S[k]['full']['mddPeakMonth'], '→', S[k]['full']['mddTroughMonth'])
print('replication M13/BH noCost', {k: (round(v['cagr'] * 100, 4), round(v['mdd'] * 100, 2)) for k, v in res['replication'].items()})
for k in ('C1', 'C2', 'M13', 'VO', 'BH', 'V22'):
    s = S[k]
    d = s['daily'] or {}
    d2 = s['daily2000'] or {}
    print(f"{k:4} cagr {pct(s['full']['cagr'])} mdd {pct(s['full']['mdd'])} sh {s['full']['sharpe']:.3f} | h1 {pct(s['h1']['cagr'])} h2 {pct(s['h2']['cagr'])}"
          f" | daily cagr {pct(d.get('cagr'))} mdd {pct(d.get('mdd'))} {d.get('mddDate')} | 2000+ daily {pct(d2.get('cagr'))} {pct(d2.get('mdd'))}"
          f" | avgExp {s['avgExposure']:.3f} stress {pct(s['stress']['cagr'])}")
for c in ('C1', 'C2'):
    g = gates[c]
    print(c, json.dumps({k: (v.get('pass', v.get('triggered'))) for k, v in g.items()}, ensure_ascii=False), res['verdict'][c])
    print('  G2', pct(g['G2']['delta'], 3), pct(g['G2']['deltaStress'], 3), 'G4', pct(g['G4']['h1'], 3), pct(g['G4']['h2'], 3),
          'G5', pct(g['G5']['deltaLate'], 3), 'G6 p', round(g['G6']['p'], 4), 'holm', round(g['G6']['holm'], 4),
          'null med', pct(g['G6']['nullMedian'], 3), 'G7 top', g['G7']['top']['window'], pct(g['G7']['top']['deltaWithout'], 3),
          'G10 K', round(g['G10']['K'], 3), pct(g['G10']['kCagr']), pct(g['G10']['kMdd']), 'V1', pct(g['V1']['delta1991'], 3),
          'top2', pct(g['G7']['deltaWithoutTop2'], 3), [x['window'] for x in g['G7']['all'][:3]])
vo = res['voReadings']
print('VO readings', {k: v.get('pass', v.get('triggered')) for k, v in vo.items() if isinstance(v, dict)},
      'G2', pct(vo['G2']['delta'], 3), pct(vo['G2']['deltaStress'], 3), 'G4', pct(vo['G4']['h1'], 3), pct(vo['G4']['h2'], 3),
      'G5', pct(vo['G5']['deltaLate'], 3), 'p', round(vo['G6']['p'], 4), 'G7 top', vo['G7']['top']['window'], pct(vo['G7']['top']['deltaWithout'], 3),
      'G10', round(vo['G10']['K'], 3), pct(vo['G10']['kCagr']), pct(vo['G10']['kMdd']), 'JI-like', pct(vo['V1']['delta1991'], 3))
print('G9', gates['C1']['G9'], 'G9p', gates['C2']['G9p'])
for k, v in rep.items():
    if isinstance(v, dict) and 'full' in v:
        print(k, v['label'], pct(v['full']['cagr']), pct(v['full']['mdd']), {kk: pct(vv, 3) for kk, vv in v.items() if kk.startswith('delta') or kk in ('h1', 'h2')})
print('E6 daily', rep['E6']['daily'])
print('windows J', S['C1']['windows'])
print('windows VO', S['VO']['windows'])
print('E9 window wins', rep['E9_windowWins'], 'event wins', rep['E9_eventWins'])
for w in wrows:
    print(' ', w['window'], pct(w['spx']), pct(w['silver']))
for e in events:
    print(e['trough'], pct(e['depth'], 1), e['pG'] and round(e['pG'], 2), e['pRV'] and round(e['pRV'], 2), e['pIV'] and round(e['pIV'], 2), e['jNear'], e['firstJ'],
          pct(e['spx3m'], 1), pct(e['silver3m'], 1), pct(e['spx6m'], 1), pct(e['silver6m'], 1), pct(e.get('spx6mD'), 1), pct(e.get('silver6mD'), 1))
