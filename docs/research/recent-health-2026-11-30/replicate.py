#!/usr/bin/env python3
"""L-094 第二实现：不 import run.py、modules.py、r2common.py，从原始输入独立重算关键数字，与 results.json 比对。

覆盖（SPEC 第 5 节）：v2.2 / M13 / 持有大盘、L-037 S1、L-078 R2 的 2015 年起与 2020 年起三项指标；L-057 C1 与 Bc；
BTC K1 与 B0；L-004 H00300 的 R0（相对持有的年化差与回撤差）；L-069 分段平均超额与跑赢笔数。
用法：research-py/.venv/bin/python -I docs/research/recent-health-2026-11-30/replicate.py → 同目录 replication.json
"""
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
AQR = ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"
if not AQR.exists():
    AQR = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx")
RES = json.loads((HERE / "results.json").read_text())["rules"]
SH = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
cmp = []


def check(name, mine, theirs, tol=1e-6):
    d = abs(mine - theirs)
    cmp.append({"item": name, "replicate": float(mine), "main": float(theirs), "diff": float(d), "ok": bool(d <= tol)})


def mst(r, rf):
    r, rf = np.asarray(r, float), np.asarray(rf, float)
    nav = np.cumprod(np.r_[1.0, 1 + r])
    e = r - rf
    return nav[-1] ** (12 / len(r)) - 1, (nav / np.maximum.accumulate(nav)).min() - 1, e.mean() / e.std(ddof=1) * math.sqrt(12)


# ------------------------------------------------ 美股月度
ff = pd.DataFrame(json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"], columns=["m", "x", "rf"]).set_index("m")
mkt = (ff.x + ff.rf) / 100
rf = ff.rf / 100
tiers = pd.Series({r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]})
idx_all = list(mkt.index)
prevm = {m: idx_all[i - 1] for i, m in enumerate(idx_all) if i}
share = pd.Series({m: SH[tiers[prevm[m]]] for m in idx_all if m in prevm and prevm[m] in tiers.index})


def book(ms, weights, rets, cost):
    """weights(t) → dict；每月初调回，成本 = cost × Σ|目标 − 漂移后权重|，首月 0。"""
    out, drift = [], None
    for t in ms:
        w = weights(t)
        g = sum(w[k] * rets[k][t] for k in w)
        to = 0.0 if drift is None else sum(abs(w.get(k, 0) - drift.get(k, 0)) for k in set(w) | set(drift))
        out.append(g - cost * to)
        drift = {k: w[k] * (1 + rets[k][t]) / (1 + g) for k in w}
    return pd.Series(out, index=ms)


MS = [m for m in idx_all if "1973-02" <= m <= "2026-09"]
rets = {"E": mkt, "C": rf}
B = book(MS, lambda t: {"E": share[t], "C": 1 - share[t]}, rets, 0.0005)
M13 = pd.Series({t: min(1.3, 1.3 * share[t]) * mkt[t] + (1 - min(1.3, 1.3 * share[t])) * (rf[t] + (0.015 / 12 if 1.3 * share[t] > 1 else 0)) for t in MS})
for w in ("2015", "2020"):
    ms = [t for t in MS if t >= f"{w}-01"]
    for nm, s, key, side in (("v22", B, "v22", "S"), ("M13", M13, "m13", "S"), ("H", mkt, "v22", "B")):
        c, d, sh = mst(s[ms], rf[ms])
        row = RES[key]["windows"][w][side]
        check(f"{nm} {w} 年化", c, row["cagr"]); check(f"{nm} {w} 回撤", d, row["mdd"]); check(f"{nm} {w} 夏普", sh, row["sharpe"])

# L-037 S1
kf = pd.read_csv(R / "sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv", index_col="month").drop(columns=["Other"]) / 100
SECT = sorted(kf.columns)  # 同值按代码字母序
lvl = (1 + kf).cumprod()
lvl.loc["start"] = 1.0
order_m = list(kf.index)
sel = {}
for j, m in enumerate(order_m):
    if j < 11:
        continue
    a = lvl.loc[order_m[j - 1]]
    b = lvl.loc[order_m[j - 12]] if j >= 12 else pd.Series(1.0, index=kf.columns)
    mom = a / b - 1
    sel[m] = sorted(SECT, key=lambda c: (-mom[c], c))[:3]
hold = [m for m in order_m if "1927-07" <= m <= "2026-09"]
S1, prev = [], None
for t in hold:
    s = sel[order_m[order_m.index(t) - 1]]
    w = pd.Series(0.0, index=SECT)
    w[s] = 1 / 3
    rr = kf.loc[t, SECT]
    g = float((w * rr).sum())
    tc = 0.0 if prev is None else 0.001 * float((w - prev).abs().sum())
    S1.append(g - tc - 0.001 / 12)
    prev = w * (1 + rr) / float((w * (1 + rr)).sum())
S1 = pd.Series(S1, index=hold)
for w in ("2015", "2020"):
    ms = [t for t in hold if t >= f"{w}-01"]
    c, d, sh = mst(S1[ms], rf[ms])
    row = RES["l037"]["windows"][w]["S"]
    check(f"L-037 {w} 年化", c, row["cagr"]); check(f"L-037 {w} 夏普", sh, row["sharpe"])

# L-078 R2：信号从标普日收盘独立重算，管理期货从 AQR 原文件
G = json.loads((R / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())
spx = pd.Series({d: c for d, c in G["daily"]["spx"]})
lg = np.log(spx / spx.shift(1)).fillna(0.0)
sig20 = lg.rolling(20).std(ddof=1) * math.sqrt(252) * 100
sig20.iloc[:20] = np.nan
mon = pd.Series([d[:7] for d in spx.index], index=spx.index)
rv = sig20.groupby(mon).mean().dropna()
prv = {}
rvm = list(rv.index)
for k, m in enumerate(rvm):
    win = rv.iloc[max(0, k - 119):k + 1]
    if len(win) >= 60:
        prv[m] = float((win <= rv[m]).mean())
ddd = spx / spx.rolling(252, min_periods=1).max() - 1
ddmin = ddd.groupby(mon).min()
last_day = spx.groupby(mon).apply(lambda s: s.index[-1])
mclose = spx.groupby(mon).last()
mlist = list(mclose.index)


def am(m, k):
    y, mo = map(int, m.split("-"))
    n = y * 12 + mo - 1 + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def sigm(m):
    P = any(prv.get(am(m, -k), 0) >= 0.9 for k in range(6))
    Dp = any(ddmin.get(am(m, -k), 0) <= -0.15 for k in range(6))
    days = [d for k in range(6) for d in spx.index[mon == am(m, -k)]]
    pk = np.nanmax(sig20[days].values)
    F = sig20[last_day[m]] <= 0.6 * pk
    i = mlist.index(m)
    T = mclose[m] >= mclose.iloc[i - 9:i + 1].mean()
    return P and Dp and F and T, T


SIGS, TR = [], {}
for m in [x for x in mlist if "1972-01" <= x <= "2026-10"]:
    s, t = sigm(m)
    TR[m] = t
    if s:
        SIGS.append(m)
win6 = {am(s, k) for s in SIGS for k in range(1, 7)}
ts = pd.read_excel(AQR, sheet_name=0, header=None)
hdr = ts.index[ts.iloc[:, 1].astype(str) == "TSMOM"][0]
tsm = ts.iloc[hdr + 1:, [0, 1]].dropna()
tsm = pd.Series(tsm.iloc[:, 1].astype(float).values, index=pd.to_datetime(tsm.iloc[:, 0]).dt.strftime("%Y-%m"))
MSM = [m for m in idx_all if "1987-01" <= m <= "2026-05"]
mf = {}
for t in MSM:
    h = tsm[tsm.index < t].values[-60:]
    k = min(3.0, 0.10 / (h.std(ddof=1) * math.sqrt(12)))
    mf[t] = rf[t] + k * tsm[t] - 0.015 / 12
mf = pd.Series(mf)


def wr2(t):
    e = 1.0 if (t in win6 and TR.get(am(t, -1), False)) else share[t]
    s = min(0.15, 1 - e)
    return {k: v for k, v in {"E": e, "M": s, "C": 1 - e - s}.items() if v != 0}


R2 = book(MSM, wr2, {"E": mkt, "C": rf, "M": mf}, 0.0005)
for w in ("2015", "2020"):
    ms = [t for t in MSM if t >= f"{w}-01"]
    c, d, sh = mst(R2[ms], rf[ms])
    row = RES["l078"]["windows"][w]["S"]
    check(f"L-078 R2 {w} 年化", c, row["cagr"]); check(f"L-078 R2 {w} 回撤", d, row["mdd"]); check(f"L-078 R2 {w} 夏普", sh, row["sharpe"])

# ------------------------------------------------ A 股：拼接（L-062 方式）
clean = json.loads((R / "etf-timing-confirm-2005-2026-11-28/inputs-clean.json").read_text())["series"]
l018 = json.loads((R / "etf-volume-2026-11-25/inputs.json").read_text())
extra = json.loads((R / "etf-timing-lowvol-2026-11-29/inputs-extra.json").read_text())
FAKE = {"2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"}


def stitched(code):
    src = (l018["targets"].get(code) or l018["timing"][code])["rows"]
    rows = [tuple(x) for x in clean[code]]
    rows += [(x[0], x[1]) for x in src if (d := x[0]) and "2010-12-31" < d <= "2026-11-25" and d not in FAKE]
    rows += [(x[0], x[1]) for x in extra["tail"]["series"][code] if (d := x[0]) and "2026-11-25" < d <= "2026-11-27"]
    return pd.Series({d: c for d, c in rows})


h300 = stitched("H00300")
p300, p922 = stitched("000300"), stitched("000922")
cal = list(h300.index)

# L-004 R0（H00300）
ratio = (p300 / p922).dropna()
bull = (ratio > ratio.rolling(20).mean()).where(ratio.rolling(20).count() == 20)
cl = h300.values
f_ = s_ = cl[0]
dea = 0.0
prevd = None
gold, dead = [], []
for i, c in enumerate(cl):
    if i:
        f_ += 2 / 13 * (c - f_)
        s_ += 2 / 27 * (c - s_)
    dif = f_ - s_
    dea += 0.2 * (dif - dea)
    gold.append(prevd is not None and prevd[0] <= prevd[1] and dif > dea)
    dead.append(prevd is not None and prevd[0] >= prevd[1] and dif < dea)
    prevd = (dif, dea)
cash, units, pend, bidx, lb = 1.0, 0.0, None, -1, None
eq = []
for i, d in enumerate(cal):
    if d in bull.index and not pd.isna(bull[d]):
        lb = bool(bull[d])
    isb = lb is not False
    px = cl[i]
    if pend == "buy":
        units, cash, bidx = cash * 0.999 / px, 0.0, i
    elif pend == "sell":
        cash, units = units * px * 0.999, 0.0
    pend = None
    if i >= 120:
        if not units and gold[i] and isb:
            pend = "buy"
        elif units and dead[i]:
            if bidx == i:
                pend = "sell"
            else:
                cash, units = units * px * 0.999, 0.0
    eq.append(units * px if units else cash)
eq = pd.Series(eq, index=cal)


def dwin(series, a):
    i0 = next(i for i, d in enumerate(cal) if d >= a)
    seg = series.iloc[i0 - 1:]
    nav = seg / seg.iloc[0]
    days = (date.fromisoformat(seg.index[-1]) - date.fromisoformat(seg.index[0])).days
    return nav.iloc[-1] ** (365.25 / days) - 1, (nav / nav.cummax()).min() - 1


for w in ("2015", "2020"):
    c1, d1 = dwin(eq, f"{w}-01-01")
    c0, d0 = dwin(h300, f"{w}-01-01")
    row = RES["l004"]["windows"][w]["perIndex"]["H00300"]
    check(f"L-004 H00300 {w} 年化差", c1 - c0, row["dCagr"]); check(f"L-004 H00300 {w} 回撤差", d1 - d0, row["dMdd"])

# L-057 C1 与 Bc
FW = json.loads((ROOT / "scripts/research/erp-forward/frozen-window.json").read_text())
pe = pd.Series({m: v for m, _, v in FW["lg"]})
y10 = pd.Series({m: v for m, _, v in FW["y10"]})
erp = (100 / pe - y10.reindex(pe.index)).dropna()
zz = (erp - erp.rolling(60).mean()) / erp.rolling(60).std(ddof=1)
tier = zz.dropna().apply(lambda v: 1.0 if v >= 1 else (0.5 if v <= -1 else 0.75))
c57 = h300.drop("2018-06-18")
r = c57.pct_change()
d57 = list(c57.index)
lastday = pd.Series(range(len(d57)), index=d57).groupby([d[:7] for d in d57]).max()
w = pd.Series(np.nan, index=d57)
trd = pd.Series(0.0, index=d57)
pv = None
for m in [x for x in tier.index if x <= "2026-10"]:
    i = int(lastday[m])
    if i + 2 >= len(d57):
        break
    w.iloc[i + 2:] = tier[m]
    if pv is not None:
        trd.iloc[i + 1] = abs(tier[m] - pv)
    pv = tier[m]
for wk, a in (("2015", "2015-01-01"), ("2020", "2020-01-01")):
    mask = [d >= a for d in d57]
    ww, tt, rr = w[mask], trd[mask], r[mask]
    C = ww * rr + (1 - ww) * 0.015 / 252 - ww * 0.002 / 252 - 0.001 * tt
    wb = ww.mean()
    Bc = wb * rr + (1 - wb) * 0.015 / 252 - wb * 0.002 / 252
    base = d57[d57.index(ww.index[0]) - 1]
    days = (date.fromisoformat(ww.index[-1]) - date.fromisoformat(base)).days
    for nm, s, side in (("C1", C, "S"), ("Bc", Bc, "B")):
        nav = (1 + s).cumprod()
        nav = pd.concat([pd.Series([1.0]), nav.reset_index(drop=True)])
        ex = s - 0.015 / 252
        row = RES["l057"]["windows"][wk][side]
        check(f"L-057 {nm} {wk} 年化", nav.iloc[-1] ** (365.25 / days) - 1, row["cagr"])
        check(f"L-057 {nm} {wk} 回撤", (nav / nav.cummax()).min() - 1, row["mdd"])
        check(f"L-057 {nm} {wk} 夏普", ex.mean() / ex.std(ddof=1) * math.sqrt(252), row["sharpe"])

# ------------------------------------------------ BTC：权重路径写法（不复制主实现的现金 / 数量记账）
bt = json.loads((HERE / "inputs/bitstamp_btcusd_daily.json").read_text())["rows"]
df = pd.DataFrame(bt, columns=["d", "o", "c", "v"]).set_index("d").astype(float)
ma_ok = df.c.rolling(200).mean()
st = (df.c >= ma_ok).where(ma_ok.notna())  # 无缺日，按日期顺序滚动即 L-039 写法
mark = np.where(df.v == 0, df.c, df.o)
dates = list(df.index)


def path(a, b, kind):
    i0, i1 = dates.index(a), dates.index(b)
    wgt, out, opened = 0.0, [], False
    for i in range(i0, i1):
        d = date.fromisoformat(dates[i])
        fee = 0.005 if d < date(2015, 3, 2) else 0.0025
        slip = 0.0025 if d.year == 2012 else 0.001
        tgt = (1.0 if not opened else None) if kind == "B0" else (1.0 if st.iloc[i - 1] is True or st.iloc[i - 1] == 1.0 else 0.0)
        val = 1.0
        if df.v.iloc[i] > 0 and tgt is not None:
            if tgt != wgt and abs(tgt - wgt) > 1e-13:
                if tgt > wgt:  # 买：只可能 0 → 1
                    val = 1 / ((1 + slip) * (1 + fee))
                else:
                    val = (1 - slip) * (1 - fee)
                wgt = tgt
            opened = True
        g = mark[i + 1] / mark[i]
        out.append(val * (wgt * g + (1 - wgt)) - 1)
    return np.asarray(out)


for wk, a in (("2015", "2015-01-01"), ("2020", "2020-01-01")):
    k1 = path("2012-03-05", "2026-11-26", "K1")[dates.index(a) - dates.index("2012-03-05"):]
    b0 = path("2012-03-05", "2026-11-26", "B0")[dates.index(a) - dates.index("2012-03-05"):]
    for nm, s, side in (("K1", k1, "S"), ("B0", b0, "B")):
        nav = np.cumprod(np.r_[1.0, 1 + s])
        row = RES["l039"]["windows"][wk][side]
        check(f"BTC {nm} {wk} 年化", nav[-1] ** (365 / len(s)) - 1, row["cagr"])
        check(f"BTC {nm} {wk} 回撤", (nav / np.maximum.accumulate(nav)).min() - 1, row["mdd"])

# ------------------------------------------------ L-069
ev = json.loads((ROOT / "src/features/strategy-lab/data/gsr-half-silver.json").read_text())["events"]
for wk in ("2015", "2020"):
    xs = [e["exits"]["fixed"]["slv"]["return"] - e["exits"]["fixed"]["spy"]["return"] for e in ev if e["signal"] >= f"{wk}-01-01"]
    check(f"L-069 {wk} 平均超额", sum(xs) / len(xs), RES["l069"]["windows"][wk]["excessMean"])
    check(f"L-069 {wk} 跑赢笔数", sum(x > 0 for x in xs), RES["l069"]["windows"][wk]["wins"])

out = {"items": len(cmp), "allOk": all(c["ok"] for c in cmp), "maxDiff": max(c["diff"] for c in cmp), "comparisons": cmp}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps({k: out[k] for k in ("items", "allOk", "maxDiff")}))
for c in cmp:
    if not c["ok"]:
        print("不一致", c)
