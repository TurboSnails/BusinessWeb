#!/usr/bin/env python3
"""L-091 主实现：按冻结 SPEC（预注册 61f8bd61）计算 → results.json。

用法：cd research-py && uv run python -I ../docs/research/option-income-us-2026-11-30/run.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common as C  # noqa: E402

M = C.M
months, add = M.months, M.add_month
MAIN = months("1986-07", "2026-09")
H1, H2 = months("1986-07", "2006-08"), months("2006-09", "2026-09")
SEG = {"2015": months("2015-01", "2026-09"), "2020": months("2020-01", "2026-09"), "2023": months("2023-01", "2026-09"),
       "2018": months("2018-01", "2026-09"), "post_put": months("2007-07", "2026-09"), "post_bxm": months("2002-05", "2026-09"),
       "2010": months("2010-01", "2026-09")}
CRISES = {"1987": ("1987-09", "1987-11"), "2000-02": ("2000-09", "2002-09"), "2008": ("2007-11", "2009-02"),
          "2020": ("2020-01", "2020-03"), "2022": ("2022-01", "2022-09")}
HIKES = [("1988-03", "1989-05"), ("1994-02", "1995-02"), ("1999-06", "2000-05"), ("2004-06", "2006-06"),
         ("2015-12", "2018-12"), ("2022-03", "2023-07")]
COST, COST2 = 0.0005, 0.0010
FEE, FEE2 = 0.004, 0.008
SEED, NBOOT, BLOCK = 20261130, 10_000, 12

D = C.load_modules()
R, SRC = C.cboe_returns()
MKT, RF = D.MKT, D.RF


def opt(k, fee=FEE):
    return C.net(R[k], fee)


def st(series, ms):
    s = M.stats(series, ms, RF)
    rs = [series[t] for t in ms]
    w, pk, dd, pkm, tr, best = 1.0, 1.0, 0.0, None, None, (0.0, None, None)
    cur_pk = None
    for t in ms:
        w *= 1 + series[t]
        if w >= pk:
            pk, cur_pk = w, t
        d = w / pk - 1
        if d < best[0]:
            best = (d, cur_pk, t)
    s["peak"], s["trough"] = best[1], best[2]
    s["cum"] = M.cum(rs)
    return s


def run(ms, fn, sl, cost=COST):
    return M.run_portfolio(ms, fn, sl, cost)


def sleeves(fee=FEE):
    sl = {"MKT": MKT, "CASH": RF, "SPTR": R["SPTR"]}
    for k in ["PUT", "BXM", "BXMD", "CNDR", "CLL", "BXY"]:
        sl[k] = opt(k, fee)
    return sl


def v22(ms, leg, sl, lag=1, cost=COST, scale=1.0):
    return run(ms, lambda t: {leg: scale * D.w(t, lag), "CASH": 1 - scale * D.w(t, lag)}, sl, cost)


def v22_mix(ms, legs, sl, cost=COST):
    """legs: {套: 股票部分内比例}"""
    def fn(t):
        w = D.w(t)
        out = {k: w * a for k, a in legs.items()}
        out["CASH"] = 1 - w
        return out
    return run(ms, fn, sl, cost)


def hold(ms, leg, sl, cost=COST):
    return run(ms, lambda t: {leg: 1.0}, sl, cost)


def vol(series, ms):
    return float(np.std([series[t] for t in ms], ddof=1) * math.sqrt(12))


def match_scale(ms, target_vol, make):
    lo, hi = 1e-6, 1.0
    if vol(make(hi), ms) <= target_vol:
        return 1.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if vol(make(mid), ms) > target_vol:
            hi = mid
        else:
            lo = mid
        if hi - lo < 1e-10:
            break
    return (lo + hi) / 2


def crisis_segments(series, ms, th=-0.15):
    V, idx = [1.0], [None]
    for t in ms:
        V.append(V[-1] * (1 + series[t]))
        idx.append(t)
    segs, i, n, pk = [], 0, len(V), 0
    while i < n - 1:
        i += 1
        if V[i] >= V[pk]:
            pk = i
            continue
        if V[i] / V[pk] - 1 <= th:
            j, tr = i, i
            while j < n and V[j] < V[pk]:
                if V[j] < V[tr]:
                    tr = j
                j += 1
            segs.append((idx[pk], idx[tr]))
            if j >= n:
                break
            pk, i = j, j
    return segs


def seg_months(seg, ms):
    p, q = seg
    start = ms[0] if p is None else add(p, 1)
    return [t for t in ms if start <= t <= q]


def mdd_list(rs):
    return M.mdd(rs)


def r4(cand, ref, ms, segs):
    contrib = []
    for s in segs:
        sm = seg_months(s, ms)
        contrib.append((M.cum([cand[t] for t in sm]) - M.cum([ref[t] for t in sm]), s, sm))
    best = max(contrib, key=lambda x: x[0])
    keep = [t for t in ms if t not in set(best[2])]
    d = mdd_list([cand[t] for t in keep]) - mdd_list([ref[t] for t in keep])
    return {"segments": [{"peak": s[0], "trough": s[1], "contrib": c} for c, s, _ in contrib],
            "removed": {"peak": best[1][0], "trough": best[1][1], "contrib": best[0]},
            "mdd_cand": mdd_list([cand[t] for t in keep]), "mdd_ref": mdd_list([ref[t] for t in keep]), "diff": d, "pass": d > 0}


def boot_p(cand, ref, ms):
    a = np.array([cand[t] for t in ms])
    b = np.array([ref[t] for t in ms])
    n = len(ms)
    rng = np.random.default_rng(SEED)
    cnt = 0
    diffs = np.empty(NBOOT)
    for k in range(NBOOT):
        u = rng.random(n)
        s = rng.integers(0, n, size=n)
        idx = np.empty(n, dtype=np.int64)
        idx[0] = s[0]
        for j in range(1, n):
            idx[j] = s[j] if u[j] < 1 / BLOCK else (idx[j - 1] + 1) % n
        da = np.cumprod(1 + a[idx])
        db = np.cumprod(1 + b[idx])
        ma = np.min(da / np.maximum.accumulate(np.concatenate([[1.0], da]))[1:] - 1)
        mb = np.min(db / np.maximum.accumulate(np.concatenate([[1.0], db]))[1:] - 1)
        ma, mb = min(ma, 0.0), min(mb, 0.0)
        diffs[k] = ma - mb
        cnt += diffs[k] <= 0
    return {"p": (1 + cnt) / (NBOOT + 1), "median_diff": float(np.median(diffs)), "q05": float(np.quantile(diffs, 0.05))}


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj, run_max = [0.0] * len(ps), 0.0
    for r, i in enumerate(order):
        run_max = max(run_max, min(1.0, (len(ps) - r) * ps[i]))
        adj[i] = run_max
    return adj


def daily_mdd(start, end):
    rows = [r for r in C.daily_put_sptr() if start <= r[0] <= end]

    def mdd(xs):
        pk, dd, pkd, out = xs[0][1], 0.0, xs[0][0], (0.0, None, None)
        for d, v in xs:
            if v >= pk:
                pk, pkd = v, d
            if v / pk - 1 < out[0]:
                out = (v / pk - 1, pkd, d)
        return out
    a = mdd([(r[0], r[1]) for r in rows])
    b = mdd([(r[0], r[2]) for r in rows])
    return {"window": [rows[0][0], rows[-1][0], len(rows)], "put": a[0], "put_peak": a[1], "put_trough": a[2],
            "sptr": b[0], "sptr_peak": b[1], "sptr_trough": b[2], "diff": a[0] - b[0]}


def cum_in(series, a, b):
    return M.cum([series[t] for t in months(a, b)])


def main():
    sl = sleeves()
    sl2 = sleeves(FEE2)
    out = {"prereg": "61f8bd61", "window": [MAIN[0], MAIN[-1], len(MAIN)], "halves": [[H1[0], H1[-1]], [H2[0], H2[-1]]]}

    # ---------------- 主窗口序列（每个窗口单独模拟）
    def build(ms, s=sl, cost=COST, lag=1):
        B = v22(ms, "MKT", s, lag, cost)
        C1 = v22(ms, "PUT", s, lag, cost)
        C2 = hold(ms, "PUT", s, cost)
        H = {t: MKT[t] for t in ms}
        return B, C1, C2, H

    B, C1, C2, H = build(MAIN)
    k = match_scale(MAIN, vol(C1, MAIN), lambda x: v22(MAIN, "MKT", sl, scale=x))
    K1 = v22(MAIN, "MKT", sl, scale=k)
    c = match_scale(MAIN, vol(C2, MAIN), lambda x: run(MAIN, lambda t: {"MKT": x, "CASH": 1 - x}, sl))
    K2 = run(MAIN, lambda t: {"MKT": c, "CASH": 1 - c}, sl)
    Hs = {t: R["SPTR"][t] for t in MAIN}
    Bs = v22(MAIN, "SPTR", sl)
    main_stats = {n: st(s, MAIN) for n, s in [("B", B), ("H", H), ("C1", C1), ("C2", C2), ("K1", K1), ("K2", K2), ("Hs", Hs), ("Bs", Bs)]}
    main_stats["B"]["avg_equity"] = sum(D.w(t) for t in MAIN) / len(MAIN)
    out["main"] = main_stats
    out["k1_scale"], out["k2_share"] = k, c
    S = main_stats

    # ---------------- 门槛
    def thr_c1():
        g = {}
        g["D1"] = {"diff": S["C1"]["mdd"] - S["B"]["mdd"], "pass": S["C1"]["mdd"] - S["B"]["mdd"] >= 0.03}
        g["D2"] = {"diff": S["C1"]["cagr"] - S["B"]["cagr"], "pass": S["C1"]["cagr"] >= S["B"]["cagr"] - 0.005}
        g["D3"] = {"diff": S["C1"]["cagr"] - S["K1"]["cagr"], "pass": S["C1"]["cagr"] > S["K1"]["cagr"]}
        halves = []
        for ms in (H1, H2):
            b, c1, _, _ = build(ms)
            sb, sc = st(b, ms), st(c1, ms)
            halves.append({"mdd_diff": sc["mdd"] - sb["mdd"], "cagr_diff": sc["cagr"] - sb["cagr"],
                           "C1": sc, "B": sb, "pass": sc["mdd"] - sb["mdd"] > 0 and sc["cagr"] >= sb["cagr"] - 0.010})
        g["R1"] = {"halves": halves, "pass": all(h["pass"] for h in halves)}
        b2, c12, _, _ = build(MAIN, lag=2)
        sb, sc = st(b2, MAIN), st(c12, MAIN)
        g["R2"] = {"mdd_diff": sc["mdd"] - sb["mdd"], "cagr_diff": sc["cagr"] - sb["cagr"], "C1": sc, "B": sb,
                   "pass": sc["mdd"] - sb["mdd"] >= 0.03 and sc["cagr"] >= sb["cagr"] - 0.005}
        bs = boot_p(C1, B, MAIN)
        g["R3"] = bs
        segs = crisis_segments(H, MAIN)
        g["R4"] = r4(C1, B, MAIN, segs)
        b5, c15, _, _ = build(MAIN, s=sl2, cost=COST2)
        sb, sc = st(b5, MAIN), st(c15, MAIN)
        g["R5"] = {"mdd_diff": sc["mdd"] - sb["mdd"], "cagr_diff": sc["cagr"] - sb["cagr"], "C1": sc, "B": sb,
                   "pass": sc["mdd"] - sb["mdd"] >= 0.03 and sc["cagr"] >= sb["cagr"] - 0.005}
        ms = SEG["2015"]
        b6, c16, _, _ = build(ms)
        sb, sc = st(b6, ms), st(c16, ms)
        g["R6"] = {"mdd_diff": sc["mdd"] - sb["mdd"], "cagr_diff": sc["cagr"] - sb["cagr"], "C1": sc, "B": sb,
                   "pass": sc["mdd"] - sb["mdd"] > 0 and sc["cagr"] >= sb["cagr"] - 0.010}
        return g

    def thr_c2():
        g = {}
        g["D1"] = {"diff": S["C2"]["mdd"] - S["H"]["mdd"], "pass": S["C2"]["mdd"] - S["H"]["mdd"] >= 0.10}
        g["D2"] = {"diff": S["C2"]["cagr"] - S["H"]["cagr"], "pass": S["C2"]["cagr"] >= S["H"]["cagr"] - 0.010}
        g["D3"] = {"diff": S["C2"]["cagr"] - S["K2"]["cagr"], "pass": S["C2"]["cagr"] > S["K2"]["cagr"]}
        halves = []
        for ms in (H1, H2):
            _, _, c2, h = build(ms)
            sh, sc = st(h, ms), st(c2, ms)
            halves.append({"mdd_diff": sc["mdd"] - sh["mdd"], "cagr_diff": sc["cagr"] - sh["cagr"],
                           "C2": sc, "H": sh, "pass": sc["mdd"] - sh["mdd"] > 0 and sc["cagr"] >= sh["cagr"] - 0.020})
        g["R1"] = {"halves": halves, "pass": all(h["pass"] for h in halves)}
        dm = daily_mdd("1988-01-04", "2026-09-30")
        dm["pass"] = bool(dm["diff"] >= 0.10)
        g["R2"] = dm
        g["R3"] = boot_p(C2, H, MAIN)
        g["R4"] = r4(C2, H, MAIN, crisis_segments(H, MAIN))
        _, _, c25, _ = build(MAIN, s=sl2, cost=COST2)
        sc = st(c25, MAIN)
        g["R5"] = {"mdd_diff": sc["mdd"] - S["H"]["mdd"], "cagr_diff": sc["cagr"] - S["H"]["cagr"], "C2": sc,
                   "pass": sc["mdd"] - S["H"]["mdd"] >= 0.10 and sc["cagr"] >= S["H"]["cagr"] - 0.010}
        ms = SEG["2015"]
        _, _, c26, h6 = build(ms)
        sh, sc = st(h6, ms), st(c26, ms)
        g["R6"] = {"mdd_diff": sc["mdd"] - sh["mdd"], "cagr_diff": sc["cagr"] - sh["cagr"], "C2": sc, "H": sh,
                   "pass": sc["mdd"] - sh["mdd"] > 0 and sc["cagr"] >= sh["cagr"] - 0.020}
        return g

    G = {"C1": thr_c1(), "C2": thr_c2()}
    adj = holm([G["C1"]["R3"]["p"], G["C2"]["R3"]["p"]])
    for i, n in enumerate(["C1", "C2"]):
        G[n]["R3"]["p_holm"] = adj[i]
        G[n]["R3"]["pass"] = bool(adj[i] <= 0.10)
    for n in G:
        main_ok = all(G[n][x]["pass"] for x in ["D1", "D2", "D3"])
        rob = [x for x in ["R1", "R2", "R3", "R4", "R5", "R6"] if not G[n][x]["pass"]]
        failed_main = [x for x in ["D1", "D2", "D3"] if not G[n][x]["pass"]]
        if not main_ok:
            verdict = "不通过"
        elif rob:
            verdict = "部分成立（历史）"
        else:
            verdict = "历史未证伪"
        G[n]["verdict"] = verdict
        G[n]["failed"] = failed_main + rob
    out["gates"] = G

    # ---------------- 报告项
    rep = {}
    rep["same_underlying"] = {"C1_minus_Bs": {"cagr": S["C1"]["cagr"] - S["Bs"]["cagr"], "mdd": S["C1"]["mdd"] - S["Bs"]["mdd"]},
                              "C2_minus_Hs": {"cagr": S["C2"]["cagr"] - S["Hs"]["cagr"], "mdd": S["C2"]["mdd"] - S["Hs"]["mdd"]}}
    PUTg, BXMg = R["PUT"], R["BXM"]
    rep["crises"] = {}
    for name, (a, b) in CRISES.items():
        rep["crises"][name] = {"window": [a, b], "C1": cum_in(C1, a, b), "B": cum_in(B, a, b), "K1": cum_in(K1, a, b),
                               "C2": cum_in(C2, a, b), "H": cum_in(H, a, b), "K2": cum_in(K2, a, b),
                               "PUT_gross": cum_in(PUTg, a, b), "BXM_gross": cum_in(BXMg, a, b), "MKT": cum_in(MKT, a, b),
                               "SPTR": cum_in(R["SPTR"], a, b)}
    rep["segments"] = {}
    for name, ms in SEG.items():
        b, c1, c2, h = build(ms)
        rep["segments"][name] = {"window": [ms[0], ms[-1], len(ms)], "C1": st(c1, ms), "B": st(b, ms), "C2": st(c2, ms), "H": st(h, ms)}
    # 利率影响
    zero = [t for t in MAIN if RF[t] * 12 < 0.0025]
    hike = [t for t in MAIN if any(a <= t <= b for a, b in HIKES) and t not in set(zero)]
    other = [t for t in MAIN if t not in set(zero) | set(hike)]

    def grp(ms):
        rf = np.mean([RF[t] for t in ms]) * 12
        pu = np.mean([PUTg[t] for t in ms]) * 12
        mk = np.mean([MKT[t] for t in ms]) * 12
        return {"n": len(ms), "rf": rf, "put": pu, "put_ex": pu - rf, "mkt_ex": mk - rf,
                "ratio": (pu - rf) / (mk - rf) if mk != rf else None,
                "put_cagr": M.cagr([PUTg[t] for t in ms]), "mkt_cagr": M.cagr([MKT[t] for t in ms])}
    rep["rates"] = {"zero": grp(zero), "hike": grp(hike), "other": grp(other), "all": grp(MAIN),
                    "rf_share_of_put_mean": float(np.mean([RF[t] for t in MAIN]) / np.mean([PUTg[t] for t in MAIN]))}
    up = [t for t in MAIN if MKT[t] > 0]
    dn = [t for t in MAIN if MKT[t] < 0]

    def beta(ms):
        x = np.array([MKT[t] for t in ms])
        y = np.array([PUTg[t] for t in ms])
        return float(np.cov(x, y, ddof=1)[0, 1] / np.var(x, ddof=1))
    years = sorted({t[:4] for t in MAIN})
    wins = 0
    for y in years:
        ms = [t for t in MAIN if t[:4] == y]
        wins += M.cum([PUTg[t] for t in ms]) > M.cum([MKT[t] for t in ms])
    rep["beta"] = {"all": beta(MAIN), "up": beta(up), "down": beta(dn), "years_put_beats_mkt": [wins, len(years)]}
    # ETF
    etf = {}
    spy, _ = C.etf_monthly("SPY")
    sly = {"SPY": spy, "CASH": RF}
    for sym, start in [("JEPI", "2020-06"), ("QYLD", "2014-01"), ("XYLD", "2013-07")]:
        r, _ = C.etf_monthly(sym)
        ms = months(start, "2026-09")
        etf[sym] = {"window": [ms[0], ms[-1], len(ms)], "etf": st(r, ms), "SPY": st(spy, ms)}
        sly[sym] = r
    ms = months("2013-07", "2026-09")
    etf["XYLD"]["tracking_vs_BXM_gross"] = M.cagr([sly["XYLD"][t] for t in ms]) - M.cagr([BXMg[t] for t in ms])
    vx = run(ms, lambda t: {"XYLD": D.w(t), "CASH": 1 - D.w(t)}, sly)
    vs = run(ms, lambda t: {"SPY": D.w(t), "CASH": 1 - D.w(t)}, sly)
    etf["v22_xyld_vs_spy"] = {"window": [ms[0], ms[-1], len(ms)], "XYLD": st(vx, ms), "SPY": st(vs, ms)}
    rep["etf"] = etf
    out["report"] = rep

    # ---------------- 探索
    X = {}

    def xrow(fn, ref_fn, ms_main, ms_h1, ms_h2, ms15):
        res = {}
        for lab, ms in [("main", ms_main), ("h1", ms_h1), ("h2", ms_h2), ("2015", ms15)]:
            a, r_ = fn(ms), ref_fn(ms)
            sa, sr = st(a, ms), st(r_, ms)
            res[lab] = {"cagr": sa["cagr"], "mdd": sa["mdd"], "sharpe": sa["sharpe"], "ref_cagr": sr["cagr"], "ref_mdd": sr["mdd"],
                        "ref_sharpe": sr["sharpe"], "cagr_diff": sa["cagr"] - sr["cagr"], "mdd_diff": sa["mdd"] - sr["mdd"]}
        return res
    Bf = lambda ms: v22(ms, "MKT", sl)  # noqa: E731
    Hf = lambda ms: {t: MKT[t] for t in ms}  # noqa: E731
    X["X1"] = xrow(lambda ms: v22_mix(ms, {"PUT": 0.5, "MKT": 0.5}, sl), Bf, MAIN, H1, H2, SEG["2015"])
    X["X2"] = xrow(lambda ms: v22(ms, "BXM", sl), Bf, MAIN, H1, H2, SEG["2015"])
    X["X3"] = xrow(lambda ms: v22_mix(ms, {"BXM": 0.5, "MKT": 0.5}, sl), Bf, MAIN, H1, H2, SEG["2015"])
    X["X4"] = xrow(lambda ms: v22(ms, "BXMD", sl), Bf, MAIN, H1, H2, SEG["2015"])
    m5 = months("1988-07", "2026-09")
    h = len(m5) // 2 + len(m5) % 2
    X["X5"] = xrow(lambda ms: v22(ms, "BXY", sl), Bf, m5, m5[:h], m5[h:], SEG["2015"])
    X["X6"] = xrow(lambda ms: v22(ms, "CLL", sl), Bf, MAIN, H1, H2, SEG["2015"])
    X["X7"] = xrow(lambda ms: hold(ms, "BXM", sl), Hf, MAIN, H1, H2, SEG["2015"])
    X["X8"] = xrow(lambda ms: hold(ms, "BXMD", sl), Hf, MAIN, H1, H2, SEG["2015"])
    X["X9"] = xrow(lambda ms: hold(ms, "CNDR", sl), Hf, MAIN, H1, H2, SEG["2015"])
    X["X10"] = xrow(lambda ms: run(ms, lambda t: {"PUT": 0.5, "MKT": 0.5}, sl), Hf, MAIN, H1, H2, SEG["2015"])
    X["X5"]["window"] = [m5[0], m5[-1], len(m5)]
    out["explore"] = X
    out["source_counts"] = {k: {s: sum(1 for t in MAIN if SRC[k].get(t) == s) for s in ("master", "cdn", "yahoo")} for k in SRC}

    (HERE / "results.json").write_text(json.dumps(out, indent=1, ensure_ascii=False, default=float) + "\n")
    brief = {n: {"verdict": G[n]["verdict"], "failed": G[n]["failed"]} for n in G}
    print(json.dumps(brief, ensure_ascii=False))
    for n in ["B", "H", "C1", "C2", "K1", "K2", "Bs", "Hs"]:
        s = S[n]
        print(f"{n:3s} cagr {s['cagr']:.4%} mdd {s['mdd']:.4%} ({s['peak']}→{s['trough']}) vol {s['vol']:.4%} sharpe {s['sharpe']:.3f}")


if __name__ == "__main__":
    main()
