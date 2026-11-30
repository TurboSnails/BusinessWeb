"""L-102 主实现：按 SPEC.md（冻结 0d5099a4）计算 C1 相对估值（防守型）与 C2 12 个月相对动量（进攻型）。
用法：<research-py venv python> -I run.py  → results.json"""
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parent
blob = gzip.open(D / "inputs.json.gz").read()
man = json.load(open(D / "inputs-manifest.json"))
assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照校验失败"
raw = json.loads(blob)
P = pd.Period
M0, M1 = P("2007-04", "M"), P("2026-10", "M")
MAIN = pd.period_range(M0, M1, freq="M")
KAPPA, FA, FU = 0.0015, 0.0020, 0.0100


def daily(key, col=1):
    rows = [(pd.Timestamp(r[0]), r[col]) for r in raw[key] if r[col] not in (None, "", "-")]
    return pd.Series({d: float(v) for d, v in rows}).sort_index()


def month_end(s):
    return s.groupby(s.index.to_period("M")).last()


# ---------- 月度序列 ----------
A = month_end(daily("csi_h00300"))
S = month_end(daily("yh_sp500tr"))
X = month_end(daily("fred_dexchus"))
SX = (S * X).dropna()
GSPC = month_end(daily("yh_gspc"))
PE_CN = pd.Series({P(r[0][:7], "M"): float(r[1]) for r in raw["lg_pe_csi300"]}).sort_index()
PE_CS = month_end(daily("csi_000300", 2))  # 中证官网滚动 PE（V1）
PE_CS = PE_CS.reindex(pd.period_range(PE_CS.index[0], PE_CS.index[-1], freq="M")).ffill()  # CLARIFY-1：2012-01/02 无值沿用上月
sh = pd.DataFrame(raw["shiller"], columns=["m", "P", "D", "E", "CPI"])
sh.index = pd.PeriodIndex(sh.m, freq="M")
E_US = sh.E.astype(float)
ir = pd.Series({P(r[0][:7], "M"): float(r[1]) for r in raw["fred_ir3tib01cnm156n"]}).sort_index()
ir = ir.reindex(pd.period_range(ir.index[0], M1, freq="M")).ffill()
CASH = (ir.shift(1) / 1200)


def legs(fa=FA, fu=FU, us=None):
    a = A / A.shift(1) - 1 - fa / 12
    u = (us if us is not None else SX)
    u = u / u.shift(1) - 1 - fu / 12
    return a, u


def port(w, a, u, months, kappa=KAPPA):
    """w: 收益月 → A 股目标比例。返回净收益序列（第一个月不计成本）。"""
    out, dprev = [], None
    for t in months:
        wt = float(w[t])
        g = wt * a[t] + (1 - wt) * u[t]
        cost = 0.0 if dprev is None else kappa * 2 * abs(wt - dprev)
        out.append(g - cost)
        dprev = wt * (1 + a[t]) / (1 + g)
    return pd.Series(out, index=months)


def stats(r):
    r = r.dropna()
    n = len(r)
    nav = np.cumprod(1 + r.values)
    ann = nav[-1] ** (12 / n) - 1
    peak = np.maximum.accumulate(np.concatenate([[1.0], nav]))
    mdd = (np.concatenate([[1.0], nav]) / peak - 1).min()
    ex = r.values - CASH.reindex(r.index).values
    sharpe = ex.mean() / r.values.std(ddof=1) * np.sqrt(12)
    return {"n": n, "ann": ann * 100, "mdd": mdd * 100, "sharpe": sharpe, "vol": r.values.std(ddof=1) * np.sqrt(12) * 100,
            "cum": (nav[-1] - 1) * 100}


def const_w(x, months):
    return pd.Series(x, index=months)


# ---------- 信号 ----------
def pe_us(t, lag=4):
    return GSPC[t] / E_US[t - lag]


def rolling_median_signal(v, start=P("2005-04", "M"), win=60, minn=24):
    """v: 信号月 → 值；返回 信号月 → (v > 最近 min(60,n) 个值的中位数)。"""
    v = v[v.index >= start].dropna()
    out = {}
    vals = list(v.items())
    for i, (t, x) in enumerate(vals):
        n = i + 1
        if n < minn:
            continue
        wv = [y for _, y in vals[max(0, n - win):n]]
        out[t] = (x, float(np.median(wv)), sorted(wv))
    return out


sig_months = pd.period_range(P("2005-04", "M"), M1, freq="M")
V = pd.Series({t: np.log(pe_us(t)) - np.log(PE_CN[t]) for t in sig_months})
RM = rolling_median_signal(V)
C1_sig = pd.Series({t: (0.7 if x > med else 0.3) for t, (x, med, _) in RM.items()})


def mom(t, k=12, skip=0):
    return (A[t - skip] / A[t - k] - 1) - (SX[t - skip] / SX[t - k] - 1)


mom_months = pd.period_range(P("2005-12", "M"), M1, freq="M")
MOM = pd.Series({t: mom(t) for t in mom_months})
C2_sig = pd.Series({t: (0.7 if m > 0 else 0.3) for t, m in MOM.items()})


def to_w(sig, months, lag=1, fill=None):
    w = {}
    for t in months:
        s = t - lag
        if s in sig.index:
            w[t] = sig[s]
        elif fill is not None:
            w[t] = fill
        else:
            raise KeyError(f"no signal for {t}")
    return pd.Series(w)


a, u = legs()
w1, w2 = to_w(C1_sig, MAIN), to_w(C2_sig, MAIN)
assert MAIN[0] - 1 == P("2007-03", "M") and min(C1_sig.index) == P("2007-03", "M")

R = {
    "A": a.reindex(MAIN), "U": u.reindex(MAIN),
    "B": port(const_w(0.5, MAIN), a, u, MAIN),
    "C1": port(w1, a, u, MAIN), "C2": port(w2, a, u, MAIN),
}
wbar1 = float(w1.mean())
R["K"] = port(const_w(wbar1, MAIN), a, u, MAIN)
ST = {k: stats(v) for k, v in R.items()}


def diff(c, b):
    sc, sb = stats(c), stats(b)
    return {"dann": sc["ann"] - sb["ann"], "dmdd": sc["mdd"] - sb["mdd"], "dsharpe": sc["sharpe"] - sb["sharpe"],
            "c": sc, "b": sb}


main = {"C1": diff(R["C1"], R["B"]), "C2": diff(R["C2"], R["B"])}
gates = {}
gates["C1"] = {"D1": main["C1"]["dmdd"] >= 3.0, "D2": main["C1"]["dann"] >= -0.5,
               "D3": ST["C1"]["ann"] > ST["K"]["ann"]}
gates["C2"] = {"O1": main["C2"]["dann"] >= 1.0, "O2": main["C2"]["dmdd"] >= -3.0,
               "O3": ST["C2"]["sharpe"] >= ST["B"]["sharpe"]}

# R1 两半
H1 = pd.period_range(M0, P("2017-01", "M"), freq="M")
H2 = pd.period_range(P("2017-02", "M"), M1, freq="M")
assert len(H1) == 118 and len(H2) == 117
halves = {c: [diff(R[c].reindex(h), R["B"].reindex(h)) for h in (H1, H2)] for c in ("C1", "C2")}
r1 = {"C1": all(h["dmdd"] > 0 and h["dann"] >= -1.0 for h in halves["C1"]),
      "C2": all(h["dann"] > 0 and h["dmdd"] >= -6.0 for h in halves["C2"])}

# R2 晚一期
w1L, w2L = to_w(C1_sig, MAIN, lag=2, fill=0.5), to_w(C2_sig, MAIN, lag=2)
late = {"C1": diff(port(w1L, a, u, MAIN), R["B"]), "C2": diff(port(w2L, a, u, MAIN), R["B"])}
r2 = {"C1": late["C1"]["dmdd"] >= 3.0 and late["C1"]["dann"] >= -0.5,
      "C2": late["C2"]["dann"] >= 1.0 and late["C2"]["dmdd"] >= -3.0}


# R3 循环平移
def shift_test(w, stat):
    N = len(MAIN)
    base = stats(port(w, a, u, MAIN))[stat]
    vals = []
    for k in range(12, N - 12 + 1):
        ws = pd.Series(np.roll(w.values, k), index=MAIN)
        vals.append(stats(port(ws, a, u, MAIN))[stat])
    vals = np.array(vals)
    p = (1 + (vals >= base - 1e-12).sum()) / (len(vals) + 1)
    return {"base": base, "K": len(vals), "p": p, "median_shift": float(np.median(vals)),
            "q10": float(np.quantile(vals, 0.1)), "q90": float(np.quantile(vals, 0.9))}


pl = {"C1": shift_test(w1, "mdd"), "C2": shift_test(w2, "ann")}
ps = sorted([("C1", pl["C1"]["p"]), ("C2", pl["C2"]["p"])], key=lambda x: x[1])
holm = {ps[0][0]: min(1.0, 2 * ps[0][1])}
holm[ps[1][0]] = min(1.0, max(holm[ps[0][0]], ps[1][1]))
for c in pl:
    pl[c]["p_holm"] = holm[c]
r3 = {c: pl[c]["p_holm"] <= 0.10 for c in pl}


# R4
def episodes(rb, depth=-0.15):
    nav = np.cumprod(1 + rb.values)
    idx = list(rb.index)
    eps, peak_v, peak_i, i = [], 1.0, -1, 0  # peak_i = -1 表示起点
    n = len(nav)
    while i < n:
        if nav[i] >= peak_v:
            peak_v, peak_i = nav[i], i
            i += 1
            continue
        # 进入回撤：找到重回 peak 之前的最低点
        j = i
        trough_i, trough_v = i, nav[i]
        while j < n and nav[j] < peak_v:
            if nav[j] < trough_v:
                trough_v, trough_i = nav[j], j
            j += 1
        if trough_v / peak_v - 1 <= depth:
            eps.append({"peak": str(idx[peak_i]) if peak_i >= 0 else "start", "start_i": peak_i + 1, "trough_i": trough_i,
                        "trough": str(idx[trough_i]), "depth": (trough_v / peak_v - 1) * 100})
        i = j
    return eps


def drop_months(r, drop_idx):
    keep = [k for k in range(len(r)) if k not in drop_idx]
    return r.iloc[keep]


eps = episodes(R["B"])
lc, lb = np.log1p(R["C1"].values), np.log1p(R["B"].values)
for e in eps:
    e["contrib"] = float((lc[e["start_i"]:e["trough_i"] + 1] - lb[e["start_i"]:e["trough_i"] + 1]).sum() * 100)
best = max(eps, key=lambda e: e["contrib"]) if eps else None
if best and best["contrib"] > 0:
    di = set(range(best["start_i"], best["trough_i"] + 1))
    r4c1 = diff(drop_months(R["C1"], di), drop_months(R["B"], di))
else:
    r4c1 = main["C1"]
yrs = sorted(set(t.year for t in MAIN))
dy = {y: float((np.log1p(R["C2"]) - np.log1p(R["B"]))[[t.year == y for t in MAIN]].sum() * 100) for y in yrs}
by = max(dy, key=dy.get)
di2 = {k for k, t in enumerate(MAIN) if t.year == by}
r4c2 = diff(drop_months(R["C2"], di2), drop_months(R["B"], di2))
r4 = {"C1": r4c1["dmdd"] > 0, "C2": r4c2["dann"] > 0}

# R5 成本翻倍
a5, u5 = legs(2 * FA, 2 * FU)
B5 = port(const_w(0.5, MAIN), a5, u5, MAIN, 2 * KAPPA)
dbl = {"C1": diff(port(w1, a5, u5, MAIN, 2 * KAPPA), B5), "C2": diff(port(w2, a5, u5, MAIN, 2 * KAPPA), B5)}
r5 = {"C1": dbl["C1"]["dmdd"] >= 3.0 and dbl["C1"]["dann"] >= -0.5,
      "C2": dbl["C2"]["dann"] >= 1.0 and dbl["C2"]["dmdd"] >= -3.0}


# R6 与分段
def win(a_, b_):
    return pd.period_range(P(a_, "M"), P(b_, "M"), freq="M")


recent = {}
for lab, st in [("2015", "2015-01"), ("2020", "2020-01"), ("2023", "2023-01"), ("post_pub_2013_07", "2013-07")]:
    wv = win(st, "2026-10")
    recent[lab] = {c: diff(R[c].reindex(wv), R["B"].reindex(wv)) for c in ("C1", "C2")}
    recent[lab]["A"] = stats(R["A"].reindex(wv))
    recent[lab]["U"] = stats(R["U"].reindex(wv))
r6 = {"C1": recent["2015"]["C1"]["dmdd"] > 0 and recent["2015"]["C1"]["dann"] >= -1.0,
      "C2": recent["2015"]["C2"]["dann"] > 0 and recent["2015"]["C2"]["dmdd"] >= -6.0}

robust = {c: {"R1": r1[c], "R2": r2[c], "R3": r3[c], "R4": r4[c], "R5": r5[c], "R6": r6[c]} for c in ("C1", "C2")}


def verdict(c):
    if not all(gates[c].values()):
        return "不通过"
    return "历史未证伪" if all(robust[c].values()) else "部分成立（历史）"


SEG = [("A股泡沫破裂", "2007-10", "2008-10"), ("2008全年", "2008-01", "2008-12"), ("A股牛市", "2014-07", "2015-05"),
       ("A股股灾", "2015-06", "2016-02"), ("2018全年", "2018-01", "2018-12"), ("新冠急跌", "2020-02", "2020-03"),
       ("A股熊市", "2021-02", "2024-01"), ("美股2022", "2022-01", "2022-12"), ("2015年起", "2015-01", "2026-10"),
       ("2020年起", "2020-01", "2026-10"), ("2023年起", "2023-01", "2026-10"), ("发表后2013-07起", "2013-07", "2026-10")]
segments = []
for name, s0, s1 in SEG:
    wv = win(s0, s1)
    segments.append({"name": name, "from": s0, "to": s1,
                     **{k: {"cum": stats(R[k].reindex(wv))["cum"], "mdd": stats(R[k].reindex(wv))["mdd"]}
                        for k in ("A", "U", "B", "C1", "C2")}})

annual = []
for y in yrs:
    sel = [t for t in MAIN if t.year == y]
    annual.append({"year": y, **{k: float((np.prod(1 + R[k].reindex(sel).values) - 1) * 100) for k in ("A", "U", "B", "C1", "C2")}})


def switches(w):
    ch = (w.diff().abs() > 1e-12).sum()
    return float(ch / (len(w) / 12))


states = {c: {"share_cn70": float((w == 0.7).mean()), "switches_per_year": switches(w), "wbar": float(w.mean())}
          for c, w in (("C1", w1), ("C2", w2))}
states["same_direction_share"] = float((w1 == w2).mean())
decomp = {}
for c, w in (("C1", w1), ("C2", w2)):
    ex = R[c] - R["B"]
    decomp[c] = {"cn70_mean_excess_pct": float(ex[w == 0.7].mean() * 100), "cn30_mean_excess_pct": float(ex[w == 0.3].mean() * 100),
                 "cn70_months": int((w == 0.7).sum()), "cn30_months": int((w == 0.3).sum())}
corr = {"main": float(np.corrcoef(R["A"], R["U"])[0, 1]),
        "h1": float(np.corrcoef(R["A"].reindex(H1), R["U"].reindex(H1))[0, 1]),
        "h2": float(np.corrcoef(R["A"].reindex(H2), R["U"].reindex(H2))[0, 1])}

# 报告 3：V1 中证官网 PE
V_cs = pd.Series({t: np.log(pe_us(t)) - np.log(PE_CS[t]) for t in pd.period_range(P("2011-06", "M"), M1, freq="M")})
RMcs = rolling_median_signal(V_cs, start=P("2011-06", "M"))
C1cs_sig = pd.Series({t: (0.7 if x > med else 0.3) for t, (x, med, _) in RMcs.items()})
assert min(C1cs_sig.index) == P("2013-05", "M")
WV1 = win("2013-06", "2026-10")
w1cs = to_w(C1cs_sig, WV1)
Bv1 = port(const_w(0.5, WV1), a, u, WV1)
v1 = {"csindex": diff(port(w1cs, a, u, WV1), Bv1), "lg_same_window": diff(port(w1.reindex(WV1), a, u, WV1), Bv1),
      "agree_share": float((w1cs == w1.reindex(WV1)).mean())}

# 报告 4：QDII 场内版本
px = daily("em_513500_px")
px = px.where(px.index < pd.Timestamp("2022-03-29"), px * 2)
PXm = month_end(px)
nav = daily("em_513500_nav")
WQ = win("2014-02", "2026-10")
aq, uq = legs(FA, 0.0, us=PXm)
qd = {"U": stats(uq.reindex(WQ)), "A": stats(a.reindex(WQ))}
Bq = port(const_w(0.5, WQ), aq, uq, WQ)
qd["B"] = stats(Bq)
qd["C1"] = diff(port(w1.reindex(WQ), aq, uq, WQ), Bq)
qd["C2"] = diff(port(w2.reindex(WQ), aq, uq, WQ), Bq)
Bi = port(const_w(0.5, WQ), a, u, WQ)
qd["index_same_window"] = {"U": stats(u.reindex(WQ)), "B": stats(Bi),
                           "C1": diff(port(w1.reindex(WQ), a, u, WQ), Bi), "C2": diff(port(w2.reindex(WQ), a, u, WQ), Bi)}
pxr = daily("em_513500_px")  # 溢价用未拼接价格与单位净值（两者口径一致）


def premium_at(m):
    last = pxr[pxr.index.to_period("M") == m]
    if last.empty:
        return None
    d = last.index[-1]
    nv = nav[nav.index <= d]
    return float(last.iloc[-1] / nv.iloc[-1] - 1) if not nv.empty else None


prem = {}
for c, sig in (("C1", C1_sig), ("C2", C2_sig)):
    ev = []
    for t in WQ:
        s = t - 1  # w_t 由 s 月末决定；比较 w_t 与 w_{t-1}
        if (s - 1) in sig.index and sig[s] < sig[s - 1]:
            pr = premium_at(s)
            if pr is not None:
                ev.append({"month_end": str(s), "premium_pct": pr * 100})
    prem[c] = {"n": len(ev), "mean_pct": float(np.mean([e["premium_pct"] for e in ev])) if ev else None, "events": ev}
qd["premium_when_raising_us"] = prem


# ---------- 探索 ----------
def explore(w, months=MAIN, note=""):
    Bx = port(const_w(0.5, months), a, u, months)
    d = diff(port(w, a, u, months), Bx)
    return {"ann": d["c"]["ann"], "mdd": d["c"]["mdd"], "sharpe": d["c"]["sharpe"], "dann": d["dann"], "dmdd": d["dmdd"],
            "b_ann": d["b"]["ann"], "b_mdd": d["b"]["mdd"], "from": str(months[0]), "note": note}


EXP = {}
EXP["X1"] = explore(to_w(pd.Series({t: (0.7 if PE_CN[t] < pe_us(t) else 0.3) for t in sig_months}), MAIN), note="估值绝对水平")
RMexp = rolling_median_signal(V, win=10**6)
EXP["X2"] = explore(to_w(pd.Series({t: (0.7 if x > med else 0.3) for t, (x, med, _) in RMexp.items()}), MAIN), note="扩展窗口中位数")


def pct_rank(x, wv):
    return sum(1 for y in wv if y <= x) / len(wv)


EXP["X3"] = explore(to_w(pd.Series({t: (0.7 if pct_rank(x, wv) >= 2 / 3 else (0.3 if pct_rank(x, wv) <= 1 / 3 else 0.5))
                                  for t, (x, med, wv) in RM.items()}), MAIN), note="估值三档")
EXP["X4"] = explore(to_w(C1_sig.map({0.7: 1.0, 0.3: 0.0}), MAIN), note="估值全换")
EXP["X5"] = explore(to_w(pd.Series({t: (0.7 if mom(t, 12, 1) > 0 else 0.3) for t in mom_months}), MAIN), note="动量12-1")
EXP["X6"] = explore(to_w(pd.Series({t: (0.7 if mom(t, 6) > 0 else 0.3) for t in mom_months}), MAIN), note="动量6个月")
EXP["X7"] = explore(to_w(C2_sig.map({0.7: 1.0, 0.3: 0.0}), MAIN), note="动量全换")
EXP["X8"] = explore((w1 + w2) / 2, note="估值+动量合成")
m60 = pd.period_range(P("2009-12", "M"), M1, freq="M")
W9 = win("2010-01", "2026-10")
EXP["X9"] = explore(to_w(pd.Series({t: (0.7 if mom(t, 60) < 0 else 0.3) for t in m60}), W9), W9, note="5年反转")
W10 = win("2006-01", "2026-10")
EXP["X10"] = explore(to_w(C2_sig, W10), W10, note="C2全窗口")
CPI = sh.CPI.astype(float)


def cape(t):
    e = [E_US[t - 4 - k] * CPI[t] / CPI[t - 4 - k] for k in range(120)]
    return float(sh.P.astype(float)[t]) / np.mean(e)


CAPE = pd.Series({t: cape(t) for t in sig_months})
RMc = rolling_median_signal(CAPE)
EXP["X11"] = explore(to_w(pd.Series({t: (0.7 if x > med else 0.3) for t, (x, med, _) in RMc.items()}), MAIN), note="只看美股CAPE")


def annual_only(sig, months, first):
    w = {}
    for t in months:
        decs = [s for s in sig.index if s.month == 12 and s <= t - 1]
        w[t] = sig[max(decs)] if decs else sig[first]
    return pd.Series(w)


EXP["X12_C1"] = explore(annual_only(C1_sig, MAIN, P("2007-03", "M")), note="C1一年一调")
EXP["X12_C2"] = explore(annual_only(C2_sig, MAIN, P("2007-03", "M")), note="C2一年一调")

nav_series = {k: [[str(t), float(v)] for t, v in zip(MAIN, np.cumprod(1 + R[k].values))] for k in ("A", "U", "B", "C1", "C2")}
weights = {"C1": [[str(t), float(w1[t])] for t in MAIN], "C2": [[str(t), float(w2[t])] for t in MAIN]}
signals_last = {"C1": {"month": str(V.index[-1]), "v": float(V.iloc[-1]), "median": RM[V.index[-1]][1],
                       "pe_cn": float(PE_CN[V.index[-1]]), "pe_us": float(pe_us(V.index[-1])), "w_next": float(C1_sig.iloc[-1])},
                "C2": {"month": str(MOM.index[-1]), "mom": float(MOM.iloc[-1]), "w_next": float(C2_sig.iloc[-1])}}

res = {
    "spec_commit": "0d5099a4", "window": [str(M0), str(M1)], "n": len(MAIN),
    "assumptions": {"kappa": KAPPA, "fee_cn": FA, "fee_us": FU},
    "stats": ST, "wbar_C1": wbar1, "main": main, "gates": gates, "robust": robust,
    "verdict": {"C1": verdict("C1"), "C2": verdict("C2")},
    "detail": {"halves": halves, "late": late, "placebo": pl, "r4": {"C1": {"episodes": eps, "removed": best, "after": r4c1},
                                                                    "C2": {"by_year": dy, "removed_year": by, "after": r4c2}},
               "cost_double": dbl, "recent": recent},
    "segments": segments, "annual": annual, "states": states, "decomp": decomp, "corr": corr,
    "v1_csindex": v1, "qdii": qd, "explore": EXP, "nav": nav_series, "weights": weights, "signals_last": signals_last,
}


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.bool_, bool)):
        return bool(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating, float)):
        return float(o)
    return o


json.dump(clean(res), open(D / "results.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(clean({"stats": ST, "gates": gates, "robust": robust, "verdict": res["verdict"], "main": {c: {k: main[c][k] for k in ("dann", "dmdd", "dsharpe")} for c in main}}), ensure_ascii=False, indent=1))
