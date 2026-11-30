"""L-104 第二实现：不 import run.py、不用 pandas，按 SPEC 从原始 JSON 独立重算关键数字并与 results.json 对比。

用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/sell-in-may-intl-2026-11-30/replicate.py
"""
import hashlib
import itertools
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE.parents[2] / ".local" / "sell-in-may-intl"
man = json.loads((HERE / "inputs-manifest.json").read_text())
fred = json.loads((HERE / "inputs-fred.json").read_text())["TB3MS"]


def ym_list(a, b):
    y, m = a
    out = []
    while (y, m) <= b:
        out.append((y, m))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


MONTHS = ym_list((2001, 1), (2026, 10))
T = len(MONTHS)


def prev(ym):
    y, m = ym
    return (y - 1, 12) if m == 1 else (y, m - 1)


def series(market, key):
    meta = [x for x in man["markets"] if x["market"] == market][0]["variants"][key]
    raw = (CACHE / meta["file"]).read_bytes()
    if hashlib.sha256(raw).hexdigest() != meta["sha256"]:
        raise SystemExit("sha256 不符：" + meta["file"])
    lv = {}
    for row in json.loads(raw)["indexes"]["INDEX_LEVELS"]:
        d = row["calc_date"]
        lv[(d // 10000, (d // 100) % 100)] = row["level_eod"]
    return np.array([lv[ym] / lv[prev(ym)] - 1.0 for ym in MONTHS])


names = [x["market"] for x in man["markets"]]
RET = np.array([series(n, "GRTR_USD") for n in names])
CASH = np.array([fred["%04d-%02d" % prev(ym)] / 1200.0 for ym in MONTHS])
EW = RET.mean(axis=0)
MON = np.array([m for _, m in MONTHS])


def pos(half, sw=0.5):
    return np.array([sw if mo in half else 1.0 for mo in MON])


def run_strategy(r, w, c, k):
    out = np.empty(T)
    last = 1.0
    for t in range(T):
        out[t] = w[t] * r[t] + (1 - w[t]) * c[t] - k * abs(w[t] - last)
        last = w[t]
    return out


def metrics(r, c):
    v = 1.0
    peak = 1.0
    dd = 0.0
    for x in r:
        v *= 1 + x
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    a = v ** (12.0 / len(r)) - 1
    e = r - c
    sh = e.mean() / math.sqrt(((e - e.mean()) ** 2).sum() / (len(e) - 1)) * math.sqrt(12)
    return a, dd, sh


def sel(a, b=(2026, 10)):
    return np.array([a <= ym <= b for ym in MONTHS])


def cmp(r, half=frozenset(range(5, 11)), k=0.001, mask=None, sw=0.5):
    w = pos(half, sw)
    s = run_strategy(r, w, CASH, k)
    mask = np.ones(T, bool) if mask is None else mask
    wb = w[mask].mean()
    b = wb * r + (1 - wb) * CASH
    C = metrics(s[mask], CASH[mask])
    H = metrics(r[mask], CASH[mask])
    B = metrics(b[mask], CASH[mask])
    return {"C": C, "H": H, "B": B, "dm": (C[1] - H[1]) * 100, "da": (C[0] - H[0]) * 100, "db": (C[0] - B[0]) * 100}


def passP(x):
    return x["dm"] >= 10 and x["da"] >= -1 and x["db"] > 0


def loose(x):
    return x["dm"] > 0 and x["da"] >= -2


def remove_best(s, h):
    v = np.concatenate([[1.0], np.cumprod(1 + h)])
    segs = []
    pk = 0
    t = 1
    while t < len(v):
        if v[t] >= v[pk]:
            pk = t
            t += 1
            continue
        lo = t
        u = t
        while u < len(v) and v[u] < v[pk]:
            if v[u] < v[lo]:
                lo = u
            u += 1
        if v[lo] / v[pk] - 1 <= -0.2:
            segs.append((pk, lo))
        if u >= len(v):
            break
        pk = u
        t = u + 1
    if not segs:
        return s, h
    best = max(segs, key=lambda q: np.log1p(s[q[0]:q[1]]).sum() - np.log1p(h[q[0]:q[1]]).sum())
    keep = np.ones(len(s), bool)
    keep[best[0]:best[1]] = False
    return s[keep], h[keep]


SUM = frozenset(range(5, 11))
LAG = frozenset(range(6, 12))
rep = {}
m0 = cmp(EW)
rep["C1.C.ann"], rep["C1.C.mdd"], rep["C1.C.sharpe"] = m0["C"]
rep["C1.H.ann"], rep["C1.H.mdd"], rep["C1.H.sharpe"] = m0["H"]
rep["C1.B.ann"], rep["C1.B.mdd"], _ = m0["B"]
for nm, a, b in (("h1", (2001, 1), (2013, 11)), ("h2", (2013, 12), (2026, 10)), ("from2015", (2015, 1), (2026, 10)),
                 ("from2012_05", (2012, 5), (2026, 10)), ("from2020", (2020, 1), (2026, 10)), ("from2023", (2023, 1), (2026, 10))):
    x = cmp(EW, mask=sel(a, b))
    rep[f"C1.{nm}.dm"], rep[f"C1.{nm}.da"] = x["dm"], x["da"]
    rep[f"C2.{nm}.n"] = sum(loose(cmp(RET[i], mask=sel(a, b))) for i in range(20))
x = cmp(EW, half=LAG)
rep["C1.lag.dm"], rep["C1.lag.da"] = x["dm"], x["da"]
x = cmp(EW, k=0.002)
rep["C1.cost2.dm"], rep["C1.cost2.da"] = x["dm"], x["da"]
s_full = run_strategy(EW, pos(SUM), CASH, 0.001)
a_, b_ = remove_best(s_full, EW)
rep["C1.r4.dm"] = (metrics(a_, CASH[: len(a_)])[1] - metrics(b_, CASH[: len(b_)])[1]) * 100

per = [cmp(RET[i]) for i in range(20)]
rep["C2.K"] = sum(passP(p) for p in per)
rep["C2.R2"] = sum((lambda z: z["dm"] >= 10 and z["da"] >= -1)(cmp(RET[i], half=LAG)) for i in range(20))
rep["C2.R5"] = sum((lambda z: z["dm"] >= 10 and z["da"] >= -1)(cmp(RET[i], k=0.002)) for i in range(20))
r4n = 0
for i in range(20):
    a_, b_ = remove_best(run_strategy(RET[i], pos(SUM), CASH, 0.001), RET[i])
    r4n += (metrics(a_, CASH[: len(a_)])[1] - metrics(b_, CASH[: len(b_)])[1]) > 0
rep["C2.R4"] = r4n
for i, n in enumerate(names):
    rep[f"mk.{n}.dm"], rep[f"mk.{n}.da"], rep[f"mk.{n}.db"] = per[i]["dm"], per[i]["da"], per[i]["db"]

mdds, ks = [], []
for S in itertools.combinations(range(1, 13), 6):
    S = frozenset(S)
    mdds.append(metrics(run_strategy(EW, pos(S), CASH, 0.001), CASH)[1])
    ks.append(sum(passP(cmp(RET[i], half=S)) for i in range(20)))
mdds, ks = np.array(mdds), np.array(ks)
rep["R3.p1"] = float((mdds >= m0["C"][1] - 1e-15).sum() / 924)
rep["R3.p2"] = float((ks >= rep["C2.K"]).sum() / 924)

# ---- 与主实现对比 ----
R = json.loads((HERE / "results.json").read_text())
c1, c2 = R["C1"], R["C2"]
mainv = {
    "C1.C.ann": c1["main"]["C"]["ann"], "C1.C.mdd": c1["main"]["C"]["mdd"], "C1.C.sharpe": c1["main"]["C"]["sharpe"],
    "C1.H.ann": c1["main"]["H"]["ann"], "C1.H.mdd": c1["main"]["H"]["mdd"], "C1.H.sharpe": c1["main"]["H"]["sharpe"],
    "C1.B.ann": c1["main"]["Bavg"]["ann"], "C1.B.mdd": c1["main"]["Bavg"]["mdd"],
    "C1.lag.dm": c1["lag"]["mdd_diff"], "C1.lag.da": c1["lag"]["ann_diff"],
    "C1.cost2.dm": c1["cost2"]["mdd_diff"], "C1.cost2.da": c1["cost2"]["ann_diff"], "C1.r4.dm": c1["r4"]["mdd_diff"],
    "C2.K": c2["K"], "C2.R2": c2["R2_count"], "C2.R5": c2["R5_count"], "C2.R4": c2["R4_count"],
    "R3.p1": c1["R3"]["p"], "R3.p2": c2["R3"]["p"],
}
for nm in ("h1", "h2"):
    mainv[f"C1.{nm}.dm"] = c1["halves"][nm]["mdd_diff"]
    mainv[f"C1.{nm}.da"] = c1["halves"][nm]["ann_diff"]
    mainv[f"C2.{nm}.n"] = c2["R1_counts"][nm]
for nm in ("from2015", "from2012_05", "from2020", "from2023"):
    mainv[f"C1.{nm}.dm"] = c1["segments"][nm]["mdd_diff"]
    mainv[f"C1.{nm}.da"] = c1["segments"][nm]["ann_diff"]
    mainv[f"C2.{nm}.n"] = c2["segment_counts"][nm]
for m in c2["markets"]:
    mainv[f"mk.{m['market']}.dm"], mainv[f"mk.{m['market']}.da"], mainv[f"mk.{m['market']}.db"] = m["mdd_diff"], m["ann_diff"], m["ann_vs_bavg"]

worst, bad = 0.0, []
for k, v in rep.items():
    mv = mainv[k]
    if isinstance(mv, (int,)) and not isinstance(mv, bool) and float(mv).is_integer() and k.startswith(("C2.K", "C2.R", "C2.h", "C2.f")):
        ok = int(v) == int(mv)
        d = 0.0 if ok else 1.0
    elif k.startswith("R3"):
        ok = v == mv
        d = 0.0 if ok else abs(v - mv)
    else:
        d = abs(v - mv) / max(1.0, abs(mv))
        ok = d <= 1e-9
    worst = max(worst, d)
    if not ok:
        bad.append((k, v, mv))
print({k: (rep[k], mainv[k]) for k in ("C1.C.sharpe", "C1.r4.dm", "R3.p1", "C2.K", "mk.Taiwan.da")})
out = {"n_compared": len(rep), "max_rel_diff": worst, "mismatches": bad, "all_match": not bad}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps(out, ensure_ascii=False))
