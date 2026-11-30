"""L-117 主实现：三地分仓位（A 股、港股用本地估值 / 趋势 / 流动性 + 美国 v2.2 全球票定仓位）。
按 SPEC.md（预注册 76046f0d，计算前单独提交）执行。用法：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I run.py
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


assert sha(os.path.join(R, "robustness-2026-11-25/inputs.json")) == "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41"
A_ = load_snap("cn-us-allocation-2026-11-30")
O_ = load_snap("hk-timing-2026-11-30")
N_ = load_snap("cross-market-combo-2026-11-30")
E_ = load_snap("etf-rotation-cn-2026-11-30")
S_ = load_snap("three-market-sizing-2026-12-01")
TIERS = {P(r["d"], "M"): r["pageFinal"] for r in json.load(open(os.path.join(R, "robustness-2026-11-25/inputs.json")))["realtime"]}
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}


def daily(rows, col=1):
    s = pd.Series({pd.Timestamp(r[0]): r[col] for r in rows if r[col] is not None}).sort_index().astype(float)
    return s[~s.index.duplicated(keep="last")]


def me(s):
    return s.groupby(s.index.to_period("M")).last()


def monthly_ffill(d, start="1970-01", end="2026-11"):
    out, last = {}, None
    for m in pd.period_range(start, end, freq="M"):
        if m in d:
            last = d[m]
        out[m] = last
    return pd.Series(out, dtype=float)


def divs_from(f0, f2):
    a, b = daily(f0), daily(f2)
    j = (b - a).dropna().diff()
    return j[(j.abs() > 1e-6)].dropna()


# ---------------- 月末原始序列 ----------------
X = me(daily(A_["fred_dexchus"]))
Z = X / me(daily(N_["fred_dexhkus"]))
SPX = me(daily(A_["yh_sp500tr"]))
H300 = me(daily(A_["csi_h00300"]))
P300 = me(daily(A_["csi_000300"]))
hsi = me(daily(O_["yahoo_hsi_daily"]))
p2800 = me(daily(O_["em_2800_fqt0"]))
d2800 = divs_from(O_["em_2800_fqt0"], O_["em_2800_fqt2"])
d2800m = d2800.groupby(d2800.index.to_period("M")).sum().reindex(hsi.index).fillna(0.0)
dH = d2800m / p2800.reindex(hsi.index).shift(1)
RH_hkd = hsi / hsi.shift(1) - 1 + dH
BOND = me(daily(E_["em_000012"]))
IR = monthly_ffill({P(r[0][:7], "M"): r[1] for r in A_["fred_ir3tib01cnm156n"] if r[1] is not None})
HIB = monthly_ffill({P(r[0], "M"): r[1] for r in O_["hkma_hibor_month_end"] if r[1] is not None}, "1996-07")
PE_CN = pd.Series({P(r[0][:7], "M"): float(r[1]) for r in A_["lg_pe_csi300"]}).sort_index()
PE_HK = me(daily(S_["eniu_hsi_pe"]))
CASH = IR.shift(1) / 1200.0

MAIN = pd.period_range("2007-04", "2026-10", freq="M")
H1, H2 = MAIN[:118], MAIN[118:]
R6W = pd.period_range("2015-01", "2026-10", freq="M")
S20, S23 = pd.period_range("2020-01", "2026-10", freq="M"), pd.period_range("2023-01", "2026-10", freq="M")
P1W = pd.period_range("2005-02", "2026-10", freq="M")
W = {"US": 0.43, "A": 0.36, "H": 0.21}
BASE = dict(fU=0.010, fA=0.002, fH=0.006, kappa=0.0015)


def assets(p=BASE):
    u = (SPX * X) / (SPX.shift(1) * X.shift(1)) - 1 - p["fU"] / 12
    a = H300 / H300.shift(1) - 1 - p["fA"] / 12
    k = (1 + RH_hkd) * (Z / Z.shift(1)) - 1 - p["fH"] / 12
    b = BOND / BOND.shift(1) - 1
    return {"US": u, "A": a, "H": k, "CASH": CASH, "BOND": b}


RET = assets()

# ---------------- 票（信号月 m；True = 不利，NaN = 无读数） ----------------
SIGM = pd.period_range("2002-01", "2026-10", freq="M")


def pct_vote(pe, thr):
    out = {}
    for m in SIGM:
        w = pe[(pe.index > m - 120) & (pe.index <= m)].dropna()
        if m not in pe.index or len(w) < 24:
            out[m] = np.nan
            continue
        x = pe[m]
        q = ((w < x).sum() + 0.5 * (w == x).sum()) / len(w)
        out[m] = float(q >= thr)
    return pd.Series(out)


def trend_vote(px):
    out = {}
    for m in SIGM:
        w = px[(px.index > m - 10) & (px.index <= m)]
        out[m] = float(px[m] < w.mean()) if len(w) == 10 and m in px.index else np.nan
    return pd.Series(out)


def liq_vote(rate):
    return pd.Series({m: (float(rate[m] - rate[m - 3] >= 1.0) if (m in rate.index and m - 3 in rate.index and not (math.isnan(rate[m]) or math.isnan(rate[m - 3]))) else np.nan) for m in SIGM})


G_VOTE = pd.Series({m: (float(TIERS[m] in ("defense", "lean-defense")) if m in TIERS else np.nan) for m in SIGM})


def votes(vthr=0.80):
    return {
        "A": {"V": pct_vote(PE_CN, vthr), "T": trend_vote(P300), "L": liq_vote(IR), "G": G_VOTE},
        "H": {"V": pct_vote(PE_HK, vthr), "T": trend_vote(hsi), "L": liq_vote(HIB), "G": G_VOTE},
    }


VOTES = votes()


def frac(vs, rule, keys=("V", "T", "L", "G"), allow_missing=False):
    df = pd.DataFrame({k: vs[k] for k in keys})
    unf = df.sum(axis=1, min_count=1)
    avail = df.notna().sum(axis=1)
    if not allow_missing:
        ok = avail == len(keys)
        fav = (len(keys) - unf).where(ok)
        n = len(keys)
    else:
        fav = avail - unf
        n = avail.where(avail > 0)
    if rule == "prop":
        return fav / n
    if rule == "maj":  # 有利 ≥ 一半
        return (fav >= n / 2).astype(float).where(fav.notna())
    if rule == "maj3":  # 有利 ≥ 3 张
        return (fav >= 3).astype(float).where(fav.notna())
    if rule == "single":
        return (1 - df[keys[0]])
    raise ValueError(rule)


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


def port(ms, fA, fH, lag=1, kappa=BASE["kappa"], defense="CASH", us="fixed", rets=RET, eq=1.0, eq_def="BOND"):
    """fA / fH：信号月序列（或常数）。收益月 t 用 f(t − lag)。eq < 1：股票部分只占 eq，其余 eq_def。"""
    def g(f, t):
        if isinstance(f, (int, float)):
            return float(f)
        v = f[t - lag]
        assert not math.isnan(v), (t, lag)
        return float(v)

    def target(t):
        uw = W["US"] * (SHARE[TIERS[t - 1]] if us == "v22" else 1.0)
        aw, hw = W["A"] * g(fA, t), W["H"] * g(fH, t)
        d = {"US": eq * uw, "A": eq * aw, "H": eq * hw}
        rest = eq * (1 - uw - aw - hw)
        d[defense] = d.get(defense, 0.0) + rest
        if eq < 1:
            d[eq_def] = d.get(eq_def, 0.0) + (1 - eq)
        return d
    return engine(ms, target, rets, kappa)


def nav(r):
    return np.concatenate([[1.0], np.cumprod(1 + np.asarray(r, dtype=float))])


def mdd(r):
    v = nav(r)
    return float((v / np.maximum.accumulate(v) - 1).min())


def stats(r, ms=None):
    r = r if ms is None else r.reindex(ms)
    n = len(r)
    v = nav(r.values)
    ex = r.values - CASH.reindex(r.index).values
    dd = v / np.maximum.accumulate(v) - 1
    i = int(dd.argmin())
    pk = int(v[: i + 1].argmax())
    lab = lambda j: str(r.index[0] - 1) if j == 0 else str(r.index[j - 1])
    return {"cagr": float(v[-1] ** (12 / n) - 1), "mdd": float(dd.min()), "peak": lab(pk), "trough": lab(i),
            "sharpe": (float(ex.mean() / ex.std(ddof=1) * math.sqrt(12)) if ex.std(ddof=1) > 0 else None), "vol": float(r.values.std(ddof=1) * math.sqrt(12)), "n": n,
            "start": str(r.index[0]), "end": str(r.index[-1])}


def switches(fA, fH, ms, lag=1):
    s = 0
    for i in range(1, len(ms)):
        t0, t1 = ms[i - 1] - lag, ms[i] - lag
        if fA[t1] != fA[t0] or fH[t1] != fH[t0]:
            s += 1
    return s / (len(ms) / 12)


# ---------------- 主计算 ----------------
res = {"spec": "SPEC.md（预注册 76046f0d）", "window": [str(MAIN[0]), str(MAIN[-1])], "candidates": {}}
B = port(MAIN, 1.0, 1.0)
res["B"] = stats(B)
res["B_halves"] = [stats(B, H1), stats(B, H2)]
res["B_r6"] = {"2015": stats(B, R6W), "2020": stats(B, S20), "2023": stats(B, S23)}
# 另报单一市场与三地等权
single = {}
for k in ("US", "A", "H"):
    single[k] = stats(RET[k].reindex(MAIN))
single["EW3"] = stats(engine(MAIN, lambda t: {"US": 1 / 3, "A": 1 / 3, "H": 1 / 3}, RET, BASE["kappa"]))
single["CASH"] = stats(CASH.reindex(MAIN))
res["reference"] = single

RULES = {"C1": "prop", "C2": "maj"}
F = {c: {m: frac(VOTES[m], RULES[c]) for m in ("A", "H")} for c in RULES}


def episodes(rb, thr=-0.20):
    v = nav(rb.values)
    eps, p, tr = [], 0, 0
    for i in range(1, len(v)):
        if v[i] >= v[p]:
            if tr > p and v[tr] / v[p] - 1 <= thr:
                eps.append((p, tr, v[tr] / v[p] - 1))
            p, tr = i, i
        elif v[i] < v[tr] or tr <= p:
            tr = i if (tr <= p or v[i] < v[tr]) else tr
    if tr > p and v[tr] / v[p] - 1 <= thr:
        eps.append((p, tr, v[tr] / v[p] - 1))
    return eps  # nav 下标 p → tr：收益月 rb.index[p] … rb.index[tr-1]


def r4(rc, rb):
    eps = episodes(rb)
    best, out = None, []
    for (p0, tr, depth) in eps:
        months = rb.index[p0:tr]  # nav 下标 p0 → tr 覆盖收益月 rb.index[p0] … rb.index[tr-1]
        lc = float(np.log1p(rc.reindex(months)).sum())
        lb = float(np.log1p(rb.reindex(months)).sum())
        item = {"peak": str(rb.index[p0 - 1]) if p0 > 0 else str(rb.index[0] - 1), "trough": str(rb.index[tr - 1]),
                "B_loss": float(math.expm1(lb)), "C_loss": float(math.expm1(lc)), "contrib": lc - lb, "months": [str(months[0]), str(months[-1])]}
        out.append(item)
        if best is None or item["contrib"] > best[0]["contrib"]:
            best = (item, months)
    keep = [t for t in rb.index if t not in set(best[1])]
    mc, mb = mdd(rc.reindex(keep).values), mdd(rb.reindex(keep).values)
    return {"episodes": out, "removed": best[0], "C_mdd": mc, "B_mdd": mb, "diff": mc - mb, "pass": mc - mb > 0}


def placebo(fA, fH):
    a = np.array([fA[t - 1] for t in MAIN])
    h = np.array([fH[t - 1] for t in MAIN])
    n = len(MAIN)
    base = mdd(port(MAIN, fA, fH).values)
    ks, vals = list(range(12, n - 12 + 1)), []
    for k in ks:
        sa = pd.Series(np.roll(a, -k), index=MAIN - 1)
        sh = pd.Series(np.roll(h, -k), index=MAIN - 1)
        vals.append(mdd(port(MAIN, sa, sh).values))
    vals = np.array(vals)
    p = (1 + int((vals >= base - 1e-12).sum())) / (1 + len(ks))
    return {"mdd": base, "K": len(ks), "p": p, "median_shift_mdd": float(np.median(vals))}


for c in RULES:
    fA, fH = F[c]["A"], F[c]["H"]
    rc = port(MAIN, fA, fH)
    st = stats(rc)
    avgA = float(np.mean([fA[t - 1] for t in MAIN]))
    avgH = float(np.mean([fH[t - 1] for t in MAIN]))
    K = port(MAIN, avgA, avgH)
    sk = stats(K)
    d = {"main": st, "avg_fA": avgA, "avg_fH": avgH, "switches_per_year": switches(fA, fH, MAIN), "K": sk}
    d["D1"] = {"diff": st["mdd"] - res["B"]["mdd"], "pass": st["mdd"] - res["B"]["mdd"] >= 0.10}
    d["D2"] = {"diff": st["cagr"] - res["B"]["cagr"], "pass": st["cagr"] - res["B"]["cagr"] >= -0.010}
    d["D3"] = {"diff": st["cagr"] - sk["cagr"], "pass": st["cagr"] > sk["cagr"]}
    hs = []
    for hw, bh in zip((H1, H2), res["B_halves"]):
        s = stats(rc, hw)
        hs.append({"C": s, "mdd_diff": s["mdd"] - bh["mdd"], "cagr_diff": s["cagr"] - bh["cagr"]})
    d["R1"] = {"halves": hs, "pass": all(h["mdd_diff"] > 0 and h["cagr_diff"] >= -0.020 for h in hs)}
    R2W = MAIN[1:]  # CLARIFY-1：晚一期时 2007-04 无读数，两边都从 2007-05 起
    r2c, r2b = stats(port(R2W, fA, fH, lag=2)), stats(port(R2W, 1.0, 1.0))
    d["R2"] = {"C": r2c, "B": r2b, "mdd_diff": r2c["mdd"] - r2b["mdd"], "cagr_diff": r2c["cagr"] - r2b["cagr"],
               "pass": r2c["mdd"] - r2b["mdd"] >= 0.10 and r2c["cagr"] - r2b["cagr"] >= -0.010}
    d["R3"] = placebo(fA, fH)
    d["R4"] = r4(rc, B)
    b5 = stats(port(MAIN, 1.0, 1.0, kappa=0.003))
    c5 = stats(port(MAIN, fA, fH, kappa=0.003))
    d["R5"] = {"C": c5, "B": b5, "mdd_diff": c5["mdd"] - b5["mdd"], "cagr_diff": c5["cagr"] - b5["cagr"],
               "pass": c5["mdd"] - b5["mdd"] >= 0.10 and c5["cagr"] - b5["cagr"] >= -0.010}
    r6 = {}
    for lab, ww in (("2015", R6W), ("2020", S20), ("2023", S23)):
        s = stats(rc, ww)
        r6[lab] = {"C": s, "mdd_diff": s["mdd"] - res["B_r6"][lab]["mdd"], "cagr_diff": s["cagr"] - res["B_r6"][lab]["cagr"]}
    r6["pass"] = r6["2015"]["mdd_diff"] > 0 and r6["2015"]["cagr_diff"] >= -0.020
    d["R6"] = r6
    d["returns"] = {str(t): float(v) for t, v in rc.items()}
    res["candidates"][c] = d

# Holm（两个候选）
ps = sorted([(res["candidates"][c]["R3"]["p"], c) for c in RULES])
mm = len(ps)
adj, run_max = {}, 0.0
for i, (p, c) in enumerate(ps):
    run_max = max(run_max, min(1.0, (mm - i) * p))
    adj[c] = run_max
for c in RULES:
    d = res["candidates"][c]
    d["R3"]["p_holm"] = adj[c]
    d["R3"]["pass"] = adj[c] <= 0.10
    main_ok = all(d[k]["pass"] for k in ("D1", "D2", "D3"))
    rob_ok = all(d[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
    d["verdict"] = "历史未证伪" if (main_ok and rob_ok) else ("部分成立（历史）" if main_ok else "不通过")
    d["failed"] = [k for k in ("D1", "D2", "D3", "R1", "R2", "R3", "R4", "R5", "R6") if not d[k]["pass"]]
res["B_returns"] = {str(t): float(v) for t, v in B.items()}

# ---------------- 票的诊断 ----------------
diag = {}
for m in ("A", "H"):
    diag[m] = {k: float(np.nanmean([VOTES[m][k][t - 1] for t in MAIN])) for k in ("V", "T", "L", "G")}
    diag[m]["corr"] = pd.DataFrame({k: [VOTES[m][k][t - 1] for t in MAIN] for k in ("V", "T", "L", "G")}).corr().round(3).to_dict()
res["vote_unfavorable_share"] = diag
# 每月 f 序列（页面画图用）
res["f_series"] = {c: {m: {str(t): float(F[c][m][t - 1]) for t in MAIN} for m in ("A", "H")} for c in RULES}

# ---------------- 报告项 ----------------
rep = {}
# P1 2005-02 起，按可用票数
p1 = {}
fp = {"C1": {m: frac(VOTES[m], "prop", allow_missing=True) for m in ("A", "H")},
      "C2": {m: frac(VOTES[m], "maj", allow_missing=True) for m in ("A", "H")}}
bp1 = stats(port(P1W, 1.0, 1.0))
for c in RULES:
    p1[c] = stats(port(P1W, fp[c]["A"], fp[c]["H"]))
p1["B"] = bp1
rep["P1_2005"] = p1
# P2 生产口径：美股也按 v2.2
p2 = {"B": stats(port(MAIN, 1.0, 1.0, us="v22"))}
for c in RULES:
    p2[c] = stats(port(MAIN, F[c]["A"], F[c]["H"], us="v22"))
p2["B_r6"] = stats(port(MAIN, 1.0, 1.0, us="v22"), R6W)
for c in RULES:
    p2[c + "_r6"] = stats(port(MAIN, F[c]["A"], F[c]["H"], us="v22"), R6W)
rep["P2_v22_us"] = p2
# P3 股票 35% + 国债
p3 = {"B": stats(port(MAIN, 1.0, 1.0, eq=0.35))}
for c in RULES:
    p3[c] = stats(port(MAIN, F[c]["A"], F[c]["H"], eq=0.35))
rep["P3_eq35_bond"] = p3
# 只给 A 股 / 只给港股的拆分（报告）与 B 回撤段
split = {}
for c in RULES:
    split[c] = {"A_only": stats(port(MAIN, F[c]["A"], 1.0)), "H_only": stats(port(MAIN, 1.0, F[c]["H"]))}
rep["split"] = split


# P4 按日回撤（L-113 日度口径：港股 3.2% 股息近似、不扣费）
def daily_mdd():
    sp = daily(A_["yh_sp500tr"]); cny = daily(A_["fred_dexchus"]); hkd = daily(N_["fred_dexhkus"])
    a = daily(A_["csi_h00300"]); hs = daily(O_["yahoo_hsi_daily"])
    start, end = pd.Timestamp("2007-03-01"), pd.Timestamp("2026-10-31")
    cal = sp.index.union(a.index).union(hs.index)
    cal = cal[(cal >= start) & (cal <= end)]
    f = lambda s: s.reindex(cal.union(s.index)).ffill().reindex(cal)
    us = (f(sp) * f(cny)).pct_change().fillna(0).to_numpy()
    cn = f(a).pct_change().fillna(0).to_numpy()
    days = pd.Series(cal, index=cal).diff().dt.days.fillna(0).to_numpy()
    hk = (f(hs) * f(cny) / f(hkd)).pct_change().fillna(0).to_numpy() + 0.032 * days / 365.25
    per = cal.to_period("M")
    cash = np.array([CASH[p] for p in per]) * 12 * days / 365.25
    out = {}
    for name, fA, fH in [("B", 1.0, 1.0)] + [(c, F[c]["A"], F[c]["H"]) for c in RULES]:
        navv, w, cur = [1.0], None, None
        for i in range(1, len(cal)):
            p = per[i]
            if p < MAIN[0]:
                continue
            if cur != p:  # 新月第一天按上月末信号设定目标（上月末收盘调仓）
                ga = fA if isinstance(fA, float) else float(fA[p - 1])
                gh = fH if isinstance(fH, float) else float(fH[p - 1])
                w = {"us": 0.43, "cn": 0.36 * ga, "hk": 0.21 * gh}
                w["cash"] = 1 - sum(w.values())
                cur = p
            r = {"us": us[i], "cn": cn[i], "hk": hk[i], "cash": cash[i]}
            g = sum(w[k] * (1 + r[k]) for k in w)
            navv.append(navv[-1] * g)
            w = {k: w[k] * (1 + r[k]) / g for k in w}
        v = np.array(navv)
        out[name] = float((v / np.maximum.accumulate(v) - 1).min())
    return out


rep["P4_daily_mdd"] = daily_mdd()
# P5（描述，事后）：股票占比 e、其余上证国债时，月末回撤 ≤ 25% 的最大 e
p5 = {}
for name, fA, fH in [("B", 1.0, 1.0), ("C1", F["C1"]["A"], F["C1"]["H"])]:
    grid = []
    for e in [x / 100 for x in range(30, 101, 5)]:
        s_ = stats(port(MAIN, fA, fH, eq=e))
        grid.append({"eq": e, "cagr": s_["cagr"], "mdd": s_["mdd"]})
    ok = [g_ for g_ in grid if g_["mdd"] >= -0.25]
    p5[name] = {"grid": grid, "max_eq_mdd25": max(g_["eq"] for g_ in ok) if ok else None}
rep["P5_eq_for_mdd25"] = p5
# 逐年收益（页面用）
yr = {}
for name, r_ in [("B", B)] + [(c, pd.Series(res["candidates"][c]["returns"]).rename(index=lambda k: P(k, "M"))) for c in RULES]:
    g_ = (1 + r_).groupby(r_.index.year).prod() - 1
    yr[name] = {int(k): float(v) for k, v in g_.items()}
rep["yearly"] = yr
res["report"] = rep

# ---------------- 探索网格（探索，不能采用） ----------------
ex = {}
for k in ("V", "T", "L", "G"):
    fa, fh = frac(VOTES["A"], "single", keys=(k,)), frac(VOTES["H"], "single", keys=(k,))
    ex[f"X_{k}_only"] = stats(port(MAIN, fa, fh))
ex["X5_local3"] = stats(port(MAIN, frac(VOTES["A"], "prop", keys=("V", "T", "L")), frac(VOTES["H"], "prop", keys=("V", "T", "L"))))
ex["X6_C1_bond"] = stats(port(MAIN, F["C1"]["A"], F["C1"]["H"], defense="BOND"))
ex["X6_B_ref"] = res["B"]
ex["X7_C2_bond"] = stats(port(MAIN, F["C2"]["A"], F["C2"]["H"], defense="BOND"))
for thr, lab in ((0.70, "X8_V70"), (0.90, "X9_V90")):
    vv = votes(thr)
    ex[lab] = stats(port(MAIN, frac(vv["A"], "prop"), frac(vv["H"], "prop")))
ex["X10_C1_A_only"] = split["C1"]["A_only"]
ex["X11_C1_H_only"] = split["C1"]["H_only"]
ex["X12_C2_maj3"] = stats(port(MAIN, frac(VOTES["A"], "maj3"), frac(VOTES["H"], "maj3")))
res["explore"] = ex

json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
for c in RULES:
    d = res["candidates"][c]
    print(c, d["verdict"], "failed", d["failed"])
    print("  main", {k: round(v, 4) if isinstance(v, float) else v for k, v in d["main"].items()})
    print("  K", round(d["K"]["cagr"], 4), round(d["K"]["mdd"], 4), "avg", round(d["avg_fA"], 3), round(d["avg_fH"], 3))
print("B", {k: round(v, 4) if isinstance(v, float) else v for k, v in res["B"].items()})
