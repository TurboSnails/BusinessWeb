#!/usr/bin/env python3
"""L-074 计数（SPEC 冻结前运行）：只数信号月份与窗口，不读任何收益、不算任何业绩。

口径（运行前写定）：
- 日度 20 日已实现波动 σ（与 L-060 相同：最近 20 个对数收益的样本标准差 × √252 × 100）。
- pRV(m)：月内 σ 均值在含当月最近 120 个月中的分位（至少 60 个月），L-060 原样。
- 恐慌 P(m)：m−5…m 中任一月 pRV ≥ 0.90。
- 峰值 Pk(m)：m−5…m 全部交易日 σ 的最大值。
- 消退 F(m, X)：m 月最后一个交易日的 σ ≤ (1 − X) × Pk(m)。
- 趋势 T(m)：m 月最后收盘 ≥ 含当月最近 10 个月末收盘的均值。
- 信号 S = P ∧ F(0.40) ∧ T；持有窗口 = 信号月后第 2 至第 7 个月（与 L-060 相同）。
输出只到终端，不写文件。
"""
import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
G = json.loads((ROOT / 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json').read_text())
RO = json.loads((ROOT / 'docs/research/return-objective-2026-11-28/inputs.json').read_text())


def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


def mrange(a, b):
    out, m = [], a
    while m <= b:
        out.append(m)
        m = madd(m, 1)
    return out


MAIN = mrange('1973-03', '2026-10')
spx = G['daily']['spx']
sig_d = {}
logs = [math.log(spx[j][1] / spx[j - 1][1]) for j in range(1, len(spx))]
for i in range(20, len(spx)):
    w = logs[i - 20:i]
    mu = sum(w) / 20
    sig_d[spx[i][0]] = math.sqrt(sum((x - mu) ** 2 for x in w) / 19) * math.sqrt(252) * 100
by_m = defaultdict(list)
for d, s in sig_d.items():
    by_m[d[:7]].append((d, s))
months = sorted(by_m)
rv = {m: sum(s for _, s in by_m[m]) / len(by_m[m]) for m in months}
pRV = {}
for i, m in enumerate(months):
    w = [rv[x] for x in months[max(0, i - 119):i + 1]]
    if len(w) >= 60:
        pRV[m] = sum(v <= rv[m] for v in w) / len(w)
mclose = {}
for d, c in spx:
    mclose[d[:7]] = c
mc = sorted(mclose)


def trend(m):
    i = mc.index(m)
    return mclose[m] >= sum(mclose[x] for x in mc[i - 9:i + 1]) / 10


def panic(m):
    return any(pRV.get(madd(m, -k), 0) >= 0.90 for k in range(6))


def fade(m, X):
    pk = max(s for k in range(6) for _, s in by_m.get(madd(m, -k), []))
    return by_m[m][-1][1] <= (1 - X) * pk


def runs(win):
    out = []
    for m in MAIN:
        if m in win:
            if out and out[-1][-1] == madd(m, -1):
                out[-1].append(m)
            else:
                out.append([m])
    return out


tier = dict(RO['monthly']['timeline'])
for label, fn in (
    ('S 主信号 P∧F0.40∧T', lambda m: panic(m) and fade(m, 0.40) and trend(m)),
    ('无趋势 P∧F0.40', lambda m: panic(m) and fade(m, 0.40)),
    ('P∧F0.30∧T', lambda m: panic(m) and fade(m, 0.30) and trend(m)),
    ('P∧F0.50∧T', lambda m: panic(m) and fade(m, 0.50) and trend(m)),
    ('只看恐慌 P', panic),
):
    sm = [m for m in MAIN if fn(m)]
    win = {madd(s, k) for s in sm for k in range(2, 8)} & set(MAIN)
    rs = runs(win)
    print(f'{label}: 信号月 {len(sm)}，窗口月 {len(win)}，独立窗口 {len(rs)}')
    for r in rs:
        print('   ', r[0], '至', r[-1], len(r), '窗口首月 v2.2 档位', tier.get(madd(r[0], -2)))

# ---- 第二次计数（同样只数窗口）：加「深跌」条件 D(m)：m−5…m 内任一交易日收盘比此前 252 个交易日最高收盘低 ≥ 15%
closes = [c for _, c in spx]
dates = [d for d, _ in spx]
dd_m = defaultdict(float)
for i in range(len(spx)):
    v = closes[i] / max(closes[max(0, i - 251):i + 1]) - 1
    dd_m[dates[i][:7]] = min(dd_m[dates[i][:7]], v)


def deep(m, th=-0.15):
    return any(dd_m.get(madd(m, -k), 0) <= th for k in range(6))


print('---- 加深跌条件')
for label, fn in (
    ('P∧D15∧F0.40', lambda m: panic(m) and deep(m) and fade(m, 0.40)),
    ('P∧D15∧F0.40∧T', lambda m: panic(m) and deep(m) and fade(m, 0.40) and trend(m)),
    ('P∧D20∧F0.40', lambda m: panic(m) and deep(m, -0.20) and fade(m, 0.40)),
    ('P∧D15∧F0.30', lambda m: panic(m) and deep(m) and fade(m, 0.30)),
    ('P∧D15∧F0.50', lambda m: panic(m) and deep(m) and fade(m, 0.50)),
):
    sm = [m for m in MAIN if fn(m)]
    win = {madd(s, k) for s in sm for k in range(2, 8)} & set(MAIN)
    rs = runs(win)
    print(f'{label}: 信号月 {len(sm)}，窗口月 {len(win)}，独立窗口 {len(rs)}')
    for r in rs:
        print('   ', r[0], '至', r[-1], len(r), '档位', tier.get(madd(r[0], -2)))
