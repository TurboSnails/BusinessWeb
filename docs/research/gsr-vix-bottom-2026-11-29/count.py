#!/usr/bin/env python3
"""L-060 第 1 阶段：只数事件，不算任何收益。

口径（运行前写定，2026-11-29；运行后只允许追加报告列，不改条件）：

数据
- 金银比 GSR(m) = 世界银行月均金价 ÷ 月均银价，1968-04 起（1968-03 伦敦黄金双轨制后金价才开始浮动；1960–1967
  金价固定 35 美元、银价 1967 年以前由美国财政部压在约 1.29 美元，比值无意义）。2026-10 为最后一个完整月。
- GSR 分位 P_G(m)：m 及之前共 120 个月（含 m）里 ≤ GSR(m) 的比例；不足 60 个月不计 → 1973-03 起有读数。
  另报扩张分位（1968-04 起，至少 60 个月），只描述。
- 波动 RV(m)：标普 500 日收盘近 20 个交易日对数收益的样本标准差 × √252，取月内平均。RV 是代用，不是 VIX。
- 隐含波动 IV(m)：1986-01 至 1989-12 用 VXO，1990-01 起用 VIX，月内日收盘平均；另报月内最高。VXO 与 VIX
  是两条指数（VXO 用标普 100、旧算法，水平偏高），拼接只为描述。
- 分位 P_RV、P_IV：同 P_G 的 120 个月滚动规则（P_IV 1990-12 起有读数）。
- 「极端」：分位 ≥ 0.90（主口径）；0.80、0.95 只作计数敏感性。

美股下跌段（标普 500 价格指数日收盘，1968-01-02 至 2026-11-27）
- 折线（zigzag）法，阈值 X 对称：从前高跌 ≥ X 确认高点，从最低点反弹 ≥ X 确认低点；X = 15%、20% 各数一次。
  数据末尾仍处在下跌中的段落标为「未确认」。

近底部（召回率，回答「每次底部金银比都很高吗」）
- 底部月 m_T。报告 GSR、P_G、P_RV、IV 在 m_T 的读数，以及 [m_T−6, m_T] 内 P_G 最大值。
- 「底部附近 GSR 极端」= [m_T−3, m_T+1] 内某月 P_G ≥ 0.90；「联合极端」= 同一个月 P_G ≥ 0.90 且 P_RV ≥ 0.90。
  （m_T+1 用到了底部之后一个月，只作描述，不是可执行信号。）
- GSR 峰值时点：从高点所在月到 m_T+6 之间 GSR 最高的月份，相对 m_T 的月数（负 = 早于底部）。

信号段（精确率，回答「极端之后有多少次没有底部」）
- 信号月集合（1973-03 至 2026-10）：G = P_G ≥ 0.90；V = P_RV ≥ 0.90；J = G ∧ V；
  JI = G ∧ P_IV ≥ 0.90（1990-12 起）；GD = G ∧ 月末收盘低于此前 12 个月最高收盘 ≥ 15%（用户说的「深跌」，
  与 L-049 K2 同族，只描述）。
- 相邻信号月间隔 ≤ 3 个月合并为一段，段起点 s。
- 分类（以 ≥15% 下跌段的底部月为准，另报 ≥20%）：
  「领先」= [s, s+6] 内有底部月（信号在底部前或当月出现，6 个月内见底）；
  「滞后」= 不领先，但 [s−6, s−1] 内有底部月（底部已过才出信号）；
  「无底部」= 两者都不是（假阳性）。
- 基准率：1973-03 至 2026-04 的所有月份里，[t, t+6] 内有底部月的比例（随便挑一个月当信号的「领先」概率）。

运行后追加的报告列（2026-11-29 第一次运行后加入，不改上面任何条件）：
- 近底部只看波动的召回：nearV（[m_T−3, m_T+1] 内 P_RV ≥ 0.90）、nearVI（同窗 P_IV ≥ 0.90）——用来回答「金银比
  在波动之外有没有增量」。
- 信号集合 VI = P_IV ≥ 0.90（1990-12 起），作 JI 的只看波动对照。
- 每个信号段另报 troughInside（[s, 段末 + 3] 内的底部月），因为 G 段可以持续两三年、只按起点分类会漏掉段内底部。
- 独立危机：相邻底部月相隔 ≤ 12 个月的下跌段合并为一次危机，按危机重数召回。

不计算：任何信号之后的标普、白银或组合收益、回撤、夏普。
用法：python3 -I docs/research/gsr-vix-bottom-2026-11-29/count.py
输出：counts.json（同目录）与终端表格。
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
INP = json.loads((HERE / 'inputs.json').read_text())
PCT = 0.90
SENS = (0.80, 0.95)
WIN, MINW = 120, 60


def mkey(d):
    return d[:7]


def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


def mdiff(a, b):
    return (int(a[:4]) - int(b[:4])) * 12 + int(a[5:7]) - int(b[5:7])


def rolling_pct(series, months, win=WIN, minw=MINW, expanding=False):
    out = {}
    vals = [series.get(m) for m in months]
    for i, m in enumerate(months):
        if vals[i] is None:
            continue
        lo = 0 if expanding else max(0, i - win + 1)
        w = [v for v in vals[lo:i + 1] if v is not None]
        if len(w) >= minw:
            out[m] = sum(v <= vals[i] for v in w) / len(w)
    return out


# ---------- 月度序列 ----------
gsr = {m: g / s for m, g, s in INP['monthly']['wb'] if m >= '1968-04'}
months = sorted(gsr)
LAST_FULL = months[-1]  # 2026-10
pG = rolling_pct(gsr, months)
pGexp = rolling_pct(gsr, months, expanding=True)

spx = INP['daily']['spx']
rv_daily = {}
logs = [math.log(spx[i][1] / spx[i - 1][1]) for i in range(1, len(spx))]
for i in range(20, len(spx)):
    w = logs[i - 20:i]
    mu = sum(w) / 20
    rv_daily[spx[i][0]] = math.sqrt(sum((x - mu) ** 2 for x in w) / 19) * math.sqrt(252) * 100
acc = defaultdict(list)
for d, v in rv_daily.items():
    acc[mkey(d)].append(v)
rv = {m: sum(v) / len(v) for m, v in acc.items() if m <= LAST_FULL}
rv_months = sorted(rv)
pRV = rolling_pct(rv, rv_months)

ivd = [r for r in INP['daily']['vxo'] if r[0] < '1990-01-01'] + INP['daily']['vix']
acc = defaultdict(list)
for d, v in ivd:
    acc[mkey(d)].append(v)
iv = {m: sum(v) / len(v) for m, v in acc.items() if m <= LAST_FULL}
ivmax = {m: max(v) for m, v in acc.items()}
pIV = rolling_pct(iv, sorted(iv))

# 月末收盘与此前 12 个月最高月末收盘（GD 用）
mclose = {}
for d, c in spx:
    mclose[mkey(d)] = c
dd12 = {}
mc = sorted(mclose)
for i, m in enumerate(mc):
    if i >= 12:
        hi = max(mclose[x] for x in mc[i - 12:i + 1])
        dd12[m] = mclose[m] / hi - 1

# Yahoo 日线金银比（2000-08 起，只作核对）
gsr_y = {d: g / s for d, g, s in INP['daily']['gsrYahoo']}
acc_g, acc_s = defaultdict(list), defaultdict(list)
for d, g, s in INP['daily']['gsrYahoo']:
    acc_g[mkey(d)].append(g)
    acc_s[mkey(d)].append(s)
gsr_ym = {m: (sum(acc_g[m]) / len(acc_g[m])) / (sum(acc_s[m]) / len(acc_s[m])) for m in acc_g}
xc = [(m, gsr_ym[m], gsr[m]) for m in months if m in gsr_ym and '2000-09' <= m <= LAST_FULL]
xcheck = {
    'months': len(xc),
    'meanAbsDiff': sum(abs(a - b) for _, a, b in xc) / len(xc),
    'maxAbsDiff': max(abs(a - b) for _, a, b in xc),
    'maxAbsDiffMonth': max(xc, key=lambda r: abs(r[1] - r[2]))[0],
    'meanRelDiff': sum(abs(a / b - 1) for _, a, b in xc) / len(xc),
}


# ---------- 下跌段 ----------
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
                eps.append({'peak': hid, 'peakClose': hi, 'trough': lod, 'troughClose': lo, 'depth': lo / hi - 1, 'confirmed': True})
                mode, hi, hid = 'up', c, d
    if mode == 'down':
        eps.append({'peak': hid, 'peakClose': hi, 'trough': lod, 'troughClose': lo, 'depth': lo / hi - 1, 'confirmed': False})
    return eps


rows68 = [r for r in spx if r[0] >= '1968-01-01']
episodes = {x: zigzag(rows68, x) for x in (0.15, 0.20)}


def near_window(m, a, b):
    return [madd(m, k) for k in range(a, b + 1)]


def describe(ep):
    mT = mkey(ep['trough'])
    mP = mkey(ep['peak'])
    w6 = [pG[m] for m in near_window(mT, -6, 0) if m in pG]
    nearG = [m for m in near_window(mT, -3, 1) if pG.get(m, 0) >= PCT]
    nearJ = [m for m in near_window(mT, -3, 1) if pG.get(m, 0) >= PCT and pRV.get(m, 0) >= PCT]
    nearJI = [m for m in near_window(mT, -3, 1) if pG.get(m, 0) >= PCT and pIV.get(m, 0) >= PCT]
    nearV = [m for m in near_window(mT, -3, 1) if pRV.get(m, 0) >= PCT]
    nearVI = [m for m in near_window(mT, -3, 1) if pIV.get(m, 0) >= PCT]
    span = [m for m in months if mP <= m <= madd(mT, 6)]
    gpeak = max(span, key=lambda m: gsr[m]) if span else None
    yd = None
    if ep['trough'] in gsr_y:
        ds = sorted(gsr_y)
        i = ds.index(ep['trough'])
        yd = {'trough': gsr_y[ep['trough']], 'maxPm10d': max(gsr_y[d] for d in ds[max(0, i - 10):i + 11])}
    return {
        **{k: ep[k] for k in ('peak', 'trough', 'depth', 'confirmed')},
        'troughMonth': mT,
        'gsr': gsr.get(mT), 'pG': pG.get(mT), 'pGexp': pGexp.get(mT), 'maxPG_6m_before': max(w6) if w6 else None,
        'rv': rv.get(mT), 'pRV': pRV.get(mT), 'iv': iv.get(mT), 'ivMax': ivmax.get(mT), 'pIV': pIV.get(mT),
        'nearGsrExtreme': bool(nearG), 'nearGsrMonths': nearG,
        'nearJoint': bool(nearJ), 'nearJointIV': bool(nearJI) if mT >= '1990-12' else None,
        'nearV': bool(nearV), 'nearVI': bool(nearVI) if mT >= '1990-12' else None,
        'gsrPeakMonth': gpeak, 'gsrPeak': gsr.get(gpeak), 'gsrPeakLagMonths': mdiff(gpeak, mT) if gpeak else None,
        'yahooDaily': yd,
    }


desc = {str(x): [describe(e) for e in eps] for x, eps in episodes.items()}
for x, ds in desc.items():
    cid = 0
    for i, d in enumerate(ds):
        if i and mdiff(d['troughMonth'], ds[i - 1]['troughMonth']) > 12:
            cid += 1
        d['crisis'] = cid


def recall(x, key, since='1973-03'):
    ds = [d for d in desc[x] if d['troughMonth'] >= since]
    crises = defaultdict(list)
    for d in ds:
        crises[d['crisis']].append(bool(d[key]))
    return {'episodes': [sum(bool(d[key]) for d in ds), len(ds)], 'crises': [sum(any(v) for v in crises.values()), len(crises)]}


recalls = {x: {k: recall(x, k) for k in ('nearGsrExtreme', 'nearJoint', 'nearV')} for x in desc}
for x in desc:
    recalls[x]['nearJointIV_1990'] = recall(x, 'nearJointIV', '1990-12')
    recalls[x]['nearVI_1990'] = recall(x, 'nearVI', '1990-12')
    recalls[x]['nearGsrExtreme_1990'] = recall(x, 'nearGsrExtreme', '1990-12')

# ---------- 信号段 ----------
valid = [m for m in months if m in pG and m <= LAST_FULL]  # 1973-03 … 2026-10


def sets(th):
    return {
        'G': [m for m in valid if pG[m] >= th],
        'V': [m for m in valid if pRV.get(m, -1) >= th],
        'J': [m for m in valid if pG[m] >= th and pRV.get(m, -1) >= th],
        'JI': [m for m in valid if m in pIV and pG[m] >= th and pIV[m] >= th],
        'GD': [m for m in valid if pG[m] >= th and dd12.get(m, 0) <= -0.15],
        'VI': [m for m in valid if m in pIV and pIV[m] >= th],
    }


def cluster(ms, gap=3):
    out = []
    for m in ms:
        if out and mdiff(m, out[-1][-1]) <= gap:
            out[-1].append(m)
        else:
            out.append([m])
    return out


def classify(group, troughs):
    s = group[0]
    lead = [t for t in troughs if 0 <= mdiff(t, s) <= 6]
    late = [t for t in troughs if -6 <= mdiff(t, s) <= -1]
    inside = [t for t in troughs if 0 <= mdiff(t, s) and mdiff(t, group[-1]) <= 3]
    return ('lead' if lead else 'late' if late else 'none'), (lead or late or [None])[0], inside


def signal_table(th):
    out = {}
    for name, ms in sets(th).items():
        groups = cluster(ms)
        res = {}
        for x in ('0.15', '0.2'):
            tm = [mkey(e['trough']) for e in desc[x]]
            rows = []
            for g in groups:
                cls, ref, inside = classify(g, tm)
                rows.append({'start': g[0], 'end': g[-1], 'months': len(g), 'class': cls, 'trough': ref,
                             'troughInside': inside,
                             'maxGsr': max(gsr[m] for m in g), 'dd12AtStart': dd12.get(g[0]),
                             'pRVAtStart': pRV.get(g[0])})
            cnt = {c: sum(r['class'] == c for r in rows) for c in ('lead', 'late', 'none')}
            cnt['withTroughInside'] = sum(bool(r['troughInside']) for r in rows)
            res[x] = {'episodes': rows, 'counts': cnt}
        out[name] = {'months': len(ms), 'groups': len(groups), 'byThreshold': res}
    return out


signals = {str(th): signal_table(th) for th in (PCT, *SENS)}

base = {}
for x in ('0.15', '0.2'):
    tm = [mkey(e['trough']) for e in desc[x]]
    rng = [m for m in valid if m <= madd(LAST_FULL, -6)]
    base[x] = {
        'leadBaseRate': sum(any(0 <= mdiff(t, m) <= 6 for t in tm) for m in rng) / len(rng),
        'nearBaseRate_m3p1': sum(any(-1 <= mdiff(t, m) <= 3 for t in tm) for m in rng) / len(rng),
        'months': len(rng),
    }
# 「底部附近 GSR 极端」的基准：任选一个月，其 [m−3, m+1] 内有 P_G ≥ 0.90 的比例
gext = set(sets(PCT)['G'])
jext = set(sets(PCT)['J'])
base['nearGsrExtremeAnyMonth'] = sum(any(madd(m, k) in gext for k in range(-3, 2)) for m in valid) / len(valid)
base['nearJointAnyMonth'] = sum(any(madd(m, k) in jext for k in range(-3, 2)) for m in valid) / len(valid)
base['shareMonthsG'] = len(gext) / len(valid)
base['shareMonthsJ'] = len(jext) / len(valid)
vext = set(sets(PCT)['V'])
base['nearVAnyMonth'] = sum(any(madd(m, k) in vext for k in range(-3, 2)) for m in valid) / len(valid)
base['shareMonthsV'] = len(vext) / len(valid)
v90 = [m for m in valid if m >= '1990-12']
viext, jiext = set(sets(PCT)['VI']), set(sets(PCT)['JI'])
base['since1990'] = {
    'months': len(v90),
    'shareMonthsVI': len(viext) / len(v90), 'shareMonthsJI': len(jiext) / len(v90),
    'nearVIAnyMonth': sum(any(madd(m, k) in viext for k in range(-3, 2)) for m in v90) / len(v90),
    'nearJIAnyMonth': sum(any(madd(m, k) in jiext for k in range(-3, 2)) for m in v90) / len(v90),
    'nearGAnyMonth': sum(any(madd(m, k) in gext for k in range(-3, 2)) for m in v90) / len(v90),
}

out = {
    'note': '只数事件，不含任何收益。口径见 count.py 头部。',
    'inputsSha256': __import__('hashlib').sha256((HERE / 'inputs.json').read_bytes()).hexdigest(),
    'validRange': [valid[0], valid[-1], len(valid)],
    'xcheckYahooVsWorldBank': xcheck,
    'drawdowns': desc,
    'signals': signals,
    'baseRates': base,
    'recalls': recalls,
    'monthly': {m: {'gsr': round(gsr[m], 3), 'pG': pG.get(m), 'pRV': pRV.get(m), 'pIV': pIV.get(m),
                    'iv': iv.get(m), 'rv': rv.get(m), 'dd12': dd12.get(m)} for m in months},
}
(HERE / 'counts.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))


def f(v, nd=2, pct=False):
    if v is None:
        return '—'
    return f'{v * 100:.0f}' if pct else f'{v:.{nd}f}'


print('valid', out['validRange'], 'xcheck', {k: (round(v, 4) if isinstance(v, float) else v) for k, v in xcheck.items()})
for x in ('0.15', '0.2'):
    print(f'\n== drawdowns ≥{x}')
    print('peak       trough     depth  conf  gsr   pG  pGexp maxPG6 pRV  iv    ivMax pIV  nearG nearJ nearJI gPeakLag')
    for d in desc[x]:
        print(f"{d['peak']} {d['trough']} {d['depth'] * 100:6.1f} {'Y' if d['confirmed'] else 'N':>4} {f(d['gsr'], 1):>5} {f(d['pG'], pct=True):>4} "
              f"{f(d['pGexp'], pct=True):>5} {f(d['maxPG_6m_before'], pct=True):>6} {f(d['pRV'], pct=True):>4} {f(d['iv'], 1):>5} "
              f"{f(d['ivMax'], 1):>5} {f(d['pIV'], pct=True):>4} {str(d['nearGsrExtreme'])[0]:>5} {str(d['nearJoint'])[0]:>5} "
              f"{str(d['nearJointIV'])[0] if d['nearJointIV'] is not None else '—':>6} {d['gsrPeakLagMonths']:>4} {d['gsrPeakMonth']}")
for th in ('0.9',) + tuple(str(s) for s in SENS):
    print(f'\n== signals pct≥{th}')
    for name, s in signals[th].items():
        c15, c20 = s['byThreshold']['0.15']['counts'], s['byThreshold']['0.2']['counts']
        print(f"{name:3} months {s['months']:3} groups {s['groups']:2} | ≥15% lead/late/none {c15['lead']}/{c15['late']}/{c15['none']} inside {c15['withTroughInside']} | ≥20% {c20['lead']}/{c20['late']}/{c20['none']} inside {c20['withTroughInside']}")
print('\nbase', json.dumps(base))
print('\nrecalls [hit, total]', json.dumps(recalls, indent=1))
print('\n== G episodes (pct≥0.90), ≥15% classification')
for r in signals['0.9']['G']['byThreshold']['0.15']['episodes']:
    print(r['start'], r['end'], r['months'], r['class'], r['trough'], f"maxGSR {r['maxGsr']:.1f}", f"dd12 {f(r['dd12AtStart'], pct=True)}", f"pRV {f(r['pRVAtStart'], pct=True)}")
print('\n== J episodes (pct≥0.90), ≥15% classification')
for r in signals['0.9']['J']['byThreshold']['0.15']['episodes']:
    print(r['start'], r['end'], r['months'], r['class'], r['trough'], f"maxGSR {r['maxGsr']:.1f}", f"dd12 {f(r['dd12AtStart'], pct=True)}")
print('\n== VI episodes (pct≥0.90), ≥15% classification')
for r in signals['0.9']['VI']['byThreshold']['0.15']['episodes']:
    print(r['start'], r['end'], r['months'], r['class'], r['trough'], r['troughInside'], f"dd12 {f(r['dd12AtStart'], pct=True)}")
print('\n== V episodes (pct≥0.90), ≥15% classification')
for r in signals['0.9']['V']['byThreshold']['0.15']['episodes']:
    print(r['start'], r['end'], r['months'], r['class'], r['trough'], f"dd12 {f(r['dd12AtStart'], pct=True)}")
print('\n== JI episodes (pct≥0.90), ≥15% classification')
for r in signals['0.9']['JI']['byThreshold']['0.15']['episodes']:
    print(r['start'], r['end'], r['months'], r['class'], r['trough'], f"maxGSR {r['maxGsr']:.1f}", f"dd12 {f(r['dd12AtStart'], pct=True)}")
print(file=sys.stderr)
