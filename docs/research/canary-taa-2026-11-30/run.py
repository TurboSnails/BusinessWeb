#!/usr/bin/env python3
"""L-089 主实现：按 SPEC.md（92a41d74 冻结）计算 C1、C2、对照、逐条门槛、报告项与探索网格 → results.json。"""
import json
import math
import sys
from collections import Counter
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import ctcommon as C  # noqa: E402

M = C.M
D, A = C.load()
RF = D.RF
WIN = M.months("1995-06", "2026-09")
H1, H2 = M.months("1995-06", "2011-01"), M.months("2011-02", "2026-09")
PRE, POST = M.months("1995-06", "2018-07"), M.months("2018-08", "2026-09")
SEG = {"2015": M.months("2015-01", "2026-09"), "2020": M.months("2020-01", "2026-09"), "2023": M.months("2023-01", "2026-09")}
assert len(WIN) == 376 and len(H1) == len(H2) == 188

SL = dict(D.sleeves)
for a in A.RET:
    SL[a] = A.RET[a]
SL["BIL"] = RF


# ---------------------------------------------------------------- 统计
def mdd_info(rs, ms):
    w, pk, pkm, dd, out = 1.0, 1.0, None, 0.0, (0.0, None, None)
    for r, m in zip(rs, ms):
        w *= 1 + r
        if w > pk:
            pk, pkm = w, m
        if w / pk - 1 < dd:
            dd = w / pk - 1
            out = (dd, pkm, m)
    return out


def st(series, ms):
    s = M.stats(series, ms, RF)
    dd, p, t = mdd_info([series[x] for x in ms], ms)
    s.update({"ddPeak": p, "ddTrough": t})
    return s


def run(ms, fn, cost=0.0005):
    return M.run_portfolio(ms, fn, SL, cost=cost)


def merge(*pairs):
    out = {}
    for k, v in pairs:
        if v != 0:
            out[k] = out.get(k, 0.0) + v
    return out


def argmax(names, f, m):
    best, bv = None, None
    for n in names:
        v = f(n, m)
        if bv is None or v > bv:
            best, bv = n, v
    return best


# ---------------------------------------------------------------- 信号
SIGM = M.months("1995-05", "2026-09")
BMAP = {m: C.canary_bad(A, m) for m in SIGM}
ZMAP = {m: argmax(["SHY", "IEF", "LQD"], A.m13612w, m) for m in SIGM}


def b_shift(tau):
    S = M.months("1995-05", "2026-08")
    n = len(S)
    out = dict(BMAP)
    for i, s in enumerate(S):
        out[s] = BMAP[S[(i + tau) % n]]
    return out


# ---------------------------------------------------------------- 写法
def sm(t, lag):
    """信号月；晚一个月检验的 1995-06 改用 1995-05（CLARIFY-1，B 与候选相同）。"""
    s = M.add_month(t, -lag)
    return max(s, "1995-05") if lag == 2 else s


def wv(t, lag=1):
    return M.SHARE[D.TIER[sm(t, lag)]]


def f_B(lag=1):
    return lambda t: merge(("MKT", wv(t, lag)), ("CASH", 1 - wv(t, lag)))


def f_C1(lag=1, bmap=None, cut_to="Z", mom="w"):
    bm = bmap or BMAP

    def fn(t):
        s = sm(t, lag)
        w = wv(t, lag)
        b = bm[s] if mom == "w" else C.canary_bad(A, s, mom="13612u")
        z = ZMAP[s] if cut_to == "Z" else "CASH"
        return merge(("MKT", w * (1 - b / 2)), (z, w * b / 2), ("CASH", 1 - w))
    return fn


def f_C2(lag=1, bmap=None):
    bm = bmap or BMAP

    def fn(t):
        s = sm(t, lag)
        if bm[s] == 0:
            return {"MKT": 1.0}
        w = wv(t, lag)
        return merge(("MKT", w), ("CASH", 1 - w))
    return fn


def f_static(kappa):
    def fn(t):
        s = M.add_month(t, -1)
        w = D.w(t)
        return merge(("MKT", w * kappa), (ZMAP[s], w * (1 - kappa)), ("CASH", 1 - w))
    return fn


H = {t: D.MKT[t] for t in WIN}
RES = {"B": run(WIN, f_B()), "C1": run(WIN, f_C1()), "C2": run(WIN, f_C2())}
EQ = {"B": np.mean([D.w(t) for t in WIN]),
      "C1": np.mean([D.w(t) * (1 - BMAP[M.add_month(t, -1)] / 2) for t in WIN]),
      "C2": np.mean([1.0 if BMAP[M.add_month(t, -1)] == 0 else D.w(t) for t in WIN]), "H": 1.0}


def win_stats(fnmap, ms, cost=0.0005):
    out = {}
    for k, fn in fnmap.items():
        r = H if k == "H" else run(ms, fn, cost)
        out[k] = st(r, ms)
    return out


FN = {"B": f_B(), "C1": f_C1(), "C2": f_C2(), "H": None}
main = {k: st(H if k == "H" else RES[k], WIN) for k in FN}
for k in main:
    main[k]["avgEquity"] = float(EQ[k])
periods = {}
for name, ms in [("H1", H1), ("H2", H2), ("pre", PRE), ("post", POST)] + [(k, v) for k, v in SEG.items()]:
    periods[name] = win_stats(FN, ms)

# ---------------------------------------------------------------- 门槛
pp = 100.0


def dmdd(a, b):
    return (a["mdd"] - b["mdd"]) * pp  # >0 表示 a 更浅


def dcagr(a, b):
    return (a["cagr"] - b["cagr"]) * pp


gates = {"C1": [], "C2": []}
c1, c2, b0 = main["C1"], main["C2"], main["B"]
# 主门槛
kappa = float(np.mean([1 - BMAP[M.add_month(t, -1)] / 2 for t in WIN]))
S_static = st(run(WIN, f_static(kappa)), WIN)
gates["C1"] += [
    {"id": "D1", "pass": dmdd(c1, b0) >= 3.0, "val": dmdd(c1, b0)},
    {"id": "D2", "pass": dcagr(c1, b0) >= -0.5, "val": dcagr(c1, b0)},
    {"id": "D3", "pass": c1["cagr"] >= S_static["cagr"], "val": dcagr(c1, S_static), "static": S_static, "kappa": kappa},
]
gates["C2"] += [
    {"id": "O1", "pass": dcagr(c2, b0) >= 1.0, "val": dcagr(c2, b0)},
    {"id": "O2", "pass": dmdd(c2, b0) >= -3.0, "val": dmdd(c2, b0)},
    {"id": "O3", "pass": c2["sharpe"] >= b0["sharpe"], "val": c2["sharpe"] - b0["sharpe"]},
]
# R1 两半
for cand in ("C1", "C2"):
    rows = []
    ok = True
    for h in ("H1", "H2"):
        P = periods[h]
        dc, dm = dcagr(P[cand], P["B"]), dmdd(P[cand], P["B"])
        rows.append({"half": h, "dCagr": dc, "dMdd": dm})
        ok &= (dm > 0 and dc >= -1.0) if cand == "C1" else (dc > 0 and dm >= -6.0)
    gates[cand].append({"id": "R1", "pass": bool(ok), "halves": rows})
# R2 晚一个月
lagS = {"B": st(run(WIN, f_B(2)), WIN), "C1": st(run(WIN, f_C1(2)), WIN), "C2": st(run(WIN, f_C2(2)), WIN)}
gates["C1"].append({"id": "R2", "pass": dmdd(lagS["C1"], lagS["B"]) >= 3.0 and dcagr(lagS["C1"], lagS["B"]) >= -0.5,
                    "dMdd": dmdd(lagS["C1"], lagS["B"]), "dCagr": dcagr(lagS["C1"], lagS["B"])})
gates["C2"].append({"id": "R2", "pass": dcagr(lagS["C2"], lagS["B"]) >= 1.0 and dmdd(lagS["C2"], lagS["B"]) >= -3.0,
                    "dMdd": dmdd(lagS["C2"], lagS["B"]), "dCagr": dcagr(lagS["C2"], lagS["B"])})
# R3 安慰剂
taus = list(range(12, 365))
pl1, pl2 = [], []
for tau in taus:
    bm = b_shift(tau)
    r1 = run(WIN, f_C1(bmap=bm))
    r2 = run(WIN, f_C2(bmap=bm))
    pl1.append(M.mdd([r1[t] for t in WIN]))
    pl2.append(M.cagr([r2[t] for t in WIN]))
p1 = (1 + sum(1 for v in pl1 if v >= c1["mdd"])) / (1 + len(taus))
p2 = (1 + sum(1 for v in pl2 if v >= c2["cagr"])) / (1 + len(taus))
order = sorted([("C1", p1), ("C2", p2)], key=lambda x: x[1])
q = {}
q[order[0][0]] = min(1.0, 2 * order[0][1])
q[order[1][0]] = max(q[order[0][0]], order[1][1])
gates["C1"].append({"id": "R3", "pass": q["C1"] <= 0.10, "p": p1, "q": q["C1"], "n": len(taus),
                    "medianMdd": float(np.median(pl1)), "actual": c1["mdd"]})
gates["C2"].append({"id": "R3", "pass": q["C2"] <= 0.10, "p": p2, "q": q["C2"], "n": len(taus),
                    "medianCagr": float(np.median(pl2)), "actual": c2["cagr"]})


# R4
def crisis_segments(ms):
    w, pk, pkm, segs, cur = 1.0, 1.0, None, [], None
    for m in ms:
        w *= 1 + D.MKT[m]
        if w >= pk:
            if cur and cur["dd"] <= -0.15:
                segs.append(cur)
            pk, pkm, cur = w, m, None
        else:
            dd = w / pk - 1
            if cur is None:
                cur = {"peak": pkm, "start": m, "trough": m, "dd": dd}
            if dd < cur["dd"]:
                cur["dd"], cur["trough"] = dd, m
    if cur and cur["dd"] <= -0.15:
        segs.append(cur)
    for s in segs:
        s["months"] = M.months(s["start"], s["trough"])
    return segs


SEGS = crisis_segments(WIN)


def segcum(series, months):
    return M.cum([series[t] for t in months])


seg_rows = []
for s in SEGS:
    row = {"peak": s["peak"], "start": s["start"], "trough": s["trough"], "mktDd": s["dd"]}
    for k in ("B", "C1", "C2"):
        row[k] = segcum(RES[k], s["months"])
    row["H"] = segcum(H, s["months"])
    row["contribC1"] = math.log(1 + row["C1"]) - math.log(1 + row["B"])
    seg_rows.append(row)
best_seg = max(seg_rows, key=lambda r: r["contribC1"])
drop = set(next(s for s in SEGS if s["start"] == best_seg["start"])["months"])
keep = [t for t in WIN if t not in drop]
mC1 = M.mdd([RES["C1"][t] for t in keep])
mB = M.mdd([RES["B"][t] for t in keep])
gates["C1"].append({"id": "R4", "pass": (mC1 - mB) * pp > 0, "dropped": [best_seg["start"], best_seg["trough"]],
                    "dMdd": (mC1 - mB) * pp, "mddC1": mC1, "mddB": mB})
years = sorted({t[:4] for t in WIN})
yd = {}
for y in years:
    ms = [t for t in WIN if t[:4] == y]
    yd[y] = math.log(1 + segcum(RES["C2"], ms)) - math.log(1 + segcum(RES["B"], ms))
by = max(yd, key=yd.get)
keep = [t for t in WIN if t[:4] != by]
dc = (M.cagr([RES["C2"][t] for t in keep]) - M.cagr([RES["B"][t] for t in keep])) * pp
gates["C2"].append({"id": "R4", "pass": dc > 0, "droppedYear": by, "dCagr": dc, "yearLogDiff": yd[by]})
# R5 成本翻倍
c2x = {"B": st(run(WIN, f_B(), 0.001), WIN), "C1": st(run(WIN, f_C1(), 0.001), WIN), "C2": st(run(WIN, f_C2(), 0.001), WIN)}
gates["C1"].append({"id": "R5", "pass": dmdd(c2x["C1"], c2x["B"]) >= 3.0 and dcagr(c2x["C1"], c2x["B"]) >= -0.5,
                    "dMdd": dmdd(c2x["C1"], c2x["B"]), "dCagr": dcagr(c2x["C1"], c2x["B"])})
gates["C2"].append({"id": "R5", "pass": dcagr(c2x["C2"], c2x["B"]) >= 1.0 and dmdd(c2x["C2"], c2x["B"]) >= -3.0,
                    "dMdd": dmdd(c2x["C2"], c2x["B"]), "dCagr": dcagr(c2x["C2"], c2x["B"])})
# R6
P = periods["2015"]
gates["C1"].append({"id": "R6", "pass": dmdd(P["C1"], P["B"]) > 0 and dcagr(P["C1"], P["B"]) >= -1.0,
                    "dMdd": dmdd(P["C1"], P["B"]), "dCagr": dcagr(P["C1"], P["B"]),
                    "since2020": {"dMdd": dmdd(periods["2020"]["C1"], periods["2020"]["B"]), "dCagr": dcagr(periods["2020"]["C1"], periods["2020"]["B"])},
                    "since2023": {"dMdd": dmdd(periods["2023"]["C1"], periods["2023"]["B"]), "dCagr": dcagr(periods["2023"]["C1"], periods["2023"]["B"])}})
gates["C2"].append({"id": "R6", "pass": dcagr(P["C2"], P["B"]) > 0 and dmdd(P["C2"], P["B"]) >= -6.0,
                    "dMdd": dmdd(P["C2"], P["B"]), "dCagr": dcagr(P["C2"], P["B"]),
                    "since2020": {"dMdd": dmdd(periods["2020"]["C2"], periods["2020"]["B"]), "dCagr": dcagr(periods["2020"]["C2"], periods["2020"]["B"])},
                    "since2023": {"dMdd": dmdd(periods["2023"]["C2"], periods["2023"]["B"]), "dCagr": dcagr(periods["2023"]["C2"], periods["2023"]["B"])}})


def verdict(rows):
    main_ids = [r for r in rows if r["id"][0] in "DO"]
    rob = [r for r in rows if r["id"][0] == "R"]
    failed = [r["id"] for r in rows if not r["pass"]]
    if not all(r["pass"] for r in main_ids):
        return "不通过", failed
    if not all(r["pass"] for r in rob):
        return "部分成立（历史）", failed
    return "历史未证伪", failed


verdicts = {k: dict(zip(("verdict", "failed"), verdict(v))) for k, v in gates.items()}

# ---------------------------------------------------------------- 报告项
state = {}
for bb in (0, 1, 2):
    ms = [t for t in WIN if BMAP[M.add_month(t, -1)] == bb]
    state[str(bb)] = {"months": len(ms),
                      "mkt": float(np.mean([D.MKT[t] for t in ms]) * 12),
                      "z": float(np.mean([SL[ZMAP[M.add_month(t, -1)]][t] for t in ms]) * 12),
                      "cash": float(np.mean([RF[t] for t in ms]) * 12),
                      "mktHitNeg": float(np.mean([D.MKT[t] < 0 for t in ms]))}
special = {}
for name, ms in [("2008", M.months("2008-01", "2008-12")), ("2020-02~03", M.months("2020-02", "2020-03")),
                 ("2022", M.months("2022-01", "2022-12")), ("2000-09~2002-09", M.months("2000-09", "2002-09"))]:
    special[name] = {k: segcum(RES[k], ms) for k in ("B", "C1", "C2")}
    special[name]["H"] = segcum(H, ms)
zcount = Counter(ZMAP[M.add_month(t, -1)] for t in WIN if BMAP[M.add_month(t, -1)] > 0)


# ---------------------------------------------------------------- 探索：叠加
def first_ok(assets, back=12):
    ms = [m for m in M.months("1990-01", "2026-08") if all(A.has(a, m, back) for a in assets)]
    return M.add_month(ms[0], 1)


def bad_any(assets, m, mom="w", le=False):
    f = A.m13612w if mom == "w" else A.m13612u
    return any((f(a, m) <= 0) if le else (f(a, m) < 0) for a in assets)


def f_X(kind):
    def fn(t):
        s = M.add_month(t, -1)
        w = D.w(t)
        if kind == "X3":
            if bad_any(["SPY", "VWO", "VEA", "BND"], s):
                return merge((ZMAP[s], w), ("CASH", 1 - w))
        elif kind == "X4":
            if A.m13612u("TIP", s) <= 0:
                y = argmax(["IEF", "BIL"], A.m13612u, s)
                return merge((y, w), ("CASH", 1 - w))
        elif kind == "X5":
            if bad_any(["SPY", "EFA", "EEM", "AGG"], s):
                z2 = argmax(["LQD", "IEF", "SHY"], A.m13612w, s)
                return merge((z2, w), ("CASH", 1 - w))
        elif kind == "X6":
            if BMAP[s] == 0:
                return {"MKT": 1.0}
            return f_C1()(t)
        elif kind == "X7":
            if not bad_any(["SPY", "VWO", "VEA", "BND"], s):
                return {"MKT": 1.0}
        return merge(("MKT", w), ("CASH", 1 - w))
    return fn


def f_X2(t):
    s = M.add_month(t, -1)
    b = BMAP[s]
    return merge(("MKT", 1 - b / 2), (ZMAP[s], b / 2))


XW = {"X3": first_ok(["SPY", "VWO", "VEA", "BND"]), "X4": first_ok(["TIP", "IEF"]),
      "X5": first_ok(["SPY", "EFA", "EEM", "AGG", "LQD", "IEF", "SHY"]), "X7": first_ok(["SPY", "VWO", "VEA", "BND"])}
XDEF = [
    ("X1", "C1，砍掉的部分放现金", f_C1(cut_to="CASH"), "1995-06"),
    ("X2", "只持标普 + DAA 金丝雀（对照持有标普）", f_X2, "1995-06"),
    ("X3", "BAA 四只金丝雀任一坏 → 股票部分全换债券", f_X("X3"), XW["X3"]),
    ("X4", "HAA 的 TIP 金丝雀 → 股票部分换 IEF / 现金", f_X("X4"), XW["X4"]),
    ("X5", "VAA-G4 广度 → 股票部分换债券", f_X("X5"), XW["X5"]),
    ("X6", "C1 + C2（全绿补满、报警按 b/2 砍）", f_X("X6"), "1995-06"),
    ("X7", "BAA 四只金丝雀全绿 → 补满", f_X("X7"), XW["X7"]),
    ("X8", "C1，金丝雀改 13612U", f_C1(mom="u"), "1995-06"),
]
explore = []
for xid, label, fn, start in XDEF:
    ms = M.months(start, "2026-09")
    r = run(ms, fn)
    s = st(r, ms)
    rb = st(run(ms, f_B()), ms)
    hh = st(H, ms)
    row = {"id": xid, "label": label, "start": start, "cagr": s["cagr"], "mdd": s["mdd"], "sharpe": s["sharpe"],
           "B": {"cagr": rb["cagr"], "mdd": rb["mdd"], "sharpe": rb["sharpe"]}, "H": {"cagr": hh["cagr"], "mdd": hh["mdd"]}}
    for seg, segm in [("post", POST), ("s2015", SEG["2015"])]:
        rs = st(run(segm, fn), segm)
        bs = st(run(segm, f_B()), segm)
        row[seg] = {"cagr": rs["cagr"], "mdd": rs["mdd"], "Bcagr": bs["cagr"], "Bmdd": bs["mdd"],
                    "Hcagr": st(H, segm)["cagr"], "Hmdd": st(H, segm)["mdd"]}
    explore.append(row)

# ---------------------------------------------------------------- 探索：原文策略
SW = M.months("2003-08", "2026-09")
assert len(SW) == 278


def top(names, f, m, k):
    vals = [(f(n, m), -i, n) for i, n in enumerate(names)]
    vals.sort(reverse=True)
    return [n for _, _, n in vals[:k]]


def s_VAA(t):
    m = M.add_month(t, -1)
    O = ["SPY", "EFA", "EEM", "AGG"]
    if all(A.m13612w(a, m) > 0 for a in O):
        return {top(O, A.m13612w, m, 1)[0]: 1.0}
    return {top(["LQD", "IEF", "SHY"], A.m13612w, m, 1)[0]: 1.0}


def s_DAA(t):
    m = M.add_month(t, -1)
    Rk = ["SPY", "IWM", "QQQ", "VGK", "EWJ", "VWO", "VNQ", "GSG", "GLD", "TLT", "HYG", "LQD"]
    b = C.canary_bad(A, m)
    cf = min(b / 2, 1.0)
    n = int(round((1 - cf) * 6))
    pairs = [(a, 1 / 6) for a in top(Rk, A.m13612w, m, n)]
    pairs.append((top(["SHY", "IEF", "LQD"], A.m13612w, m, 1)[0], cf))
    return merge(*pairs)


def s_BAA(off, k):
    def fn(t):
        m = M.add_month(t, -1)
        if bad_any(["SPY", "VWO", "VEA", "BND"], m):
            Dv = ["TIP", "DBC", "BIL", "IEF", "TLT", "LQD", "BND"]
            sel = top(Dv, A.sma12, m, 3)
            bil = A.sma12("BIL", m)
            return merge(*[("BIL" if A.sma12(a, m) < bil else a, 1 / 3) for a in sel])
        return merge(*[(a, 1 / k) for a in top(off, A.sma12, m, k)])
    return fn


def s_HAA(off, k):
    def fn(t):
        m = M.add_month(t, -1)
        safe = top(["IEF", "BIL"], A.m13612u, m, 1)[0]
        if A.m13612u("TIP", m) <= 0:
            return {safe: 1.0}
        return merge(*[(safe if A.m13612u(a, m) <= 0 else a, 1 / k) for a in top(off, A.m13612u, m, k)])
    return fn


def s_GEM(t):
    m = M.add_month(t, -1)
    if A.r12("SPY", m) > A.r12("BIL", m):
        return {top(["SPY", "VEU"], A.r12, m, 1)[0]: 1.0}
    return {"AGG": 1.0}


def s_GTAA(t):
    m = M.add_month(t, -1)
    return merge(*[("BIL" if A.below_sma10(a, m) else a, 0.2) for a in ["SPY", "EFA", "IEF", "GSG", "VNQ"]])


SDEF = [
    ("S1", "VAA-G4", "2017-07", s_VAA),
    ("S2", "DAA-G12", "2018-07", s_DAA),
    ("S3", "BAA-G12", "2022-07", s_BAA(["SPY", "QQQ", "IWM", "VGK", "EWJ", "VWO", "VNQ", "DBC", "GLD", "TLT", "HYG", "LQD"], 6)),
    ("S4", "BAA-G4", "2022-07", s_BAA(["QQQ", "VWO", "VEA", "BND"], 1)),
    ("S5", "HAA-Balanced", "2023-02", s_HAA(["SPY", "IWM", "VEA", "VWO", "VNQ", "DBC", "IEF", "TLT"], 4)),
    ("S6", "HAA-Simple", "2023-02", s_HAA(["SPY"], 1)),
    ("S7", "GEM 双动量", "2012-12", s_GEM),
    ("S8", "GTAA5（Faber）", "2007-03", s_GTAA),
]
HP = {t: SL["SPY"][t] for t in SW}


def f6040(t):
    return {"SPY": 0.6, "IEF": 0.4}


def sstats(series, ms):
    s = st(series, ms)
    return {"cagr": s["cagr"], "mdd": s["mdd"], "sharpe": s["sharpe"], "vol": s["vol"], "ddTrough": s["ddTrough"]}


def single_market_type(s, h):
    dtype = (s["mdd"] - h["mdd"]) * pp >= 10 and (s["cagr"] - h["cagr"]) * pp >= -1
    otype = (s["cagr"] - h["cagr"]) * pp >= 2 and (s["mdd"] - h["mdd"]) * pp >= -3 and s["sharpe"] >= h["sharpe"]
    return "攻守都够" if dtype and otype else "防守型够格" if dtype else "进攻型够格" if otype else "都不够"


standalone = []
refs = {}
for key, fn in [("SPY", None), ("6040", f6040)]:
    refs[key] = {}
    for seg, ms in [("full", SW), ("s2015", M.months("2015-01", "2026-09"))]:
        r = HP if fn is None else M.run_portfolio(ms, fn, SL, cost=0.001)
        refs[key][seg] = sstats({t: (SL["SPY"][t] if fn is None else r[t]) for t in ms}, ms)
for sid, label, pub, fn in SDEF:
    row = {"id": sid, "label": label, "published": pub}
    for seg, ms in [("full", SW), ("pre", M.months("2003-08", pub)), ("post", M.months(M.add_month(pub, 1), "2026-09")),
                    ("s2015", M.months("2015-01", "2026-09"))]:
        r = M.run_portfolio(ms, fn, SL, cost=0.001)
        s = sstats(r, ms)
        h = sstats({t: SL["SPY"][t] for t in ms}, ms)
        p64 = sstats(M.run_portfolio(ms, f6040, SL, cost=0.001), ms)
        s.update({"months": len(ms), "Hcagr": h["cagr"], "Hmdd": h["mdd"], "Hsharpe": h["sharpe"],
                  "r6040cagr": p64["cagr"], "r6040mdd": p64["mdd"], "type": single_market_type(s, h)})
        row[seg] = s
    # 防守月份占比（持有任何债券 / 现金类视为防守由各规则自己决定，这里只报 BAA / VAA / HAA 的防守模式月数）
    standalone.append(row)

out = {
    "study": "L-089", "prereg": "92a41d74", "date": "2026-11-30",
    "window": {"start": WIN[0], "end": WIN[-1], "months": len(WIN)},
    "halves": [[H1[0], H1[-1]], [H2[0], H2[-1]]],
    "prepost": {"pre": [PRE[0], PRE[-1]], "post": [POST[0], POST[-1]]},
    "data": {"yahoo": A.yf_meta, "modules_reconcile_maxDiff": D.extra["reconcile"]["maxDiff"]},
    "main": main, "periods": periods, "lag": lagS, "cost2x": c2x,
    "gates": gates, "verdicts": verdicts,
    "placebo": {"C1_mdd": pl1, "C2_cagr": pl2},
    "canary": {"badCount": {str(k): v for k, v in Counter(BMAP[M.add_month(t, -1)] for t in WIN).items()},
               "byState": state, "zWhenBad": dict(zcount)},
    "crisis": seg_rows, "special": special,
    "explore": explore, "standalone": standalone, "standaloneRefs": refs, "standaloneWindow": [SW[0], SW[-1], len(SW)],
}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")


def f(x):
    return f"{x * 100:.2f}"


for k in ("C1", "C2", "B", "H"):
    s = main[k]
    print(k, f(s["cagr"]), f(s["mdd"]), round(s["sharpe"], 3), s["ddPeak"], s["ddTrough"], "eq", round(EQ[k], 3),
          "| pre", f(periods["pre"][k]["cagr"]), f(periods["pre"][k]["mdd"]), "| post", f(periods["post"][k]["cagr"]),
          f(periods["post"][k]["mdd"]), "| 2015", f(periods["2015"][k]["cagr"]), f(periods["2015"][k]["mdd"]))
for k, v in gates.items():
    for r in v:
        print(k, r["id"], r["pass"], {a: b for a, b in r.items() if a not in ("id", "pass", "static")})
print(verdicts)
print(json.dumps(state, indent=0))
for r in seg_rows:
    print(r["peak"], r["trough"], f(r["mktDd"]), "B", f(r["B"]), "C1", f(r["C1"]), "C2", f(r["C2"]), "H", f(r["H"]))
print(special)
for r in explore:
    print(r["id"], r["start"], f(r["cagr"]), f(r["mdd"]), round(r["sharpe"], 3), "B", f(r["B"]["cagr"]), f(r["B"]["mdd"]),
          "post", f(r["post"]["cagr"]), f(r["post"]["Bcagr"]), "2015", f(r["s2015"]["cagr"]), f(r["s2015"]["mdd"]), f(r["s2015"]["Bcagr"]), f(r["s2015"]["Bmdd"]))
for r in standalone:
    print(r["id"], r["label"], *[f"{seg}: {f(r[seg]['cagr'])}/{f(r[seg]['mdd'])} H {f(r[seg]['Hcagr'])}/{f(r[seg]['Hmdd'])} {r[seg]['type']}" for seg in ("full", "pre", "post", "s2015")])
print(refs)
