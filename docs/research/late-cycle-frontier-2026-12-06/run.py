#!/usr/bin/env python3
"""L-130 主实现：按 SPEC 计算 B / H / C1 / C2、门槛 D1–D3、R1–R6 与探索 E1–E15 → results.json。"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common as C  # noqa: E402

sys.path.insert(0, str(C.R / "strategy-optimize-2026-11-30"))
from modules import run_portfolio  # noqa: E402


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


C.check_sha()
MKT, RF, TIER, BELOW = C.load_portfolio()
NAMES, RR, FIRMS, SIZE = C.load_industry()
MAIN = C.months(*C.MAIN)
N = len(MAIN)
H1, H2 = MAIN[: N // 2], MAIN[N // 2:]
SEG = {"main": MAIN, "H1": H1, "H2": H2, "s2015": C.months("2015-01", C.MAIN[1]),
       "s2020": C.months("2020-01", C.MAIN[1]), "s2023": C.months("2023-01", C.MAIN[1]),
       "postC1": C.months("2020-07", C.MAIN[1]), "postC2": C.months("2017-03", C.MAIN[1])}
SIG_MS = C.months("1972-01", "2026-11")

SLEEVES = {"MKT": MKT, "CASH": RF}
for i in range(len(NAMES)):
    SLEEVES[f"I{i}"] = {t: (r[i] if r[i] is not None else 0.0) for t, r in RR.items()}

# ---------------------------------------------------------------- 统计
def cagr(rs):
    w = 1.0
    for r in rs:
        w *= 1 + r
    return w ** (12 / len(rs)) - 1


def mdd(rs):
    w = pk = 1.0
    dd = 0.0
    for r in rs:
        w *= 1 + r
        pk = max(pk, w)
        dd = min(dd, w / pk - 1)
    return dd


def stats(ser, ms):
    rs = [ser[t] for t in ms]
    ex = np.array([ser[t] - RF[t] for t in ms])
    return {"cagr": cagr(rs), "mdd": mdd(rs), "vol": float(np.std(rs, ddof=1) * math.sqrt(12)),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))}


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
    a, b = seg
    i0 = 0 if a is None else ms.index(a) + 1
    return ms[i0: ms.index(b) + 1]


SEGS = crisis_segments(MKT, MAIN)


def seg_ret(ser, seg):
    w = 1.0
    for t in seg_months(seg, MAIN):
        w *= 1 + ser[t]
    return w - 1


def closs(ser):
    return sum(seg_ret(ser, s) for s in SEGS)


# ---------------------------------------------------------------- 信号
RZ = C.rzone(SIG_MS)
RZ6 = C.rzone(SIG_MS, lag=6)
RZ0 = C.rzone(SIG_MS, lag=0)
RZX = C.rzone(SIG_MS, mode="expanding")
FL = C.gsy_flags(RR, MKT)
FL0 = C.gsy_flags(RR, MKT, use_acc=False)
X, EV = C.exclusion_schedule(FL)
X0, EV0 = C.exclusion_schedule(FL0)


def w_v22(t, lag=1):
    return C.SHARE[TIER[C.add_month(t, -lag)]]


def step(t, k):
    return C.SHARE[C.shift_tier(TIER[C.add_month(t, -1)], k)]


def eq_target(e):
    return {"MKT": e, "CASH": 1 - e}


def excl_target(e, xs, t, mode="cash"):
    """股票比例 e，股票部分排除集合 xs（换现金或换其余行业）。返回 (目标权重, 实际股票比例)。"""
    tgt = {"MKT": e, "CASH": 1 - e}
    if not xs:
        return tgt, e
    om = C.ind_weights(t, RR, FIRMS, SIZE)
    if om is None:
        return tgt, e
    s = sum(om[i] for i in xs)
    if mode == "cash":
        for i in xs:
            if om[i] > 0:
                tgt[f"I{i}"] = -e * om[i]
        tgt["CASH"] = 1 - e + e * s
        return tgt, e * (1 - s)
    tgt["MKT"] = e / (1 - s)
    for i in xs:
        if om[i] > 0:
            tgt[f"I{i}"] = -e * om[i] / (1 - s)
    return tgt, e


def make(kind, **kw):
    """→ (target_fn(t), share_fn(t))。"""
    ind = kw.get("ind")  # 可选：覆盖 C1 指示（安慰剂）
    xmap = kw.get("xmap", X)
    lag = kw.get("lag", 1)

    def rz_on(t, R=RZ, key="rz"):
        if ind is not None:
            return ind[t]
        return R[C.add_month(t, -lag)][key]

    def f(t):
        if kind == "B":
            return eq_target(w_v22(t)), w_v22(t)
        if kind == "H":
            return {"MKT": 1.0}, 1.0
        if kind in ("C1", "E4", "E5", "E11a", "E11b", "E13"):
            R, key = {"C1": (RZ, "rz"), "E4": (RZ, "hh"), "E5": (RZ, "biz"), "E11a": (RZ6, "rz"), "E11b": (RZ0, "rz"),
                      "E13": (RZX, "rz")}[kind]
            e = step(t, -1) if rz_on(t, R, key) else w_v22(t)
            return eq_target(e), e
        if kind in ("C2", "E1", "E2"):
            xm = X0 if kind == "E1" else xmap
            src = C.add_month(t, -(lag - 1))  # lag=2 → 用 X(t−1)
            xs = xm.get(src, set())
            return excl_target(w_v22(t), xs, t, "rest" if kind == "E2" else "cash")
        if kind == "E8":
            p = C.add_month(t, -1)
            k = -2 if (RZ[p]["rz"] and BELOW[p]) else (-1 if RZ[p]["rz"] else 0)
            e = step(t, k)
            return eq_target(e), e
        if kind == "E9":
            p = C.add_month(t, -1)
            e = 1.0 if (not RZ[p]["rz"] and not BELOW[p]) else w_v22(t)
            return eq_target(e), e
        if kind == "E10":
            p = C.add_month(t, -1)
            up = SVUP.get(p, False)
            e = step(t, -1) if (RZ[p]["rz"] and up) else w_v22(t)
            return eq_target(e), e
        if kind == "E14":
            e = step(t, -1) if RZ[C.add_month(t, -1)]["rz"] else w_v22(t)
            return excl_target(e, X.get(t, set()), t, "cash")
        if kind == "E15":
            e = step(t, -1) if DT.get(C.add_month(t, -1), False) else w_v22(t)
            return eq_target(e), e
        if kind == "E6b":
            e = step(t, -1) if KMZ[t] <= 0 else w_v22(t)
            return eq_target(e), e
        if kind == "E6a":
            e = 1.0 if KMZ[t] > 0 else 0.0
            return eq_target(e), e
        if kind == "CONST":
            return eq_target(kw["c"]), kw["c"]
        raise KeyError(kind)
    return f


def run(kind, ms, cost=0.0005, **kw):
    f = make(kind, **kw)
    shares = {}

    def tf(t):
        tgt, e = f(t)
        shares[t] = e
        return tgt
    ser = run_portfolio(ms, tf, SLEEVES, cost=0.0 if kind == "H" else cost)
    return ser, float(np.mean([shares[t] for t in ms]))


# ---------------------------------------------------------------- 辅助信号
GWRAW = C.load_gw()
SV = {m: float(r["svar"]) for m, r in GWRAW.items() if r["svar"]}
SVUP = {}
for m in SV:
    a = [SV.get(C.add_month(m, -k)) for k in range(12)]
    b = [SV.get(C.add_month(m, -k)) for k in range(12, 24)]
    if None not in a and None not in b:
        SVUP[m] = sum(a) / 12 > sum(b) / 12
# Davis-Taylor：私人信贷 / GDP 12 个季度变化 > 扩展中位数
_db, _dh, _gdp = C.fred("TBSDODNS"), C.fred("CMDEBT"), C.fred("GDP")
_tot = {q: _db[q] + _dh[q] for q in _db if q in _dh}
_d3 = C.credit_d3(_tot, _gdp)
DT = {}
for m in SIG_MS:
    q = C.latest_q(_d3, m)
    if q is None:
        continue
    hist = [_d3[k] for k in _d3 if k <= q]
    if len(hist) >= 40:
        DT[m] = _d3[q] > C.quant(hist, 0.5)


# ---------------------------------------------------------------- KMZ（E6）
def kmz_forecasts():
    pz = _load("pz_common", C.R / "predictor-zoo-us-2026-11-30/common.py")
    raw = pz.load_raw()
    Xp = pz.predictors(raw)
    y = pz.target(raw)
    vars_ = list(pz.MACRO)
    ms = sorted(y)
    xs = {}
    for m in ms:
        v = [Xp[k].get(m) for k in vars_] + [y[m]]
        if None not in v:
            xs[m] = np.array(v)
    keys = sorted(xs)
    # 扩展窗口标准差（截至 m，含 m）
    arr = np.array([xs[m] for m in keys])
    csum, csq = np.cumsum(arr, 0), np.cumsum(arr ** 2, 0)
    cnt = np.arange(1, len(keys) + 1)[:, None]
    sd = np.sqrt(np.maximum(csq / cnt - (csum / cnt) ** 2, 1e-18) * cnt / np.maximum(cnt - 1, 1))
    Z = {m: arr[i] / sd[i] for i, m in enumerate(keys) if i >= 35}
    rng = np.random.default_rng(20261206)
    W = rng.standard_normal((arr.shape[1], 6000))

    def feat(z):
        u = 2.0 * z @ W
        return np.concatenate([np.sin(u), np.cos(u)])
    F = {m: feat(z) for m, z in Z.items()}
    out = {}
    for t in C.months("1950-01", "2026-01"):
        tr = [C.add_month(t, -k) for k in range(12, 0, -1)]   # 收益月 s ∈ t−12 … t−1
        if any(C.add_month(s, -1) not in F for s in tr) or C.add_month(t, -1) not in F:
            continue
        ys = np.array([y[s] for s in tr])
        sdy = np.std(ys, ddof=1)
        S = np.array([F[C.add_month(s, -1)] for s in tr])
        a = np.linalg.solve(S @ S.T + 1000 * 12 * np.eye(12), ys / sdy)
        out[t] = float(F[C.add_month(t, -1)] @ (S.T @ a)) * sdy   # 换回收益单位（用训练窗标准差）
    return out, y


KMZ, YGW = kmz_forecasts()


# ---------------------------------------------------------------- 门槛
def full_candidate(kind):
    out = {}
    ser_c, sh_c = run(kind, MAIN)
    ser_b, sh_b = run("B", MAIN)
    sc, sb = stats(ser_c, MAIN), stats(ser_b, MAIN)
    const, _ = run("CONST", MAIN, c=sh_c)
    scon = stats(const, MAIN)
    out["main"] = {"C": {**sc, "avgShare": sh_c}, "B": {**sb, "avgShare": sh_b}, "CONST": scon}
    d_mdd, d_cagr = sc["mdd"] - sb["mdd"], sc["cagr"] - sb["cagr"]
    g = {}
    g["D1"] = {"value": d_mdd, "pass": d_mdd >= 0.03}
    g["D2"] = {"value": d_cagr, "pass": d_cagr >= -0.005}
    g["D3"] = {"value": sc["cagr"] - scon["cagr"], "pass": sc["cagr"] > scon["cagr"]}
    # 分段
    segs = {}
    for k in ("H1", "H2", "s2015", "s2020", "s2023", "postC1" if kind == "C1" else "postC2"):
        a, _ = run(kind, SEG[k])
        b, _ = run("B", SEG[k])
        h, _ = run("H", SEG[k])
        segs[k] = {"C": stats(a, SEG[k]), "B": stats(b, SEG[k]), "H": stats(h, SEG[k])}
    out["segments"] = segs

    def ok(k):
        s = segs[k]
        return s["C"]["mdd"] - s["B"]["mdd"] > 0 and s["C"]["cagr"] - s["B"]["cagr"] >= -0.01
    g["R1"] = {"value": {k: [segs[k]["C"]["mdd"] - segs[k]["B"]["mdd"], segs[k]["C"]["cagr"] - segs[k]["B"]["cagr"]] for k in ("H1", "H2")},
               "pass": ok("H1") and ok("H2")}
    # R2
    l2, _ = run(kind, MAIN, lag=2)
    s2 = stats(l2, MAIN)
    g["R2"] = {"value": [s2["mdd"] - sb["mdd"], s2["cagr"] - sb["cagr"]],
               "pass": s2["mdd"] - sb["mdd"] >= 0.03 and s2["cagr"] - sb["cagr"] >= -0.005}
    out["lag2"] = s2
    # R3
    base_cl = closs(ser_c)
    if kind == "C1":
        I = [RZ[C.add_month(t, -1)]["rz"] for t in MAIN]
    else:
        I = [X.get(t, set()) for t in MAIN]
    cls = []
    for tau in range(12, N - 11):
        sh = {MAIN[i]: I[(i - tau) % N] for i in range(N)}
        if kind == "C1":
            s_, _ = run("C1", MAIN, ind=sh)
        else:
            s_, _ = run("C2", MAIN, xmap=sh)
        cls.append(closs(s_))
    p = (1 + sum(1 for c in cls if c >= base_cl)) / (len(cls) + 1)
    g["R3"] = {"value": p, "cl": base_cl, "clB": closs(ser_b), "nShift": len(cls), "pass": p <= 0.10 / 18}
    out["placebo"] = {"p": p, "clMedian": float(np.median(cls)), "cl": base_cl}
    # R4
    diffs = [(seg_ret(ser_c, s) - seg_ret(ser_b, s), s) for s in SEGS]
    best = max(diffs, key=lambda d: d[0])[1]
    drop = set(seg_months(best, MAIN))
    keep = [t for t in MAIN if t not in drop]
    r4 = mdd([ser_c[t] for t in keep]) - mdd([ser_b[t] for t in keep])
    g["R4"] = {"value": r4, "dropped": [best[0], best[1]], "pass": r4 > 0}
    # R5
    c5, _ = run(kind, MAIN, cost=0.001)
    b5, _ = run("B", MAIN, cost=0.001)
    s5c, s5b = stats(c5, MAIN), stats(b5, MAIN)
    g["R5"] = {"value": [s5c["mdd"] - s5b["mdd"], s5c["cagr"] - s5b["cagr"]],
               "pass": s5c["mdd"] - s5b["mdd"] >= 0.03 and s5c["cagr"] - s5b["cagr"] >= -0.005}
    g["R6"] = {"value": [segs["s2015"]["C"]["mdd"] - segs["s2015"]["B"]["mdd"], segs["s2015"]["C"]["cagr"] - segs["s2015"]["B"]["cagr"]],
               "pass": ok("s2015")}
    out["gates"] = g
    main_ok = all(g[k]["pass"] for k in ("D1", "D2", "D3"))
    rob_ok = all(g[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
    out["verdict"] = "历史未证伪" if main_ok and rob_ok else ("部分成立（历史）" if main_ok else "不通过")
    out["crisis"] = [{"seg": [s[0], s[1]], "C": seg_ret(ser_c, s), "B": seg_ret(ser_b, s), "H": seg_ret(MKT, s)} for s in SEGS]
    return out, ser_c, ser_b


def explore(kind, ms=MAIN):
    a, sh = run(kind, ms)
    b, _ = run("B", ms)
    sa, sb = stats(a, ms), stats(b, ms)
    r15 = [m for m in SEG["s2015"] if m in ms]
    a15, _ = run(kind, r15)
    b15, _ = run("B", r15)
    s15a, s15b = stats(a15, r15), stats(b15, r15)
    return {"window": [ms[0], ms[-1]], **sa, "avgShare": sh, "B": sb, "dCagr": sa["cagr"] - sb["cagr"], "dMdd": sa["mdd"] - sb["mdd"],
            "s2015": {"dCagr": s15a["cagr"] - s15b["cagr"], "dMdd": s15a["mdd"] - s15b["mdd"], "cagr": s15a["cagr"], "mdd": s15a["mdd"]}}


def e3():
    import csv
    out = {}
    P = C.spx_close()
    for name, path, cols in (("nasdaq", C.NDX, ("nasdaqcom_fred", "ixic_yahoo")), ("sox", C.SOX, ("sox_yahoo", "sox_nasdaq"))):
        last = {}
        with open(path) as f:
            for r in csv.DictReader(f):
                v = next((r[c] for c in cols if r.get(c)), None)
                if v:
                    last[r["date"][:7]] = float(v)
        ms = sorted(last)[:-1] if sorted(last)[-1] > "2026-11" else sorted(last)
        ms = [m for m in ms if m <= "2026-10"]
        ret = {m: last[m] / last[C.add_month(m, -1)] - 1 for m in ms if C.add_month(m, -1) in last}
        spr = {m: P[m] / P[C.add_month(m, -1)] - 1 for m in P if C.add_month(m, -1) in P}
        flags = {}
        for m in ms:
            h60 = [C.add_month(m, -k) for k in range(60)]
            if any(h not in ret for h in h60) or any(h not in spr for h in h60[:24]):
                continue
            two = h60[:24]
            c2 = C.cum([ret[h] for h in two])
            c1 = C.cum([ret[h] for h in two[12:]])
            c5 = C.cum([ret[h] for h in h60])
            m2 = C.cum([spr[h] for h in two])
            flags[m] = {0} if (c2 >= 1 and c2 - m2 >= 1 and c5 >= 0.5 and c2 - c1 >= C.GSY_ACC) else set()
        Xs, ev = C.exclusion_schedule(flags)
        evm = [e[1] for e in ev]
        # 事后 24 个月最大回撤
        def fwd_dd(m):
            seq = [ret[C.add_month(m, k)] for k in range(1, 25) if C.add_month(m, k) in ret]
            return mdd(seq) if len(seq) == 24 else None
        allm = [fwd_dd(m) for m in flags]
        allm = [d for d in allm if d is not None]
        evd = [(m, fwd_dd(m)) for m in evm]
        tm = [m for m in sorted(ret) if m > min(flags) if flags]
        strat = [RF[t] if Xs.get(t) else ret[t] for t in tm if t in RF]
        hold = [ret[t] for t in tm if t in RF]
        out[name] = {"events": [{"m": m, "fwdMdd24": d} for m, d in evd],
                     "uncondCrashRate": sum(1 for d in allm if d <= -0.4) / len(allm), "nMonths": len(allm),
                     "eventCrashRate": (sum(1 for _, d in evd if d is not None and d <= -0.4) / max(1, sum(1 for _, d in evd if d is not None))),
                     "strategy": {"window": [tm[0], [t for t in tm if t in RF][-1]], "cagr": cagr(strat), "mdd": mdd(strat)},
                     "hold": {"cagr": cagr(hold), "mdd": mdd(hold)}}
    tech = [NAMES.index(k) for k in ("Chips", "Hardw", "Softw")]
    out["kf49Tech"] = [{"industry": NAMES[i], "trigger": m} for i, m in EV if i in tech]
    return out


def e7():
    rows = {True: [], False: []}
    dds = {True: [], False: []}
    for m in C.months("1973-01", "2024-09"):
        f12 = [C.add_month(m, k) for k in range(1, 13)]
        f24 = [C.add_month(m, k) for k in range(1, 25)]
        ex = sum(math.log(1 + MKT[t]) - math.log(1 + RF[t]) for t in f12)
        on = RZ[m]["rz"]
        rows[on].append(ex)
        dds[on].append(mdd([MKT[t] for t in f24]) <= -0.2)
    return {k: {"n": len(rows[v]), "avgEx12": float(np.mean(rows[v])), "dd20Rate24": float(np.mean(dds[v]))}
            for k, v in (("rz", True), ("notRz", False))}


def e12():
    out = []
    latest_rz = max(m for m in SIG_MS if RZ[m]["eq3"] is not None)
    for m in ("1999-12", "2007-06", "2021-12", latest_rz):
        r = RZ[m]
        xs = X.get(C.add_month(m, 1), set()) if C.add_month(m, 1) in X else None
        out.append({"m": m, **{k: r[k] for k in ("biz", "hh", "rz", "credB", "credH", "eq3", "hp3", "qB", "qH", "qP")},
                    "gsyExcluded": None if xs is None else sorted(NAMES[i] for i in xs)})
    lastX = max(X)
    out.append({"m": "GSY 最新", "gsyMonth": lastX, "gsyExcluded": sorted(NAMES[i] for i in X[lastX])})
    return out


def main():
    res = {"study": "L-130", "window": list(C.MAIN), "crisisSegments": [[a, b] for a, b in SEGS]}
    hser, _ = run("H", MAIN)
    bser, bsh = run("B", MAIN)
    res["H"] = stats(hser, MAIN)
    res["B"] = {**stats(bser, MAIN), "avgShare": bsh}
    res["segmentsHB"] = {}
    for k, ms in SEG.items():
        h, _ = run("H", ms)
        b, _ = run("B", ms)
        res["segmentsHB"][k] = {"window": [ms[0], ms[-1]], "H": stats(h, ms), "B": stats(b, ms)}
    for k in ("C1", "C2"):
        res[k], _, _ = full_candidate(k)
        print(k, res[k]["verdict"], json.dumps({g: v["pass"] for g, v in res[k]["gates"].items()}), flush=True)
    # Holm（m = 4：L-115 p 0.679、L-118（无 R3 平移 p，按 1 计）、本份两个）只报告
    ps = sorted([res["C1"]["gates"]["R3"]["value"], res["C2"]["gates"]["R3"]["value"]])
    res["holmM4"] = {"pSorted": ps, "note": "只报告；判定用 Bonferroni 0.10/18"}
    ex = {}
    for k in ("E1", "E2", "E4", "E5", "E8", "E9", "E11a", "E11b", "E13", "E14", "E15"):
        ex[k] = explore(k)
    gw_ms = C.months("1973-02", "2026-01")
    ex["E10"] = explore("E10", gw_ms)
    ex["E6a"] = explore("E6a", gw_ms)
    ex["E6b"] = explore("E6b", gw_ms)
    # KMZ 描述：R²_OS（对 0）、与过去 12 个月收益的相关、无约束择时夏普
    ks = [t for t in sorted(KMZ) if t <= "2025-12"]
    f = np.array([KMZ[t] for t in ks])
    yv = np.array([YGW[t] for t in ks])
    mom = np.array([sum(YGW[C.add_month(t, -k)] for k in range(1, 13)) for t in ks])
    pos = f * yv
    ex["E6desc"] = {"n": len(ks), "r2os_vs0": float(1 - np.sum((yv - f) ** 2) / np.sum(yv ** 2)),
                    "corrWithMom12": float(np.corrcoef(f, mom)[0, 1]), "shareLong": float(np.mean(f > 0)),
                    "timingSharpe": float(pos.mean() / pos.std(ddof=1) * math.sqrt(12)),
                    "timingSharpe2015": float(pos[np.array(ks) >= "2015-01"].mean() / pos[np.array(ks) >= "2015-01"].std(ddof=1) * math.sqrt(12))}
    ex["E3"] = e3()
    ex["E7"] = e7()
    ex["E12"] = e12()
    res["explore"] = ex
    res["rzMonths"] = [m for m in C.months("1973-01", "2026-08") if RZ[m]["rz"]]
    res["rzSpells"] = spells(res["rzMonths"])
    res["gsyEvents"] = [{"industry": NAMES[i], "trigger": m} for i, m in EV if m >= "1973-01"]
    res["gsyEventsPriceOnly"] = len([1 for i, m in EV0 if m >= "1973-01"])
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print("done")


def spells(ms):
    out = []
    for m in ms:
        if out and C.add_month(out[-1][1], 1) == m:
            out[-1][1] = m
        else:
            out.append([m, m])
    return out


if __name__ == "__main__":
    main()
