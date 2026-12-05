"""L-133 第二实现：不 import run.py / modules.py，只用 numpy / 标准库独立重算关键数字，与 results.json 对比。

输出 replication.json（逐项差值）。用法同 run.py。
"""
import csv
import itertools
import json
import math
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
MAIN = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
MSCI = ROOT / ".local/l133/msci"
if not MSCI.exists():
    MSCI = MAIN / ".local/l133/msci"

mk = json.loads((HERE / "spec-markets.json").read_text())["markets"]
codes = [m["code"] for m in mk]


def ym_list(a, b):
    y, m = int(a[:4]), int(a[5:])
    out = []
    while f"{y}-{m:02d}" <= b:
        out.append(f"{y}-{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def prev_ym(t):
    y, m = int(t[:4]), int(t[5:])
    return f"{y - 1}-12" if m == 1 else f"{y}-{m - 1:02d}"


T = ym_list("2001-01", "2026-10")
mon = np.array([int(t[5:]) for t in T])
RET = []
for c in codes:
    j = json.loads((MSCI / f"{c}_GRTR_USD.json").read_text())["indexes"]["INDEX_LEVELS"]
    lv = {f"{str(x['calc_date'])[:4]}-{str(x['calc_date'])[4:6]}": x["level_eod"] for x in j}
    RET.append([lv[t] / lv[prev_ym(t)] - 1 for t in T])
RET = np.array(RET)  # N × 310
tb = json.loads((HERE / "inputs-fred.json").read_text())["TB3MS"]
CASH = np.array([tb[prev_ym(t)] / 1200 for t in T])


def cg(r):
    return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def dd(r):
    v = np.concatenate([[1.0], np.cumprod(1 + r)])
    return float(np.min(v / np.maximum.accumulate(v) - 1))


def sh(r, c):
    e = r - c
    return float(e.mean() / e.std(ddof=1) * math.sqrt(12))


def wvec(idx, half):
    return np.where(np.isin(mon[idx], list(half)), 0.5, 1.0)


def strat(r, c, idx, half, k=0.001):
    w = wvec(idx, half)
    wp = np.concatenate([[1.0], w[:-1]])
    return w * r + (1 - w) * c - k * np.abs(w - wp)


def bav(r, c, idx, half):
    wb = wvec(idx, half).mean()
    return wb * r + (1 - wb) * c


def P(r, c, idx, half, k=0.001):
    s = strat(r, c, idx, half, k)
    dm = (dd(s) - dd(r)) * 100
    dc = (cg(s) - cg(r)) * 100
    return dm, dc, cg(s) > cg(bav(r, c, idx, half))


ALL = np.arange(len(T))
HALF = {5, 6, 7, 8, 9, 10}
LATE = {6, 7, 8, 9, 10, 11}
N = len(codes)
X = math.ceil(0.6 * N)


def cnt(idx, half, rule, k=0.001):
    n = 0
    for i in range(N):
        dm, dc, d3 = P(RET[i, idx], CASH[idx], idx, half, k)
        n += rule(dm, dc, d3)
    return n


full = lambda dm, dc, d3: dm >= 10 and dc >= -1 and d3  # noqa: E731
loose = lambda dm, dc, d3: dm > 0 and dc >= -2  # noqa: E731
d12 = lambda dm, dc, d3: dm >= 10 and dc >= -1  # noqa: E731
H1 = np.array([i for i, t in enumerate(T) if t <= "2013-11"])
H2 = np.array([i for i, t in enumerate(T) if t >= "2013-12"])
rep = {"K": cnt(ALL, HALF, full), "R1": [cnt(H1, HALF, loose), cnt(H2, HALF, loose)], "R2": cnt(ALL, LATE, d12),
       "R5": cnt(ALL, HALF, d12, 0.002)}
for a in ("2015-01", "2020-01", "2023-01", "2012-05", "2017-01"):
    idx = np.array([i for i, t in enumerate(T) if t >= a])
    rep[f"R6_{a}"] = cnt(idx, HALF, loose)


def segs(h):
    v = np.concatenate([[1.0], np.cumprod(1 + h)])
    out, i = [], 0
    while i < len(v):
        j = i + 1
        while j < len(v) and v[j] < v[i]:
            j += 1
        if j > i + 1:
            lo = i + 1 + int(np.argmin(v[i + 1:j]))
            if v[lo] / v[i] - 1 <= -0.20:
                out.append((i, lo))
        i = j
    return out


def drop(h, s):
    sg = segs(h)
    if not sg:
        return h, s
    a, b = max(sg, key=lambda z: np.sum(np.log1p(s[z[0]:z[1]])) - np.sum(np.log1p(h[z[0]:z[1]])))
    return np.concatenate([h[:a], h[b:]]), np.concatenate([s[:a], s[b:]])


r4 = 0
for i in range(N):
    h = RET[i]
    s = strat(h, CASH, ALL, HALF)
    h2, s2 = drop(h, s)
    r4 += (dd(s2) - dd(h2)) > 0
rep["R4"] = r4
HEW = RET.mean(axis=0)
s2c = strat(HEW, CASH, ALL, HALF)
rep["C2"] = {"cagr": cg(s2c) * 100, "mdd": dd(s2c) * 100, "sharpe": sh(s2c, CASH), "H_cagr": cg(HEW) * 100, "H_mdd": dd(HEW) * 100,
             "Bavg_cagr": cg(bav(HEW, CASH, ALL, HALF)) * 100}
h2, s2_ = drop(HEW, s2c)
rep["C2_R4"] = (dd(s2_) - dd(h2)) * 100
idx15 = np.array([i for i, t in enumerate(T) if t >= "2015-01"])
a = strat(HEW[idx15], CASH[idx15], idx15, HALF)
rep["C2_R6"] = {"d_mdd": (dd(a) - dd(HEW[idx15])) * 100, "d_cagr": (cg(a) - cg(HEW[idx15])) * 100}
ks, ms_ = [], []
for S in itertools.combinations(range(1, 13), 6):
    ss = set(S)
    ms_.append(dd(strat(HEW, CASH, ALL, ss)))
    ks.append(cnt(ALL, ss, full))
rep["C1_R3_p"] = sum(k >= rep["K"] for k in ks) / 924
m0 = dd(s2c)
rep["C2_R3_p"] = sum(x >= m0 - 1e-12 for x in ms_) / 924

# X5 议息日
fd = set(json.loads((HERE / "fomc-dates.json").read_text())["dates"])
spx = json.loads((R / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())["daily"]["spx"]
x5 = {}
for a, b in (("1994-09-01", "2011-03-31"), ("2011-04-01", "2014-12-31"), ("2015-01-01", "2026-11-30")):
    A = [spx[i][1] / spx[i - 1][1] - 1 for i in range(1, len(spx)) if a <= spx[i][0] <= b and spx[i][0] in fd]
    x5[a[:7]] = {"n": len(A), "mean_bp": float(np.mean(A) * 1e4)}
rep["X5"] = x5

# X6 月末月初
z = zipfile.ZipFile(R / "daily-recheck-2026-11-28/inputs/raw/F-F_Research_Data_Factors_daily_CSV.zip")
rows = []
for line in z.read(z.namelist()[0]).decode("latin-1").splitlines():
    p = [x.strip() for x in line.split(",")]
    if len(p) >= 5 and p[0].isdigit() and len(p[0]) == 8:
        rows.append((p[0], float(p[1]) / 100))
d = [r[0] for r in rows]
ex = np.array([r[1] for r in rows])
lastday = np.array([i + 1 == len(d) or d[i + 1][:6] != d[i][:6] for i in range(len(d))])
tom = lastday.copy()
for k in (1, 2, 3):
    tom[k:] |= lastday[:-k]
x6 = {}
for a, b in (("20010101", "20260930"), ("20150101", "20260930")):
    m = np.array([a <= x <= b for x in d])
    x6[a[:4]] = {"tom_bp": float(ex[m & tom].mean() * 1e4), "other_bp": float(ex[m & ~tom].mean() * 1e4)}
rep["X6"] = x6

# X8 压力信号补满（独立重写 v2.2 档位与引擎）
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
ff = json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
RF = {m: rf / 100 for m, x, rf in ff["rows"]}
TIER = {r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]}
start, prev = set(), 0
with open(R / "bofa-css-2026-12-01/signals.csv") as f:
    for r in csv.DictReader(f):
        on = int(r["on"])
        if on and not prev:
            start.add(r["date"][:7])
        prev = on
ms = ym_list("1990-02", "2026-09")


def path(fill):
    out, drift = [], None
    for t in ms:
        w = SHARE[TIER[prev_ym(t)]]
        if fill and prev_ym(t) in start:
            w = 1.0
        tgt = {"M": w, "C": 1 - w}
        g = w * MKT[t] + (1 - w) * RF[t]
        cost = 0.0 if drift is None else 0.0005 * (abs(tgt["M"] - drift["M"]) + abs(tgt["C"] - drift["C"]))
        out.append(g - cost)
        V = 1 + g
        drift = {"M": w * (1 + MKT[t]) / V, "C": (1 - w) * (1 + RF[t]) / V}
    return np.array(out)


x8 = path(True)
b8 = path(False)
rep["X8"] = {"cagr": cg(x8) * 100, "mdd": dd(x8) * 100, "B_cagr": cg(b8) * 100, "B_mdd": dd(b8) * 100}

# 对比
res = json.loads((HERE / "results.json").read_text())
H = res["halloween"]
pairs = [
    ("K", rep["K"], H["C1"]["K"]), ("R1a", rep["R1"][0], H["C1"]["R1"][0]), ("R1b", rep["R1"][1], H["C1"]["R1"][1]),
    ("R2", rep["R2"], H["C1"]["R2"]), ("R4", rep["R4"], H["C1"]["R4"]), ("R5", rep["R5"], H["C1"]["R5"]),
    ("C1_R3_p", rep["C1_R3_p"], H["C1"]["R3"]["p"]), ("C2_R3_p", rep["C2_R3_p"], H["C2"]["R3"]["p"]),
    ("C2_cagr", rep["C2"]["cagr"], H["C2"]["main"]["C2"]["cagr"]), ("C2_mdd", rep["C2"]["mdd"], H["C2"]["main"]["C2"]["mdd"]),
    ("C2_sharpe", rep["C2"]["sharpe"], H["C2"]["main"]["C2"]["sharpe"]), ("H_cagr", rep["C2"]["H_cagr"], H["C2"]["main"]["H"]["cagr"]),
    ("H_mdd", rep["C2"]["H_mdd"], H["C2"]["main"]["H"]["mdd"]), ("Bavg_cagr", rep["C2"]["Bavg_cagr"], H["C2"]["main"]["Bavg"]["cagr"]),
    ("C2_R4", rep["C2_R4"], H["C2"]["R4"]["d_mdd"]), ("C2_R6_mdd", rep["C2_R6"]["d_mdd"], H["C2"]["R6"]["2015-01"]["d_mdd"]),
    ("C2_R6_cagr", rep["C2_R6"]["d_cagr"], H["C2"]["R6"]["2015-01"]["d_cagr"]),
    ("X8_cagr", rep["X8"]["cagr"], res["X8"]["1990-02"]["X8"]["cagr"]), ("X8_mdd", rep["X8"]["mdd"], res["X8"]["1990-02"]["X8"]["mdd"]),
    ("X8_B_cagr", rep["X8"]["B_cagr"], res["X8"]["1990-02"]["B"]["cagr"]),
]
for a in ("2015-01", "2020-01", "2023-01", "2012-05", "2017-01"):
    pairs.append((f"R6_{a}", rep[f"R6_{a}"], H["C1"]["R6"][a]))
for k, key in (("1994-09", "1994-09~2011-03"), ("2011-04", "2011-04~2014-12"), ("2015-01", "2015-01~2026-11")):
    pairs.append((f"X5_{k}", rep["X5"][k]["mean_bp"], res["X5"][key]["ann_mean_bp"]))
for k, key in (("2001", "2001~2026"), ("2015", "2015~2026")):
    pairs.append((f"X6_{k}_tom", rep["X6"][k]["tom_bp"], res["X6"][key]["tom_bp"]))
    pairs.append((f"X6_{k}_oth", rep["X6"][k]["other_bp"], res["X6"][key]["other_bp"]))
out = {k: {"replica": float(a), "main": float(b), "diff": abs(float(a) - float(b))} for k, a, b in pairs}
mx = max(v["diff"] for v in out.values())
(HERE / "replication.json").write_text(json.dumps({"n": len(out), "max_diff": mx, "items": out}, ensure_ascii=False, indent=1))
print("items", len(out), "max diff", mx)
bad = {k: v for k, v in out.items() if v["diff"] > 1e-9}
if bad:
    print("不一致：", bad)
    raise SystemExit(1)
