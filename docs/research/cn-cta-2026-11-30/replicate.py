"""L-101 第二实现（不 import run.py）：pandas 独立读原始文件、算月末与方向、逐月记账，重算关键数字 → replication.json。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-cta-2026-11-30/replicate.py
"""
import gzip
import json
import math
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = pd.Timestamp("2026-11-27")

nh_in = json.loads((HERE / "inputs.json").read_text())
l092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
l082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())


def ser(rows):
    s = pd.Series({pd.Timestamp(d): float(v) for d, v, *_ in rows}).sort_index()
    return s[s.index <= END]


h = ser(l092["csi_H00300"]).drop(pd.Timestamp("2018-06-18"))
cal = h.index
g = ser(l092["em_000012"]).reindex(cal)
nh_raw = ser(nh_in["gateway"]["NHCI"])
nh = nh_raw.reindex(cal)
assert not g.isna().any() and not nh.isna().any()

# 现金：严格早于当日的最近一个 Shibor；2006-10-09 前用定期存款利率
shib = pd.Series({pd.Timestamp(d): r for d, r in l082["series"]["shibor_3m"]["rows"] if r is not None}).sort_index()
vals = []
si = shib.index
for d in cal:
    k = si.searchsorted(d, side="left") - 1
    last = shib.iloc[k] if k >= 0 else None
    if d < pd.Timestamp("2006-10-09") or last is None:
        rate = 1.71 if d <= pd.Timestamp("2006-08-18") else 1.80
    else:
        rate = last
    vals.append(rate / 100 / 252)
cash = pd.Series(vals, index=cal)
cash.iloc[0] = 0.0

rh = h.pct_change().fillna(0.0)
rg = g.pct_change().fillna(0.0)
rn = nh.pct_change().fillna(0.0)

# 月末
ym = cal.to_period("M")
me_mask = pd.Series(ym, index=cal) != pd.Series(ym, index=cal).shift(-1)
me_dates = cal[me_mask.values]
start = pd.Timestamp("2005-06-30")
reb = [d for d in me_dates if start <= d < cal[-1]]
assert len(reb) == 257

# 南华月末序列：2004-06～2004-11 用南华自己的月末，之后用日历月末
own = nh_raw[nh_raw.index < pd.Timestamp("2004-12-01")]
own_me = own.groupby(own.index.to_period("M")).last()
cal_me = nh.loc[me_dates]
cal_me.index = cal_me.index.to_period("M")
me_series = pd.concat([own_me, cal_me])
assert me_series.index.is_unique
first_val = nh_raw.iloc[0]


def ret_at(period, lb=12):
    k = me_series.index.get_loc(period)
    base = me_series.iloc[k - lb] if k - lb >= 0 else first_val
    return me_series.iloc[k] / base - 1


def sgn(x):
    return 1.0 if x > 0 else (-1.0 if x < 0 else 0.0)


dirs = np.array([sgn(ret_at(d.to_period("M"))) for d in reb])
dirs_lag = np.array([sgn(ret_at(d.to_period("M") - 1)) for d in reb])

KS, KB, KF, RHO, MRG = 0.001, 0.0005, 0.0005, 0.004, 0.20
pos = {d: i for i, d in enumerate(cal)}
RH, RG, RN, CS = rh.values, rg.values, rn.values, cash.values


def book(kind, dseq, mult=1.0):
    """逐月记账。kind: H / B / K / C1 / C2。返回日收益 Series（2005-07-01 起）。"""
    ks, kb, kf, rho = KS * mult, KB * mult, KF * mult, RHO * mult
    if kind == "H":
        ks = kb = kf = rho = 0.0
    E = Gv = Zc = Fv = Nn = 0.0
    V = 1.0
    rets = []
    for m, d0 in enumerate(reb):
        i0 = pos[d0]
        s = dseq[m]
        # 目标
        if kind == "H":
            tE, tG, tZ, tF, tN = 1.0, 0, 0, 0, 0
        elif kind == "B":
            tE, tG, tZ, tF, tN = 0.7, 0.3, 0, 0, 0
        elif kind == "K":
            tE, tG, tZ, tF, tN = 0.7, 0, 0.3, 0, 0
        elif kind == "C1":
            tE, tG, tZ, tF, tN = 0.7, 0, 0, 0.3, 0.3 * s
        else:
            tE, tG, tZ, tF, tN = (0.7, 0, 0, 0.3, 0.3) if s > 0 else (0.7, 0.3, 0, 0, 0)
        c = ks * abs(tE * V - E) + kb * abs(tG * V - Gv) + kf * abs(tN * V - Nn)
        Vp = V - c
        # 调仓成本记在调仓当日：修正调仓日（上一段最后一天）的收益
        if m > 0:
            rets[-1] = (1 + rets[-1]) * Vp / V - 1
        E, Gv, Zc, Fv, Nn = tE * Vp, tG * Vp, tZ * Vp, tF * Vp, tN * Vp
        i1 = pos[reb[m + 1]] if m + 1 < len(reb) else len(cal) - 1
        Vd = Vp if m > 0 else 1.0  # 起点：净值从建仓前的 1 起算
        for t in range(i0 + 1, i1 + 1):
            E *= 1 + RH[t]
            Gv *= 1 + RG[t]
            Zc *= 1 + CS[t]
            Fv = Fv + Nn * RN[t] + max(Fv - MRG * abs(Nn), 0.0) * CS[t] - rho * abs(Nn) / 252
            Nn *= 1 + RN[t]
            Vt = E + Gv + Zc + Fv
            rets.append(Vt / Vd - 1)
            Vd = Vt
        V = Vd
    idx = cal[pos[reb[0]] + 1:]
    return pd.Series(rets, index=idx)


def st(r, lo, hi=END):
    rr = r[(r.index >= pd.Timestamp(lo)) & (r.index <= hi)]
    base = cal[cal.get_loc(rr.index[0]) - 1]
    nav = np.concatenate([[1.0], (1 + rr).cumprod().values])
    D = (rr.index[-1] - base).days
    ann = nav[-1] ** (365.25 / D) - 1
    mdd = (nav / np.maximum.accumulate(nav) - 1).min()
    ex = rr.values - cash.reindex(rr.index).values
    sh = ex.mean() / ex.std(ddof=1) * math.sqrt(252)
    return {"ann": float(ann), "mdd": float(mdd), "sharpe": float(sh)}


KINDS = ["H", "B", "K", "C1", "C2"]
base = {k: book(k, dirs) for k in KINDS}
lag = {k: book(k, dirs_lag) for k in ("B", "C1", "C2")}
x2 = {k: book(k, dirs, 2.0) for k in ("B", "C1", "C2")}

OUT = {}
for w, (lo, hi) in {"main": ("2005-07-01", END), "half1": ("2005-07-01", pd.Timestamp("2015-12-31")), "half2": ("2016-01-04", END),
                    "r6_2015": ("2015-01-05", END), "from_2020": ("2020-01-02", END), "from_2023": ("2023-01-03", END)}.items():
    OUT[w] = {k: st(base[k], lo, hi) for k in KINDS}
OUT["lag_main"] = {k: st(lag[k], "2005-07-01") for k in lag}
OUT["x2_main"] = {k: st(x2[k], "2005-07-01") for k in x2}

# R3
M = len(reb)
mdd0, ann0 = OUT["main"]["C1"]["mdd"], OUT["main"]["C2"]["ann"]
cnt1 = cnt2 = 0
ks_ = range(12, M - 12 + 1)
for k in ks_:
    d2 = np.array([dirs[(i + k) % M] for i in range(M)])
    if st(book("C1", d2), "2005-07-01")["mdd"] >= mdd0 - 1e-12:  # 浮点并列算作 ≥（CLARIFY-1）
        cnt1 += 1
    if st(book("C2", d2), "2005-07-01")["ann"] >= ann0 - 1e-12:
        cnt2 += 1
K = len(ks_)
OUT["R3"] = {"p_C1": (1 + cnt1) / (K + 1), "p_C2": (1 + cnt2) / (K + 1)}

# R4
rr = {k: base[k][base[k].index >= pd.Timestamp("2005-07-01")] for k in ("H", "B", "C1", "C2")}
navH = np.concatenate([[1.0], (1 + rr["H"]).cumprod().values])
segs, pk, pv, tk, tv = [], 0, 1.0, 0, 1.0
for t in range(1, len(navH)):
    v = navH[t]
    if v >= pv:
        if tv / pv - 1 <= -0.2:
            segs.append((pk, tk))
        pk, pv, tk, tv = t, v, t, v
    elif v < tv:
        tk, tv = t, v
if tv / pv - 1 <= -0.2:
    segs.append((pk, tk))


def contrib(a, b):
    c1 = np.prod(1 + rr["C1"].values[a:b])
    bb = np.prod(1 + rr["B"].values[a:b])
    return math.log(c1) - math.log(bb)


a, b = max(segs, key=lambda s: contrib(*s))
keep = np.ones(len(rr["C1"]), bool)
keep[a:b] = False


def mdd_arr(x):
    nav = np.concatenate([[1.0], np.cumprod(1 + x)])
    return float((nav / np.maximum.accumulate(nav) - 1).min())


OUT["R4_C1_mdd_diff"] = (mdd_arr(rr["C1"].values[keep]) - mdd_arr(rr["B"].values[keep])) * 100
yrs = rr["C2"].index.year
yd = {y: math.log(np.prod(1 + rr["C2"].values[yrs == y])) - math.log(np.prod(1 + rr["B"].values[yrs == y])) for y in sorted(set(yrs))}
by = max(yd, key=yd.get)
kp = yrs != by


def a252(x):
    return float(np.prod(1 + x) ** (252 / len(x)) - 1)


OUT["R4_C2"] = {"year": int(by), "ann_diff": (a252(rr["C2"].values[kp]) - a252(rr["B"].values[kp])) * 100}

(HERE / "replication.json").write_text(json.dumps(OUT, ensure_ascii=False, indent=1))

# 与主实现比对
res = json.loads((HERE / "results.json").read_text())
diffs = []


def cmp(name, a_, b_):
    rel = abs(a_ - b_) / max(1e-12, abs(b_))
    diffs.append((rel, name, a_, b_))


for w in ("main", "half1", "half2", "r6_2015", "from_2020", "from_2023"):
    for k in KINDS:
        for f in ("ann", "mdd", "sharpe"):
            cmp(f"{w}.{k}.{f}", OUT[w][k][f], res["table"][w][k][f])
for k in ("B", "C1", "C2"):
    for f in ("ann", "mdd", "sharpe"):
        cmp(f"lag.{k}.{f}", OUT["lag_main"][k][f], res["lag"]["main"][k][f])
        cmp(f"x2.{k}.{f}", OUT["x2_main"][k][f], res["cost_x2"]["main"][k][f])
cmp("R4_C1", OUT["R4_C1_mdd_diff"], res["gates"]["C1"]["R4"]["mdd_diff"])
cmp("R4_C2", OUT["R4_C2"]["ann_diff"], res["gates"]["C2"]["R4"]["ann_diff"])
p_same = OUT["R3"]["p_C1"] == res["gates"]["C1"]["R3"]["p"] and OUT["R3"]["p_C2"] == res["gates"]["C2"]["R3"]["p"]
assert str(by) == res["gates"]["C2"]["R4"]["removed_year"]
mx = max(diffs)
summary = {"n_numbers": len(diffs) + 2, "max_rel_diff": mx[0], "worst": mx[1], "p_values_identical": p_same, "ok": mx[0] <= 1e-9 and p_same}
OUT["compare"] = summary
(HERE / "replication.json").write_text(json.dumps(OUT, ensure_ascii=False, indent=1))
print(json.dumps(summary, ensure_ascii=False))
