"""L-106 主实现：跨市场组合（美股 v2.2 / 港股高股息 L-098 C1 / A 股五月卖出 L-096 C1，人民币计）。
按 SPEC.md（预注册 54676176f）执行。用法：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I run.py
输出同目录 results.json。"""
import gzip, hashlib, json, math, os
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)
P = pd.Period


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def load_snap(d):
    raw = gzip.open(os.path.join(R, d, "inputs.json.gz")).read()
    want = json.load(open(os.path.join(R, d, "inputs-manifest.json")))["_file"]["inputs.json.gz_sha256_uncompressed"]
    assert hashlib.sha256(raw).hexdigest() == want, d
    return json.loads(raw)


SHA_FIXED = {
    "robustness-2026-11-25/inputs.json": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "trend-1871-2026-11-26/inputs/ff-factors.json": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
}
for k, h in SHA_FIXED.items():
    assert sha(os.path.join(R, k)) == h, k

A_ = load_snap("cn-us-allocation-2026-11-30")
H_ = load_snap("hk-dividend-2026-11-30")
O_ = load_snap("hk-timing-2026-11-30")
N_ = load_snap("cross-market-combo-2026-11-30")
TIERS = {P(r["d"], "M"): r["pageFinal"] for r in json.load(open(os.path.join(R, "robustness-2026-11-25/inputs.json")))["realtime"]}
FF = json.load(open(os.path.join(R, "trend-1871-2026-11-26/inputs/ff-factors.json")))["rows"]
CB = json.load(open(os.path.join(R, "cbond-double-low-2026-11-30/results.json")))["navMonthly"]
L061 = json.load(open(os.path.join(R, "portfolio-modules-2026-11-29/results.json")))["module_stats"]["V22"]
L098 = json.load(open(os.path.join(R, "hk-dividend-2026-11-30/results.json")))["candidates"]["C1"]["main"]
L096 = json.load(open(os.path.join(R, "calendar-cn-2026-11-30/results.json")))
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}


def daily(rows):
    s = pd.Series({pd.Timestamp(r[0]): r[1] for r in rows if r[1] is not None}).sort_index().astype(float)
    return s[~s.index.duplicated(keep="last")]


def me(s):
    return s.groupby(s.index.to_period("M")).last()


def divs_from(f0, f2):
    a, b = daily(f0), daily(f2)
    j = (b - a).dropna().diff()
    return j[(j.abs() > 1e-6)].dropna()


# ---------------- 月末原始序列 ----------------
X = me(daily(A_["fred_dexchus"]))
Z = X / me(daily(N_["fred_dexhkus"]))
S = me(daily(A_["yh_sp500tr"]))
A300 = me(daily(A_["csi_h00300"]))
G = me(daily(H_["csi_h20915"]))
G14 = me(daily(H_["csi_h20914"]))
P930914 = me(daily(H_["csi_930914"]))
HSHDYI = me(daily(H_["em_hshdyi_daily"]))
hsi = me(daily(O_["yahoo_hsi_daily"]))
p2800 = me(daily(O_["em_2800_fqt0"]))
d2800 = divs_from(O_["em_2800_fqt0"], O_["em_2800_fqt2"])
d2800m = d2800.groupby(d2800.index.to_period("M")).sum().reindex(hsi.index).fillna(0.0)
dH = d2800m / p2800.reindex(hsi.index).shift(1)  # 恒指同月股息率
RH_hkd = hsi / hsi.shift(1) - 1 + dH  # L-083 / L-098 口径
p3110 = me(daily(H_["em_3110_fqt0"]))
d3110 = divs_from(H_["em_3110_fqt0"], H_["em_3110_fqt2"])
d3110m = d3110.groupby(d3110.index.to_period("M")).sum().reindex(p3110.index).fillna(0.0)
R3110_hkd = (p3110 + d3110m) / p3110.shift(1) - 1
cnr = {P(r[0][:7], "M"): r[1] for r in A_["fred_ir3tib01cnm156n"] if r[1] is not None}
ALLM = pd.period_range("1990-01", "2026-11", freq="M")
_c, last = {}, None
for m in ALLM:
    if m in cnr:
        last = cnr[m]
    _c[m] = last
IR = pd.Series(_c)
CASH = (IR.shift(1) / 1200.0)
FFM = pd.Series({P(m, "M"): (x + rf) / 100 for m, x, rf in FF})
FFRF = pd.Series({P(m, "M"): rf / 100 for m, x, rf in FF})
FXR = X / X.shift(1)
ZR = Z / Z.shift(1)

MAIN = pd.period_range("2014-12", "2026-10", freq="M")
H1, H2 = pd.period_range("2014-12", "2020-10", freq="M"), pd.period_range("2020-11", "2026-10", freq="M")
R6W = pd.period_range("2015-01", "2026-10", freq="M")
S20, S23 = pd.period_range("2020-01", "2026-10", freq="M"), pd.period_range("2023-01", "2026-10", freq="M")
EXT = pd.period_range("2007-07", "2026-10", freq="M")
BASE = dict(fU=0.010, fA=0.002, fH=0.006, kappa=0.0015, lag=1, sim=(5, 6, 7, 8, 9, 10), sig_lag=1, sig_n=36)


def assets(p, hk_proxy=False):
    """资产月收益（人民币、扣年费）。hk_proxy=True：2014-12 前港股高股息用替身 h'。"""
    u = (S * X) / (S.shift(1) * X.shift(1)) - 1 - p["fU"] / 12
    a = A300 / A300.shift(1) - 1 - p["fA"] / 12
    h = G / G.shift(1) - 1 - p["fH"] / 12
    hprox = (HSHDYI / HSHDYI.shift(1)) * ZR - 1 + dH - p["fH"] / 12
    if hk_proxy:
        h = h.combine_first(hprox)
    k = (1 + RH_hkd) * ZR - 1 - p["fH"] / 12
    return {"SPX": u, "A": a, "HKHD": h, "HSI": k, "CASH": CASH, "HKPROXY": hprox}


def eUS(t, p):
    return SHARE[TIERS[t - p["lag"]]]


def eA(t, p):
    return 0.5 if t.month in p["sim"] else 1.0


def engine(ms, target, rets, kappa):
    out, drift = {}, None
    for t in ms:
        w = {k: v for k, v in target(t).items() if v != 0}
        assert abs(sum(w.values()) - 1) < 1e-9, (t, w)
        r = {k: float(rets[k][t]) for k in w}
        assert all(not math.isnan(v) for v in r.values()), (t, r)
        g = sum(w[k] * r[k] for k in w)
        cost = 0.0
        if drift is not None:
            keys = (set(w) | set(drift)) - {"CASH"}
            cost = kappa * sum(abs(w.get(k, 0.0) - drift.get(k, 0.0)) for k in keys)
        out[t] = g - cost
        drift = {k: w[k] * (1 + r[k]) / (1 + g) for k in w}
    return pd.Series(out)


def comp_targets(name, p, hk="HKHD"):
    if name == "US":
        return lambda t: {"SPX": eUS(t, p), "CASH": 1 - eUS(t, p)}
    if name == "A":
        return lambda t: {"A": eA(t, p), "CASH": 1 - eA(t, p)}
    if name == "HK":
        return lambda t: {hk: 1.0}
    raise KeyError(name)


def combo_targets(W, p, hk="HKHD"):
    """W(t) → {'US','A','HK'} 组件权重。"""
    def f(t):
        w = W(t)
        d = {"SPX": w["US"] * eUS(t, p), "A": w["A"] * eA(t, p), hk: w["HK"]}
        d["CASH"] = 1 - sum(d.values())
        return d
    return f


def eq_w(t):
    return {"US": 1 / 3, "A": 1 / 3, "HK": 1 / 3}


def sigma_weights(p, rets, n=None):
    """C2 波动倒数权重：组件单独序列（长序列）在 t−n−lag+1 … t−lag 的样本标准差。"""
    n = n or p["sig_n"]
    long = pd.period_range("2005-01", "2026-10", freq="M")
    us = engine(long, comp_targets("US", p), rets, p["kappa"])
    a = engine(long, comp_targets("A", p), rets, p["kappa"])
    hk = rets["HKHD"].combine_first(rets["HKPROXY"])
    def W(t):
        L = p["sig_lag"]
        win = pd.period_range(t - n - L + 1, t - L, freq="M")
        sd = {}
        for k, s in (("US", us), ("A", a), ("HK", hk)):
            x = s.reindex(win)
            assert x.notna().all(), (k, t)
            sd[k] = float(x.std(ddof=1))
        inv = {k: 1 / v for k, v in sd.items()}
        tot = sum(inv.values())
        return {k: v / tot for k, v in inv.items()}
    return W


def stats(r, ms=None):
    r = r if ms is None else r.reindex(ms)
    assert r.notna().all()
    n = len(r)
    nav = np.concatenate([[1.0], np.cumprod(1 + r.values)])
    ann = nav[-1] ** (12.0 / n) - 1
    dd = nav / np.maximum.accumulate(nav) - 1
    i = int(dd.argmin())
    pk = int(np.argmax(nav[: i + 1])) if i > 0 else 0
    c = CASH.reindex(r.index)
    idx = list(r.index)
    return {"n": n, "ann": float(ann), "mdd": float(dd.min()), "vol": float(r.std(ddof=1) * math.sqrt(12)),
            "sharpe": float((r - c).mean() / r.std(ddof=1) * math.sqrt(12)), "cum": float(nav[-1] - 1),
            "mddPeak": str(idx[pk - 1]) if pk > 0 else "start", "mddTrough": str(idx[i - 1]) if i > 0 else "start"}


def build(p=BASE, ms=MAIN, hk_proxy=False, extra=False):
    rets = assets(p, hk_proxy=hk_proxy)
    k = p["kappa"]
    out = {"rets": rets}
    out["US"] = engine(ms, comp_targets("US", p), rets, k)
    out["Acomp"] = engine(ms, comp_targets("A", p), rets, k)
    out["HK"] = engine(ms, comp_targets("HK", p), rets, k)
    out["SPXi"] = rets["SPX"].reindex(ms)
    out["H300"] = rets["A"].reindex(ms)
    out["HSIi"] = rets["HSI"].reindex(ms)
    out["B"] = engine(ms, lambda t: {"SPX": 1 / 3, "A": 1 / 3, "HSI": 1 / 3}, rets, k)
    out["C1"] = engine(ms, combo_targets(eq_w, p), rets, k)
    W2 = sigma_weights(p, rets)
    out["W2"] = {t: W2(t) for t in ms if t >= P("2010-07", "M")}
    ms2 = [t for t in ms if t >= P("2010-07", "M")]
    out["C2"] = engine(ms2, combo_targets(lambda t: out["W2"][t], p), rets, k)
    for c in ("C1", "C2"):
        mss = ms if c == "C1" else ms2
        W = eq_w if c == "C1" else (lambda t: out["W2"][t])
        eq = [sum(v for kk, v in combo_targets(W, p)(t).items() if kk != "CASH") for t in mss]
        ebar = float(np.mean(eq))
        out[f"ebar_{c}"] = ebar
        out[f"K_{c}"] = engine(mss, lambda t, e=ebar: {"SPX": e / 3, "A": e / 3, "HSI": e / 3, "CASH": 1 - e}, rets, k)
    return out


def gate_vals(C, Bs):
    a, b = stats(C), stats(Bs)
    return {"d_ann": a["ann"] - b["ann"], "d_mdd": a["mdd"] - b["mdd"], "C": a, "B": b}


def episodes(rb):
    nav = np.concatenate([[1.0], np.cumprod(1 + rb.values)])
    idx = list(rb.index)
    eps, i, n = [], 0, len(nav)
    while i < n:
        pk = i
        j = i + 1
        tr, low = None, nav[pk]
        while j < n and nav[j] < nav[pk]:
            if nav[j] < low:
                low, tr = nav[j], j
            j += 1
        if tr is not None:
            eps.append({"P": pk, "T": tr, "depth": float(low / nav[pk] - 1), "recovered": j < n})
        i = j if j > i + 1 else i + 1
    for e in eps:
        e["Pm"] = str(idx[e["P"] - 1]) if e["P"] > 0 else "start"
        e["Tm"] = str(idx[e["T"] - 1])
        e["months"] = [idx[q - 1] for q in range(e["P"] + 1, e["T"] + 1)]
    return eps


def r4(rc, rb):
    eps = episodes(rb)
    deep = [e for e in eps if e["depth"] <= -0.15] or sorted(eps, key=lambda e: e["depth"])[:1]
    for e in deep:
        e["contrib"] = float(sum(np.log1p(rc[m]) - np.log1p(rb[m]) for m in e["months"]))
    pos = [e for e in deep if e["contrib"] > 0]
    if not pos:
        d = stats(rc)["mdd"] - stats(rb)["mdd"]
        return {"episodes": [{k: v for k, v in e.items() if k != "months"} for e in deep], "dropped": None, "d_mdd": d}
    best = max(pos, key=lambda e: e["contrib"])
    keep = [m for m in rc.index if m not in set(best["months"])]
    rc2 = pd.Series(rc[keep].values, index=range(len(keep)))
    rb2 = pd.Series(rb[keep].values, index=range(len(keep)))
    def mdd(x):
        nav = np.concatenate([[1.0], np.cumprod(1 + x.values)])
        return float((nav / np.maximum.accumulate(nav) - 1).min())
    return {"episodes": [{k: v for k, v in e.items() if k != "months"} for e in deep],
            "dropped": f"{best['Pm']}→{best['Tm']}", "d_mdd": mdd(rc2) - mdd(rb2)}


def boot_idx(n, B, L, rng):
    idx = np.empty((B, n), dtype=np.int64)
    idx[:, 0] = rng.integers(0, n, B)
    newblk = rng.random((B, n)) < 1.0 / L
    starts = rng.integers(0, n, (B, n))
    for j in range(1, n):
        idx[:, j] = np.where(newblk[:, j], starts[:, j], (idx[:, j - 1] + 1) % n)
    return idx


def mdd_mat(M):
    nav = np.concatenate([np.ones((M.shape[0], 1)), np.cumprod(1 + M, axis=1)], axis=1)
    return (nav / np.maximum.accumulate(nav, axis=1) - 1).min(axis=1)


def holm(ps):
    ks = sorted(ps, key=ps.get)
    out, prev, m = {}, 0.0, len(ps)
    for i, k in enumerate(ks):
        v = min(1.0, max(prev, ps[k] * (m - i)))
        out[k] = v
        prev = v
    return out


def seg(r, a, b):
    x = r.reindex(pd.period_range(a, b, freq="M"))
    if x.isna().any():
        return None
    nav = np.concatenate([[1.0], np.cumprod(1 + x.values)])
    return {"cum": float(nav[-1] - 1), "mdd": float((nav / np.maximum.accumulate(nav) - 1).min())}


def years(r):
    return {str(y): float(np.prod(1 + g.values) - 1) for y, g in r.groupby(r.index.year)}


def corr_block(series, ref):
    """series: {name: Series}; ref: B 收益（定义大跌月）。"""
    df = pd.DataFrame(series).dropna()
    q = float(np.quantile(ref.reindex(df.index).values, 0.10))
    crash = ref.reindex(df.index) <= q
    names = list(series)
    pairs = [(names[i], names[j]) for i in range(len(names)) for j in range(i + 1, len(names))]
    out = {"q10": q, "nCrash": int(crash.sum()), "nAll": int(len(df)), "pairs": {}}
    for a, b in pairs:
        roll = df[a].rolling(36).corr(df[b]).dropna()
        out["pairs"][f"{a}-{b}"] = {
            "all": float(df[a].corr(df[b])), "crash": float(df[a][crash].corr(df[b][crash])),
            "rest": float(df[a][~crash].corr(df[b][~crash])),
            "roll36": {"min": float(roll.min()), "median": float(roll.median()), "max": float(roll.max())} if len(roll) else None}
    out["avgAll"] = float(np.mean([v["all"] for v in out["pairs"].values()]))
    out["avgCrash"] = float(np.mean([v["crash"] for v in out["pairs"].values()]))
    out["avgRest"] = float(np.mean([v["rest"] for v in out["pairs"].values()]))
    return out


def main():
    res = {"id": "L-106", "prereg": "54676176f", "window": {"main": [str(MAIN[0]), str(MAIN[-1]), len(MAIN)],
                                                          "ext": [str(EXT[0]), str(EXT[-1]), len(EXT)]}}
    # ---------- 口径核对 ----------
    v22 = pd.Series({t: SHARE[TIERS[t - 1]] * FFM[t] + (1 - SHARE[TIERS[t - 1]]) * FFRF[t] for t in pd.period_range("1973-02", "2026-09", freq="M")})
    nav = np.cumprod(1 + v22.values)
    v22c = nav[-1] ** (12 / len(v22)) - 1
    v22m = float((np.concatenate([[1], nav]) / np.maximum.accumulate(np.concatenate([[1], nav])) - 1).min())
    d1 = max(abs(v22c - L061["cagr"]), abs(v22m - L061["mdd"]))
    assert d1 < 1e-9, d1
    c1hkd = (G14 / G14.shift(1) - 1 - 0.006 / 12).reindex(MAIN)
    sc, sh = stats(c1hkd), stats(RH_hkd.reindex(MAIN))
    d2 = max(abs(sc["ann"] - L098["C"]["ann"]), abs(sc["mdd"] - L098["C"]["mdd"]), abs(sh["ann"] - L098["B"]["ann"]), abs(sh["mdd"] - L098["B"]["mdd"]))
    assert d2 < 1e-9, d2
    rets0 = assets(BASE)
    a_long = engine(pd.period_range("2005-01", "2026-10", freq="M"), comp_targets("A", BASE), rets0, 0.001)
    sa = stats(a_long)
    res["reconcile"] = {"v22_vs_L061_maxDiff": float(d1), "hk_vs_L098_maxDiff": float(d2),
                        "A_monthly_vs_L096_daily": {"monthly_2005-01_2026-10_kappa0.001": {"ann": sa["ann"], "mdd": sa["mdd"]},
                                                    "L096_daily_main": {"ann": L096["C1"]["periods"]["main"]["cagr"], "mdd": L096["C1"]["periods"]["main"]["mdd"]}}}

    # ---------- 主窗口 ----------
    M = build()
    names = ["C1", "C2", "B", "H300", "SPXi", "K_C1", "K_C2", "US", "Acomp", "HK", "HSIi"]
    res["main"] = {n: stats(M[n]) for n in names}
    for c in ("C1", "C2"):
        res["main"][c]["ebar"] = M[f"ebar_{c}"]
    res["main"]["B"]["ebar"] = 1.0
    res["main"]["US"]["ebar"] = float(np.mean([eUS(t, BASE) for t in MAIN]))
    res["main"]["Acomp"]["ebar"] = float(np.mean([eA(t, BASE) for t in MAIN]))
    w2 = pd.DataFrame(M["W2"]).T.reindex(MAIN)
    res["W2"] = {"mean": {k: float(w2[k].mean()) for k in w2}, "min": {k: float(w2[k].min()) for k in w2},
                 "max": {k: float(w2[k].max()) for k in w2},
                 "first": {k: float(w2[k].iloc[0]) for k in w2}, "last": {k: float(w2[k].iloc[-1]) for k in w2}}
    for ref in ("H300", "SPXi"):
        res[f"vs_{ref}"] = {c: {"d_ann": res["main"][c]["ann"] - res["main"][ref]["ann"], "d_mdd": res["main"][c]["mdd"] - res["main"][ref]["mdd"],
                                "d_sharpe": res["main"][c]["sharpe"] - res["main"][ref]["sharpe"]} for c in ("C1", "C2", "B")}

    # ---------- 门槛 ----------
    R2p = dict(BASE, lag=2, sim=(6, 7, 8, 9, 10, 11), sig_lag=2)
    R5p = dict(BASE, fU=0.02, fA=0.004, fH=0.012, kappa=0.003)
    M2, M5 = build(R2p), build(R5p)
    gates, failed = {}, {}
    # R3
    rng = np.random.default_rng(20261130)
    idx = boot_idx(len(MAIN), 10000, 12, rng)
    rb = M["B"].reindex(MAIN).values
    ps, r3 = {}, {}
    for c in ("C1", "C2"):
        rc = M[c].reindex(MAIN).values
        dm = mdd_mat(rc[idx]) - mdd_mat(rb[idx])
        ps[c] = float((1 + (dm <= 0).sum()) / (10000 + 1))
        r3[c] = {"p": ps[c], "dmdd_median": float(np.median(dm)), "dmdd_p05": float(np.quantile(dm, 0.05)), "dmdd_p95": float(np.quantile(dm, 0.95))}
    ph = holm(ps)
    for c in ("C1", "C2"):
        r3[c]["holm"] = ph[c]
        g = {}
        mv = gate_vals(M[c], M["B"])
        g["D1"] = {"val": mv["d_mdd"], "pass": mv["d_mdd"] >= 0.10}
        g["D2"] = {"val": mv["d_ann"], "pass": mv["d_ann"] >= -0.01}
        k = stats(M[f"K_{c}"])
        g["D3"] = {"val": mv["C"]["ann"] - k["ann"], "C": mv["C"]["ann"], "K": k["ann"], "pass": mv["C"]["ann"] > k["ann"]}
        hv = [gate_vals(M[c].reindex(h), M["B"].reindex(h)) for h in (H1, H2)]
        g["R1"] = {"halves": [{"d_ann": x["d_ann"], "d_mdd": x["d_mdd"]} for x in hv],
                   "pass": all(x["d_mdd"] > 0 and x["d_ann"] >= -0.02 for x in hv)}
        x2 = gate_vals(M2[c], M2["B"])
        g["R2"] = {"d_ann": x2["d_ann"], "d_mdd": x2["d_mdd"], "pass": x2["d_mdd"] >= 0.10 and x2["d_ann"] >= -0.01}
        g["R3"] = {**r3[c], "pass": ph[c] <= 0.10}
        x4 = r4(M[c], M["B"])
        g["R4"] = {**x4, "pass": x4["d_mdd"] > 0}
        x5 = gate_vals(M5[c], M5["B"])
        g["R5"] = {"d_ann": x5["d_ann"], "d_mdd": x5["d_mdd"], "pass": x5["d_mdd"] >= 0.10 and x5["d_ann"] >= -0.01}
        x6 = gate_vals(M[c].reindex(R6W), M["B"].reindex(R6W))
        g["R6"] = {"d_ann": x6["d_ann"], "d_mdd": x6["d_mdd"], "pass": x6["d_mdd"] > 0 and x6["d_ann"] >= -0.02}
        main_ok = all(g[x]["pass"] for x in ("D1", "D2", "D3"))
        rob_ok = all(g[x]["pass"] for x in ("R1", "R2", "R3", "R4", "R5", "R6"))
        g["verdict"] = "历史未证伪" if main_ok and rob_ok else ("部分成立（历史）" if main_ok else "不通过")
        failed[c] = [x for x in ("D1", "D2", "D3", "R1", "R2", "R3", "R4", "R5", "R6") if not g[x]["pass"]]
        g["failed"] = failed[c]
        gates[c] = g
    res["gates"] = gates

    # ---------- 近期分段 ----------
    res["recent"] = {}
    for lab, w in (("2015", R6W), ("2020", S20), ("2023", S23)):
        res["recent"][lab] = {n: stats(M[n].reindex(w)) for n in ["C1", "C2", "B", "H300", "SPXi", "US", "Acomp", "HK", "HSIi"]}
    res["years"] = {n: years(M[n]) for n in ["C1", "C2", "B", "H300", "SPXi", "US", "Acomp", "HK", "HSIi"]}

    # ---------- 拆分 ----------
    dec = {}
    s = {n: res["main"][n] for n in names}
    wbar2 = res["W2"]["mean"]
    for X_ in ("ann", "mdd", "vol"):
        WA_B = (s["SPXi"][X_] + s["H300"][X_] + s["HSIi"][X_]) / 3
        WA_C1 = (s["US"][X_] + s["Acomp"][X_] + s["HK"][X_]) / 3
        WA_C2 = wbar2["US"] * s["US"][X_] + wbar2["A"] * s["Acomp"][X_] + wbar2["HK"] * s["HK"][X_]
        DIV_B, DIV_C1, DIV_C2 = s["B"][X_] - WA_B, s["C1"][X_] - WA_C1, s["C2"][X_] - WA_C2
        COMP = WA_C1 - WA_B
        RW = WA_C2 - WA_C1
        dec[X_] = {"WA_B": WA_B, "WA_C1": WA_C1, "WA_C2": WA_C2, "DIV_B": DIV_B, "DIV_C1": DIV_C1, "DIV_C2": DIV_C2,
                   "COMP": COMP, "RW_C2": RW,
                   "C1_vs_B": {"total": s["C1"][X_] - s["B"][X_], "comp": COMP, "dDiv": DIV_C1 - DIV_B},
                   "C2_vs_B": {"total": s["C2"][X_] - s["B"][X_], "comp": COMP, "rw": RW, "dDiv": DIV_C2 - DIV_B},
                   "C1_vs_avgIndex": {"total": s["C1"][X_] - WA_B, "comp": COMP, "div": DIV_C1},
                   "C2_vs_avgIndex": {"total": s["C2"][X_] - WA_B, "comp": COMP, "rw": RW, "div": DIV_C2}}
    rets = M["rets"]
    swap = {}
    for lab, tgt in (("US", lambda t: {"SPX": eUS(t, BASE) / 3, "CASH": (1 - eUS(t, BASE)) / 3, "A": 1 / 3, "HSI": 1 / 3}),
                     ("A", lambda t: {"SPX": 1 / 3, "A": eA(t, BASE) / 3, "CASH": (1 - eA(t, BASE)) / 3, "HSI": 1 / 3}),
                     ("HK", lambda t: {"SPX": 1 / 3, "A": 1 / 3, "HKHD": 1 / 3})):
        x = stats(engine(MAIN, tgt, rets, BASE["kappa"]))
        swap[lab] = {"ann": x["ann"], "mdd": x["mdd"], "d_ann": x["ann"] - s["B"]["ann"], "d_mdd": x["mdd"] - s["B"]["mdd"]}
    dec["swapOne"] = swap
    res["decomp"] = dec

    # ---------- 分段 ----------
    E = build(ms=EXT, hk_proxy=True)
    segs = {"2008": ("2008-01", "2008-12"), "2015": ("2015-06", "2016-02"), "2018": ("2018-01", "2018-12"),
            "2020": ("2020-01", "2020-03"), "2022": ("2022-01", "2022-12")}
    sn = ["C1", "C2", "B", "H300", "SPXi", "US", "Acomp", "HK", "HSIi"]
    res["segments"] = {}
    for k_, (a, b) in segs.items():
        src = E if k_ == "2008" else M
        res["segments"][k_] = {n: seg(src[n], a, b) for n in sn}
    res["segments"]["_note"] = "2008 来自延长窗口（港股组件 2014-12 前为替身：HSHDYI 价格 + 恒指股息率）"
    res["B_episodes"] = gates["C1"]["R4"]["episodes"]
    for e in res["B_episodes"]:
        a, b = (MAIN[0] if e["Pm"] == "start" else P(e["Pm"], "M") + 1), P(e["Tm"], "M")
        e["seg"] = {n: seg(M[n], str(a), str(b)) for n in sn}

    # ---------- 相关 ----------
    res["corr"] = {
        "main_components": corr_block({"US": M["US"], "A": M["Acomp"], "HK": M["HK"]}, M["B"]),
        "main_indexes": corr_block({"SPX": M["SPXi"], "A": M["H300"], "HSI": M["HSIi"]}, M["B"]),
        "ext_components": corr_block({"US": E["US"], "A": E["Acomp"], "HK": E["HK"]}, E["B"]),
        "ext_indexes": corr_block({"SPX": E["SPXi"], "A": E["H300"], "HSI": E["HSIi"]}, E["B"]),
    }

    # ---------- 延长窗口 ----------
    res["ext"] = {n: stats(E[n]) for n in ["C1", "B", "H300", "SPXi", "US", "Acomp", "HK", "HSIi", "K_C1"]}
    ms2 = pd.period_range("2010-07", "2026-10", freq="M")
    res["ext"]["C2_from_2010-07"] = stats(E["C2"].reindex(ms2))
    res["ext"]["B_from_2010-07"] = stats(E["B"].reindex(ms2))

    # ---------- 可执行性 ----------
    px = daily(A_["em_513500_px"]); nv = pd.Series({pd.Timestamp(r[0]): r[1] for r in A_["em_513500_nav"]}).sort_index()
    common = px.index.intersection(nv.index)
    prem = (px[common] / nv[common] - 1)
    premm = prem.groupby(prem.index.to_period("M")).last()
    up = [t for t in MAIN if eUS(t, BASE) > eUS(t - 1, BASE)]
    pu = premm.reindex([t - 1 for t in up]).dropna()  # 升档执行日 ≈ t−1 月末
    res["exec"] = {"prem513500": {"mainMean": float(premm.reindex(MAIN).mean()), "mainMax": float(premm.reindex(MAIN).max()),
                                  "upMonths": len(up), "upMean": float(pu.mean()), "upMax": float(pu.max()),
                                  "since2025Mean": float(premm[premm.index >= P("2025-01", "M")].mean()),
                                  "since2025Max": float(premm[premm.index >= P("2025-01", "M")].max())}}
    divpart = (G14 / G14.shift(1) - P930914 / P930914.shift(1)).reindex(MAIN)
    rt = dict(rets); rt["HKHD"] = rets["HKHD"] - 0.2 * divpart.reindex(rets["HKHD"].index).fillna(0)
    c1tax = stats(engine(MAIN, combo_targets(eq_w, BASE), rt, BASE["kappa"]))
    hk_tax = stats(rt["HKHD"].reindex(MAIN))
    res["exec"]["divTax20"] = {"C1": {"ann": c1tax["ann"], "mdd": c1tax["mdd"]}, "HK": {"ann": hk_tax["ann"], "mdd": hk_tax["mdd"]},
                               "divYieldAnnMean": float(divpart.mean() * 12)}
    sus = (S / S.shift(1) - 1).reindex(MAIN)
    res["exec"]["fx"] = {"spx_usd_ann": stats(sus)["ann"], "spx_cny_ann_nofee": stats((S * X / (S.shift(1) * X.shift(1)) - 1).reindex(MAIN))["ann"],
                         "usdcny_start": float(X[MAIN[0] - 1]), "usdcny_end": float(X[MAIN[-1]]),
                         "hkdcny_start": float(Z[MAIN[0] - 1]), "hkdcny_end": float(Z[MAIN[-1]])}

    # ---------- 探索 ----------
    ex = {}
    cbn = pd.Series({P(d[:7], "M"): v for d, v in CB["C1"]}); cbi = pd.Series({P(d[:7], "M"): v for d, v in CB["H"]})
    rx = dict(rets); rx["CB"] = cbn / cbn.shift(1) - 1; rx["CBI"] = cbi / cbi.shift(1) - 1
    W1 = pd.period_range("2018-02", "2026-10", freq="M")
    x1 = engine(W1, lambda t: {"SPX": eUS(t, BASE) / 4, "A": eA(t, BASE) / 4, "HKHD": 0.25, "CB": 0.25,
                               "CASH": 0.25 * (1 - eUS(t, BASE)) + 0.25 * (1 - eA(t, BASE))}, rx, BASE["kappa"])
    b4 = engine(W1, lambda t: {"SPX": 0.25, "A": 0.25, "HSI": 0.25, "CBI": 0.25}, rx, BASE["kappa"])
    ex["X1_4blocks"] = {"C": stats(x1), "B4": stats(b4), "C1_same": stats(M["C1"].reindex(W1)), "B_same": stats(M["B"].reindex(W1)), "window": [str(W1[0]), str(W1[-1])]}
    x2 = engine(MAIN, combo_targets(lambda t: {"US": 0.25, "A": 0.5, "HK": 0.25}, BASE), rets, BASE["kappa"])
    b2 = engine(MAIN, lambda t: {"SPX": 0.25, "A": 0.5, "HSI": 0.25}, rets, BASE["kappa"])
    ex["X2_local50"] = {"C": stats(x2), "B": stats(b2)}
    # X3：组件之间按季 / 年调回
    comp = {"US": M["US"], "A": M["Acomp"], "HK": M["HK"]}
    for lab, mo in (("quarterly", (1, 4, 7, 10)), ("annual", (1,))):
        out, w = {}, None
        for t in MAIN:
            cost = 0.0
            if w is None or t.month in mo:
                neww = {k: 1 / 3 for k in comp}
                if w is not None:
                    cost = BASE["kappa"] * sum(abs(neww[k] - w[k]) for k in comp)
                w = neww
            g = sum(w[k] * comp[k][t] for k in comp)
            out[t] = g - cost
            w = {k: w[k] * (1 + comp[k][t]) / (1 + g) for k in comp}
        ex[f"X3_{lab}"] = stats(pd.Series(out))
    for lab, ks in (("A+US", ("A", "US")), ("A+HK", ("A", "HK")), ("HK+US", ("HK", "US"))):
        W = {"US": 0.0, "A": 0.0, "HK": 0.0}
        for kk in ks:
            W[kk] = 0.5
        xc = engine(MAIN, combo_targets(lambda t, W=W: W, BASE), rets, BASE["kappa"])
        bi = {"US": "SPX", "A": "A", "HK": "HSI"}
        xb = engine(MAIN, lambda t, ks=ks: {bi[q]: 0.5 for q in ks}, rets, BASE["kappa"])
        ex[f"X4_{lab}"] = {"C": stats(xc), "B": stats(xb)}
    W5 = pd.period_range("2014-12", "2026-09", freq="M")
    rx5 = dict(rets)
    rx5["KF"] = (1 + FFM) * FXR - 1 - BASE["fU"] / 12
    rx5["USDCASH"] = (1 + FFRF) * FXR - 1
    x5 = engine(W5, lambda t: {"KF": eUS(t, BASE) / 3, "USDCASH": (1 - eUS(t, BASE)) / 3, "A": eA(t, BASE) / 3,
                               "CASH": (1 - eA(t, BASE)) / 3, "HKHD": 1 / 3}, rx5, BASE["kappa"])
    x6 = engine(W5, lambda t: {"SPX": eUS(t, BASE) / 3, "USDCASH": (1 - eUS(t, BASE)) / 3, "A": eA(t, BASE) / 3,
                               "CASH": (1 - eA(t, BASE)) / 3, "HKHD": 1 / 3}, rx5, BASE["kappa"])
    ex["X5_v22_KF_USD"] = {"C": stats(x5), "C1_same": stats(M["C1"].reindex(W5)), "B_same": stats(M["B"].reindex(W5))}
    ex["X6_v22_usdcash"] = {"C": stats(x6)}
    for n in (12, 60):
        Wn = sigma_weights(BASE, rets, n=n)
        ex[f"X7_sigma{n}"] = stats(engine(MAIN, combo_targets(Wn, BASE), rets, BASE["kappa"]))
    rx8 = dict(rets); rx8["HK3110"] = (1 + R3110_hkd) * ZR - 1
    ex["X8_3110"] = stats(engine(MAIN, combo_targets(eq_w, BASE, hk="HK3110"), rx8, BASE["kappa"]))
    ex["_B_main"] = stats(M["B"])
    res["explore"] = ex

    # ---------- 页面用月度净值（只含本研究自算的组合与公开指数） ----------
    def navs(r):
        return [[str(t), round(float(v), 5)] for t, v in zip(r.index, np.cumprod(1 + r.values))]
    res["navMonthly"] = {n: navs(M[n]) for n in ["C1", "C2", "B", "H300", "SPXi"]}
    json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps({c: {"verdict": gates[c]["verdict"], "failed": gates[c]["failed"]} for c in gates}, ensure_ascii=False))
    for n in names:
        x = res["main"][n]
        print(f"{n:6s} ann {x['ann']*100:6.2f}  mdd {x['mdd']*100:7.2f} ({x['mddPeak']}→{x['mddTrough']})  vol {x['vol']*100:5.2f}  sharpe {x['sharpe']:.3f}")


if __name__ == "__main__":
    main()
