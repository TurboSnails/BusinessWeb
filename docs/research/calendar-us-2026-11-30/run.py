#!/usr/bin/env python3
"""L-079 主实现：按 SPEC.md 计算确认候选 C1 / C2（主窗口与独立段）、门槛、报告项与探索网格 → results.json。

用法：research-py/.venv/bin/python -I docs/research/calendar-us-2026-11-30/run.py
"""
from __future__ import annotations

import itertools
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[0] / "strategy-optimize-2026-11-30"))
import common as C  # noqa: E402
from modules import run_portfolio, cagr, mdd, stats  # noqa: E402

C.check_sha()
MKT, RF, TIER = C.load_main()
MI, CI = C.load_indep()
COST = 0.0005
COMBOS = [frozenset(c) for c in itertools.combinations(range(1, 13), 6)]
assert len(COMBOS) == 924


def shift(S, k):
    return frozenset(((m - 1 + k) % 12) + 1 for m in S)


# ---------------------------------------------------------------- 权重函数
def w_main(t, lag=1):
    # CLARIFY-1：晚一期（lag=2）时 1973-02 没有 1972-12 档位，B 与候选同样改用 1973-01 档位
    s = C.add_month(t, -lag)
    if s not in TIER and lag == 2 and t == C.MAIN[0]:
        s = C.add_month(t, -1)
    return C.SHARE[TIER[s]]


def rule_main(kind, S, lag=1, floor15=False):
    def f(t):
        w = w_main(t, lag)
        if C.mon(t) not in S:
            return w
        if kind == "down":
            if floor15 and w == 0.30:
                return 0.15
            return C.down1(w)
        if kind == "up":
            return C.up1(w)
        raise ValueError(kind)
    return f


def rule_indep(kind, S):
    def raw(t):
        if C.mon(t) not in S:
            return 0.85
        return 0.70 if kind == "down" else 1.00

    def f(t):
        return raw("1914-08") if t in C.CLOSURE_1914 else raw(t)
    return f


def const(x):
    return lambda t: x


def freeze1914(fn):
    return lambda t: fn("1914-08") if t in C.CLOSURE_1914 else fn(t)


def sim(ms, efn, mkt, cash, cost=COST):
    sl = {"MKT": mkt, "CASH": cash}
    return run_portfolio(ms, lambda t: {"MKT": efn(t), "CASH": 1 - efn(t)}, sl, cost)


def st(series, ms, cash):
    s = stats(series, ms, cash)
    return {k: float(v) for k, v in s.items()}


def dd_info(series, ms):
    w, pk, pkm, dd, out = 1.0, 1.0, None, 0.0, (None, None)
    for t in ms:
        w *= 1 + series[t]
        if w > pk:
            pk, pkm = w, t
        if w / pk - 1 < dd:
            dd, out = w / pk - 1, (pkm, t)
    return {"mdd": dd, "peak": out[0], "trough": out[1]}


def seg_losses(series, ms, segs):
    V, idx = {None: 1.0}, {}
    w = 1.0
    for t in ms:
        w *= 1 + series[t]
        idx[t] = w
    V.update(idx)
    return [V[q] / V[p] - 1 for p, q in segs]


def seg_months(ms, p, q):
    i0 = 0 if p is None else ms.index(p) + 1
    return ms[i0:ms.index(q) + 1]


def avg_e(efn, ms):
    return sum(efn(t) for t in ms) / len(ms)


# ---------------------------------------------------------------- 一个窗口的全部门槛
def evaluate(window, mkt, cash, mk_rule, base_fn, k1_fn, halves, late_fns, holm_with=None):
    """window: (起, 止)；mk_rule(kind, S) → 权重函数；base_fn：B 的权重函数；late_fns(kind) → (候选晚一期, B 晚一期)。"""
    ms = C.months(*window)
    H = {t: mkt[t] for t in ms}
    B = sim(ms, base_fn, mkt, cash)
    out = {"window": [window[0], window[1], len(ms)]}
    segs = C.crisis_segments(mkt, ms)
    out["segments"] = [[p, q] for p, q in segs]
    sB, sH = st(B, ms, cash), st(H, ms, cash)
    out["B"], out["H"] = sB, sH
    out["B_dd"], out["H_dd"] = dd_info(B, ms), dd_info(H, ms)
    out["avgEquityB"] = avg_e(base_fn, ms)
    res = {}
    for name, kind, S in [("C1", "down", C.SUMMER), ("C2", "up", C.WINTER)]:
        fn = mk_rule(kind, S)
        Cs = sim(ms, fn, mkt, cash)
        sC = st(Cs, ms, cash)
        r = {"stats": sC, "dd": dd_info(Cs, ms), "avgEquity": avg_e(fn, ms)}
        # 两半
        hv = {}
        for hn, (a, b) in halves.items():
            hm = C.months(a, b)
            hC, hB = sim(hm, fn, mkt, cash), sim(hm, base_fn, mkt, cash)
            hv[hn] = {"C": st(hC, hm, cash), "B": st(hB, hm, cash)}
        r["halves"] = hv
        # 晚一期
        lf, lb = late_fns(kind, S)
        LC, LB = sim(ms, lf, mkt, cash), sim(ms, lb, mkt, cash)
        r["late"] = {"C": st(LC, ms, cash), "B": st(LB, ms, cash)}
        # 季节前移（报告）
        ef, eb = late_fns(kind, S, early=True)
        EC, EB = sim(ms, ef, mkt, cash), sim(ms, eb, mkt, cash)
        r["early"] = {"C": st(EC, ms, cash), "B": st(EB, ms, cash)}
        # 成本翻倍
        C2c, B2c = sim(ms, fn, mkt, cash, 2 * COST), sim(ms, base_fn, mkt, cash, 2 * COST)
        r["cost2"] = {"C": st(C2c, ms, cash), "B": st(B2c, ms, cash)}
        # 危机段
        lC, lB, lH = seg_losses(Cs, ms, segs), seg_losses(B, ms, segs), seg_losses(H, ms, segs)
        r["segLoss"] = [{"peak": p, "trough": q, "C": a, "B": b, "H": h} for (p, q), a, b, h in zip(segs, lC, lB, lH)]
        r["CL"] = sum(lC)
        # 安慰剂：924 种月份组合
        vals = []
        for Sx in COMBOS:
            fx = mk_rule(kind, Sx)
            sx = sim(ms, fx, mkt, cash)
            vals.append(sum(seg_losses(sx, ms, segs)) if kind == "down" else cagr([sx[t] for t in ms]))
        actual = r["CL"] if kind == "down" else sC["cagr"]
        ge = sum(1 for v in vals if v >= actual - 1e-15)
        srt = sorted(vals, reverse=True)
        r["placebo"] = {"stat": "CL" if kind == "down" else "cagr", "actual": actual, "p": ge / 924, "rank": ge,
                        "median": float(sorted(vals)[462 - 1] * 0.5 + sorted(vals)[462] * 0.5), "best": srt[0],
                        "bestSet": sorted(COMBOS[vals.index(srt[0])])}
        # 去掉最好一段 / 一年
        if kind == "down":
            diffs = [a - b for a, b in zip(lC, lB)]
            k = max(range(len(diffs)), key=lambda i: diffs[i])
            p, q = segs[k]
            drop = set(seg_months(ms, p, q))
            rest = [t for t in ms if t not in drop]
            r["drop"] = {"segment": [p, q], "contrib": diffs[k], "mddC": mdd([Cs[t] for t in rest]),
                         "mddB": mdd([B[t] for t in rest]), "cagrC": cagr([Cs[t] for t in rest]), "cagrB": cagr([B[t] for t in rest])}
        else:
            yrs = defaultdict(list)
            for t in ms:
                yrs[t[:4]].append(t)
            d = {y: math.log(math.prod(1 + Cs[t] for t in v)) - math.log(math.prod(1 + B[t] for t in v)) for y, v in yrs.items()}
            yb = max(d, key=lambda y: d[y])
            rest = [t for t in ms if t[:4] != yb]
            r["drop"] = {"year": yb, "logDiff": d[yb], "cagrC": cagr([Cs[t] for t in rest]), "cagrB": cagr([B[t] for t in rest]),
                         "mddC": mdd([Cs[t] for t in rest]), "mddB": mdd([B[t] for t in rest])}
        # K1
        if kind == "down":
            k = avg_e(fn, ms) / avg_e(base_fn, ms)
            kf = k1_fn(k)
            K1 = sim(ms, kf, mkt, cash)
            r["K1"] = {"k": k, "stats": st(K1, ms, cash)}
            Kc = sim(ms, const(avg_e(fn, ms)), mkt, cash)
            r["Kc"] = {"level": avg_e(fn, ms), "stats": st(Kc, ms, cash)}
        r["series"] = Cs  # 只在内存
        res[name] = r
    # Holm
    p1, p2 = res["C1"]["placebo"]["p"], res["C2"]["placebo"]["p"]
    lo, hi = sorted([("C1", p1), ("C2", p2)], key=lambda x: x[1])
    adj = {lo[0]: min(1.0, 2 * lo[1])}
    adj[hi[0]] = min(1.0, max(adj[lo[0]], hi[1]))
    for n in ("C1", "C2"):
        res[n]["placebo"]["holm"] = adj[n]
    # 判定
    for n in ("C1", "C2"):
        r = res[n]
        s = r["stats"]
        g = {}
        if n == "C1":
            g["D1"] = s["mdd"] - sB["mdd"] >= 0.03
            g["D2"] = s["cagr"] >= sB["cagr"] - 0.005
            g["D3"] = s["cagr"] > r["K1"]["stats"]["cagr"]
            g["R1"] = all(h["C"]["mdd"] - h["B"]["mdd"] > 0 and h["C"]["cagr"] >= h["B"]["cagr"] - 0.010 for h in r["halves"].values())
            L = r["late"]
            g["R2"] = (L["C"]["mdd"] - L["B"]["mdd"] >= 0.03) and (L["C"]["cagr"] >= L["B"]["cagr"] - 0.005)
            g["R3"] = r["placebo"]["holm"] <= 0.10
            g["R4"] = r["drop"]["mddC"] - r["drop"]["mddB"] > 0
            c2 = r["cost2"]
            g["R5"] = (c2["C"]["mdd"] - c2["B"]["mdd"] >= 0.03) and (c2["C"]["cagr"] >= c2["B"]["cagr"] - 0.005)
            prim = ["D1", "D2", "D3"]
        else:
            g["O1"] = s["cagr"] >= sB["cagr"] + 0.010
            g["O2"] = s["mdd"] >= sB["mdd"] - 0.03
            g["O3"] = s["sharpe"] >= sB["sharpe"]
            g["R1"] = all(h["C"]["cagr"] - h["B"]["cagr"] > 0 and h["C"]["mdd"] >= h["B"]["mdd"] - 0.06 for h in r["halves"].values())
            L = r["late"]
            g["R2"] = (L["C"]["cagr"] >= L["B"]["cagr"] + 0.010) and (L["C"]["mdd"] >= L["B"]["mdd"] - 0.03)
            g["R3"] = r["placebo"]["holm"] <= 0.10
            g["R4"] = r["drop"]["cagrC"] - r["drop"]["cagrB"] > 0
            c2 = r["cost2"]
            g["R5"] = (c2["C"]["cagr"] >= c2["B"]["cagr"] + 0.010) and (c2["C"]["mdd"] >= c2["B"]["mdd"] - 0.03)
            prim = ["O1", "O2", "O3"]
        r["gates"] = g
        r["primaryPass"] = all(g[k] for k in prim)
        r["allPass"] = all(g.values())
        r["failed"] = [k for k, v in g.items() if not v]
    out.update(res)
    out["_B"], out["_H"] = B, H
    return out


# ---------------------------------------------------------------- 主窗口
def late_main(kind, S, early=False):
    if early:
        return rule_main(kind, shift(S, -1)), (lambda t: w_main(t))
    return rule_main(kind, shift(S, 1), lag=2), (lambda t: w_main(t, 2))


def late_indep(kind, S, early=False):
    return rule_indep(kind, shift(S, -1 if early else 1)), const(0.85)


main = evaluate(C.MAIN, MKT, RF, rule_main, lambda t: w_main(t), lambda k: (lambda t: k * w_main(t)),
                {"h1": C.HALF1, "h2": C.HALF2}, late_main)
indep = evaluate(C.INDEP, MI, CI, rule_indep, const(0.85), lambda k: const(0.775),
                 {"ia": C.IA, "ib": C.IB}, late_indep)

# B 复现核对（L-078 长窗口）
ref = json.loads((HERE.parents[0] / "strategy-optimize-r2-2026-11-30/results.json").read_text())["gates"]["R1"]["long"]
bdiff = max(abs(main["B"][k] - ref["B"][k]) for k in ("cagr", "mdd", "vol", "sharpe"))
hdiff = max(abs(main["H"][k] - ref["H"][k]) for k in ("cagr", "mdd", "vol", "sharpe"))
if bdiff > 1e-12 or hdiff > 1e-12:
    C.stop(f"B / H 与 L-078 长窗口不一致：{bdiff} / {hdiff}")


# ---------------------------------------------------------------- 结论
def verdict(n):
    m, i = main[n], indep[n]
    if not m["primaryPass"]:
        return "不通过"
    if not m["allPass"]:
        return "部分成立（历史）"
    if i["allPass"]:
        return "历史通过"
    if i["primaryPass"]:
        return "历史未证伪"
    return "部分成立（历史）——独立段否决"


# ---------------------------------------------------------------- 报告：冬夏差描述
def welch(a, b):
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    va = sum((x - ma) ** 2 for x in a) / (len(a) - 1)
    vb = sum((x - mb) ** 2 for x in b) / (len(b) - 1)
    return ma, mb, (ma - mb) / math.sqrt(va / len(a) + vb / len(b))


def season_desc(ms, mkt, cash, exclude=()):
    x = {t: mkt[t] - cash[t] for t in ms if t not in exclude}
    w = [v for t, v in x.items() if C.mon(t) in C.WINTER]
    s = [v for t, v in x.items() if C.mon(t) in C.SUMMER]
    mw, msu, t = welch(w, s)
    wj = [v for t2, v in x.items() if C.mon(t2) in C.WINTER and C.mon(t2) != 1]
    mwj, _, tj = welch(wj, s)
    return {"n": len(x), "winter": mw, "summer": msu, "diff": mw - msu, "t": t, "winterExJan": mwj, "diffExJan": mwj - msu, "tExJan": tj,
            "winterHalfYear": math.prod(1 + v for v in w) ** (6 / len(w)) - 1 if w else None}


def month_table(ms, mkt, cash):
    b = defaultdict(list)
    for t in ms:
        b[C.mon(t)].append(mkt[t] - cash[t])
    return {m: sum(v) / len(v) for m, v in sorted(b.items())}


seasons = {
    "ia": season_desc(C.months(*C.IA), MI, CI), "ib": season_desc(C.months(*C.IB), MI, CI),
    "indep": season_desc(C.months(*C.INDEP), MI, CI), "main": season_desc(C.months(*C.MAIN), MKT, RF),
    "postpub": season_desc(C.months(*C.POSTPUB), MKT, RF), "post2010": season_desc(C.months(*C.POST2010), MKT, RF),
    "main_exMP": season_desc(C.months(*C.MAIN), MKT, RF, exclude=("1987-10", "1998-08")),
}
months12 = {"indep": month_table(C.months(*C.INDEP), MI, CI), "main": month_table(C.months(*C.MAIN), MKT, RF)}


def sub_stats(series, a, b, cash):
    ms = C.months(a, b)
    return {"cagr": cagr([series[t] for t in ms]), "mdd": mdd([series[t] for t in ms])}


subs = {}
for key, (a, b) in {"postpub": C.POSTPUB, "post2010": C.POST2010}.items():
    subs[key] = {n: sub_stats(s, a, b, RF) for n, s in
                 [("C1", main["C1"]["series"]), ("C2", main["C2"]["series"]), ("B", main["_B"]), ("H", main["_H"])]}

# ---------------------------------------------------------------- 探索（月度）
msM = C.months(*C.MAIN)
sB = main["B"]


def explore_row(label, efn, ms=msM, mkt=MKT, cash=RF, base=None, vsH=False):
    s = sim(ms, efn, mkt, cash)
    o = st(s, ms, cash)
    bB = main["_B"] if base is None else base
    Hs = {t: mkt[t] for t in ms}
    ref_series = Hs if vsH else bB
    row = {"label": label, "cagr": o["cagr"], "mdd": o["mdd"], "sharpe": o["sharpe"], "vol": o["vol"], "avgEquity": avg_e(efn, ms)}
    row["dB"] = o["cagr"] - cagr([bB[t] for t in ms]) if not vsH else None
    row["dH"] = o["cagr"] - cagr([Hs[t] for t in ms])
    row["ddDiff"] = o["mdd"] - mdd([ref_series[t] for t in ms])
    halves = []
    for a, b in ([C.HALF1, C.HALF2] if ms == msM else [C.IA, C.IB]):
        hm = C.months(a, b)
        hs = sim(hm, efn, mkt, cash)
        if vsH:
            halves.append(cagr([hs[t] for t in hm]) - cagr([mkt[t] for t in hm]))
        else:
            hb = sim(hm, lambda t: w_main(t), mkt, cash)
            halves.append(cagr([hs[t] for t in hm]) - cagr([hb[t] for t in hm]))
    row["halvesD"] = halves
    if ms == msM:
        pm = C.months(*C.POSTPUB)
        ref_pp = Hs if vsH else bB
        row["postpubD"] = cagr([s[t] for t in pm]) - cagr([ref_pp[t] for t in pm])
    return row


def summer_cap(x):
    return lambda t: min(w_main(t), x) if C.mon(t) in C.SUMMER else w_main(t)


explore = {
    "X1a": explore_row("夏半年封顶 70%", summer_cap(0.70)),
    "X1b": explore_row("夏半年封顶 50%", summer_cap(0.50)),
    "X1c": explore_row("夏半年封顶 30%", summer_cap(0.30)),
    "X2": explore_row("冬半年补满 100%", lambda t: 1.0 if C.mon(t) in C.WINTER else w_main(t)),
    "X3": explore_row("夏降一档 + 冬升一档", lambda t: C.down1(w_main(t)) if C.mon(t) in C.SUMMER else C.up1(w_main(t))),
    "X4a": explore_row("持有标普：冬满仓、夏全现金（原始万圣节）", lambda t: 1.0 if C.mon(t) in C.WINTER else 0.0, vsH=True),
    "X4b": explore_row("持有标普：冬满仓、夏半仓", lambda t: 1.0 if C.mon(t) in C.WINTER else 0.5, vsH=True),
    "X5": explore_row("夏季降一档，最低档也降到 15%", rule_main("down", C.SUMMER, floor15=True)),
}
msI = C.months(*C.INDEP)
explore_indep = {
    "X4a": explore_row("独立段：冬满仓、夏全现金", freeze1914(lambda t: 1.0 if C.mon(t) in C.WINTER else 0.0), ms=msI, mkt=MI, cash=CI, vsH=True),
    "X4b": explore_row("独立段：冬满仓、夏半仓", freeze1914(lambda t: 1.0 if C.mon(t) in C.WINTER else 0.5), ms=msI, mkt=MI, cash=CI, vsH=True),
}
x4pp = {}
for k, fn in [("X4a", lambda t: 1.0 if C.mon(t) in C.WINTER else 0.0), ("X4b", lambda t: 1.0 if C.mon(t) in C.WINTER else 0.5)]:
    pm = C.months(*C.POSTPUB)
    s = sim(pm, fn, MKT, RF)
    x4pp[k] = {"cagr": cagr([s[t] for t in pm]), "mdd": mdd([s[t] for t in pm]), "H": cagr([MKT[t] for t in pm]), "Hmdd": mdd([MKT[t] for t in pm])}

# ---------------------------------------------------------------- 探索（日度 X6）
daily = C.load_daily()


def tom_flags(rows):
    by_m = defaultdict(list)
    for i, (d, _, _) in enumerate(rows):
        by_m[d[:6]].append(i)
    flag = [False] * len(rows)
    for idx in by_m.values():
        for i in idx[:3]:
            flag[i] = True
        flag[idx[-1]] = True
    return flag


TOM = tom_flags(daily)


def daily_run(a, b, wfn, cost=COST):
    """wfn(i, d) → 当日股票比例；按日调回，权重变化时扣 cost × |Δw|。返回统计。"""
    rets, ex, prev = [], [], None
    for i, (d, m, rf) in enumerate(daily):
        if not (a <= d <= b):
            continue
        w = wfn(i, d)
        r = w * m + (1 - w) * rf
        if prev is not None:
            r -= cost * abs(w - prev)
        prev = w
        rets.append(r)
        ex.append(r - rf)
    n = len(rets)
    V = math.prod(1 + r for r in rets)
    mu = sum(ex) / n
    sd = math.sqrt(sum((x - mu) ** 2 for x in ex) / (n - 1))
    return {"n": n, "cagr": V ** (252 / n) - 1, "mdd": mdd(rets), "sharpe": mu / sd * math.sqrt(252),
            "tomShare": None}


def w_day(d, lag=1):
    t = f"{d[:4]}-{d[4:6]}"
    return w_main(t, lag)


x6 = {}
for key, (a, b) in {"pre": ("19260701", "19721231"), "main": ("19730201", "20260930")}.items():
    x6[key] = {"H": daily_run(a, b, lambda i, d: 1.0, cost=0.0),
               "X6a": daily_run(a, b, lambda i, d: 1.0 if TOM[i] else 0.0)}
x6["main"]["B"] = daily_run("19730201", "20260930", lambda i, d: w_day(d))
x6["main"]["X6b"] = daily_run("19730201", "20260930", lambda i, d: w_day(d) if TOM[i] else C.down1(w_day(d)))
x6["tomDayShare"] = sum(TOM) / len(TOM)


# ---------------------------------------------------------------- 输出
def strip(o):
    return {k: v for k, v in o.items() if k not in ("series", "_B", "_H")}


out = {
    "study": "L-079", "spec": "SPEC.md v1（预注册 07ac62a5）",
    "inputsSha": C.SHA,
    "reconcile": {"B_vs_L078_long": bdiff, "H_vs_L078_long": hdiff},
    "main": {k: (strip(v) if isinstance(v, dict) else v) for k, v in main.items() if k not in ("_B", "_H")},
    "indep": {k: (strip(v) if isinstance(v, dict) else v) for k, v in indep.items() if k not in ("_B", "_H")},
    "verdict": {"C1": verdict("C1"), "C2": verdict("C2")},
    "seasons": seasons, "months12": months12, "subperiods": subs,
    "explore": explore, "exploreIndep": explore_indep, "x4postpub": x4pp, "x6": x6,
}
for w in ("main", "indep"):
    for n in ("C1", "C2"):
        out[w][n] = strip(out[w][n])
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=lambda o: sorted(o) if isinstance(o, (set, frozenset)) else str(o)) + "\n")
print(json.dumps({"verdict": out["verdict"],
                  "main": {n: {"cagr": main[n]["stats"]["cagr"], "mdd": main[n]["stats"]["mdd"], "sharpe": main[n]["stats"]["sharpe"], "failed": main[n]["failed"]} for n in ("C1", "C2")},
                  "B": {k: main["B"][k] for k in ("cagr", "mdd", "sharpe")},
                  "indep": {n: {"cagr": indep[n]["stats"]["cagr"], "mdd": indep[n]["stats"]["mdd"], "sharpe": indep[n]["stats"]["sharpe"], "failed": indep[n]["failed"]} for n in ("C1", "C2")},
                  "B0": {k: indep["B"][k] for k in ("cagr", "mdd", "sharpe")}}, ensure_ascii=False, indent=1))
