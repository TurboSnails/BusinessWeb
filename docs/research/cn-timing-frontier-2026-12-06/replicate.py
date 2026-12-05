"""L-135 第二实现：不 import run.py、不用 pandas，逐日循环重算 C1 / C2 / H / K 的主窗口年化、回撤与平均仓位，
以及 C1 的发表后段与 R2 晚一期。用法：research-py/.venv/bin/python -I docs/research/cn-timing-frontier-2026-12-06/replicate.py
→ replicate-results.json，并与 results.json 比对。"""
import datetime as dt
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
INP = HERE / "inputs"


def D(s):
    return dt.date.fromisoformat(s)


sina = [r for r in json.load(open(INP / "sina-000300.json")) if r["day"] >= "2005-01-04"]
dates = [D(r["day"]) for r in sina]
hi = np.array([float(r["high"]) for r in sina])
lo = np.array([float(r["low"]) for r in sina])
cl = np.array([float(r["close"]) for r in sina])
hmap = {r[0]: r[1] for r in json.load(open(INP / "csindex-H00300.json"))["rows"]}
H = []
for r in sina:
    H.append(hmap.get(r["day"], H[-1] if H else None))
H = np.array(H)
rates = [(D(a), b) for a, b in json.load(open(INP / "cash-rates.json"))["oneYearDeposit"]]
n = len(dates)
ret = np.zeros(n)
cash = np.zeros(n)
for i in range(1, n):
    ret[i] = H[i] / H[i - 1] - 1
for i in range(n):
    rt = [b for a, b in rates if a <= dates[i]][-1]
    gap = (dates[i] - dates[i - 1]).days if i > 0 else 1
    cash[i] = rt / 100 * gap / 365

# ---- C1：逐日窗口 OLS
beta = np.full(n, np.nan)
r2 = np.full(n, np.nan)
for i in range(17, n):
    x, y = lo[i - 17:i + 1], hi[i - 17:i + 1]
    xm, ym = x.mean(), y.mean()
    sxy = ((x - xm) * (y - ym)).sum()
    sxx = ((x - xm) ** 2).sum()
    syy = ((y - ym) ** 2).sum()
    beta[i] = sxy / sxx
    r2[i] = sxy * sxy / (sxx * syy)
score = np.full(n, np.nan)
for i in range(n):
    if i - 599 >= 0 and not np.isnan(beta[i - 599]):
        w = beta[i - 599:i + 1]
        score[i] = (beta[i] - w.mean()) / w.std(ddof=1) * r2[i]
sig1 = np.zeros(n)
st = 0.0
for i in range(n):
    if math.isnan(score[i]):
        st = 0.0
    elif score[i] > 0.7:
        st = 1.0
    elif score[i] < -0.7:
        st = 0.0
    sig1[i] = st

# ---- C2：月末递归回归
me = [i for i in range(n) if i == n - 1 or (dates[i + 1].month != dates[i].month)]
x52 = {}
xmax = {}
runmax = -1
for i in range(n):
    runmax = max(runmax, cl[i])
    if i >= 249:
        x52[i] = cl[i] / cl[i - 249:i + 1].max()
        xmax[i] = cl[i] / runmax
gross = np.cumprod(1 + ret)
cf = np.cumprod(1 + cash)
mes = [i for i in me if i in x52]
Rn = {}
for a, b in zip(mes[:-1], mes[1:]):
    Rn[a] = (gross[b] / gross[a] - 1) - (cf[b] / cf[a] - 1)


def fit(rows, vars_):
    y = np.array([r[0] for r in rows])
    cur = list(vars_)
    sign = {"x52": 1, "xmax": -1}
    while cur:
        X = np.array([[1.0] + [r[1][v] for v in cur] for r in rows])
        b = np.linalg.pinv(X) @ y  # 秩不足时取最小范数解（CLARIFY-1）
        bad = [v for j, v in enumerate(cur) if sign[v] * b[j + 1] < 0]
        if not bad:
            return b[0], dict(zip(cur, b[1:]))
        if len(bad) == len(cur):
            break
        cur = [v for v in cur if v not in bad]
    return y.mean(), {}


def c2_signal(month_lag=0):
    pos = {}
    for j, m in enumerate(mes):
        if dates[m] < dt.date(2007, 12, 1):
            continue
        rows = [(Rn[k], {"x52": x52[k], "xmax": xmax[k]}) for k in mes[:j] if k in Rn]
        a, b = fit(rows, ("x52", "xmax"))
        f = a + sum(b[v] * {"x52": x52[m], "xmax": xmax[m]}[v] for v in b)
        pos[m] = 1.0 if f > 0 else 0.0
    keys = sorted(pos)
    if month_lag:
        pos = {keys[i]: pos[keys[i - 1]] for i in range(1, len(keys))}
    s = np.zeros(n)
    cur = 0.0
    for i in range(n):
        if i in pos:
            cur = pos[i]
        s[i] = cur
    return s


sig2 = c2_signal()


def run(sig, lag=2, cost=0.001):
    w = np.zeros(n)
    w[lag:] = sig[:-lag]
    net = np.zeros(n)
    for i in range(n):
        dw = abs(w[i] - w[i - 1]) if i > 0 else abs(w[i])
        net[i] = w[i] * ret[i] + (1 - w[i]) * cash[i] - cost * dw
    return w, net


def stats_(net, a, b, w=None):
    idx = [i for i in range(n) if D(a) <= dates[i] <= D(b)]
    nav, peak, mdd = 1.0, 1.0, 0.0
    for i in idx:
        nav *= 1 + net[i]
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    yrs = (dates[idx[-1]] - dates[idx[0]]).days / 365.25
    out = {"cagr": (nav ** (1 / yrs) - 1) * 100, "mdd": mdd * 100}
    if w is not None:
        out["avgW"] = float(np.mean([w[i] for i in idx]))
    return out


A, B = "2008-01-02", "2026-12-04"
w1, n1 = run(sig1)
w2, n2 = run(sig2)
res = {"C1": stats_(n1, A, B, w1), "C2": stats_(n2, A, B, w2), "H": stats_(ret, A, B)}
for k in ("C1", "C2"):
    wb = res[k]["avgW"]
    res[k]["K"] = stats_(wb * ret + (1 - wb) * cash, A, B)
res["C1_postpub"] = stats_(n1, "2017-05-02", B)
_, n1l = run(sig1, lag=3)
res["C1_R2"] = stats_(n1l, A, B)
_, n2l = run(c2_signal(1))
res["C2_R2"] = stats_(n2l, A, B)
(HERE / "replicate-results.json").write_text(json.dumps(res, indent=1) + "\n")

main = json.load(open(HERE / "results.json"))
pairs = [
    ("C1 cagr", res["C1"]["cagr"], main["C1"]["C"]["cagr"]), ("C1 mdd", res["C1"]["mdd"], main["C1"]["C"]["mdd"]),
    ("C2 cagr", res["C2"]["cagr"], main["C2"]["C"]["cagr"]), ("C2 mdd", res["C2"]["mdd"], main["C2"]["C"]["mdd"]),
    ("H cagr", res["H"]["cagr"], main["C1"]["H"]["cagr"]), ("H mdd", res["H"]["mdd"], main["C1"]["H"]["mdd"]),
    ("C1 K", res["C1"]["K"]["cagr"], main["C1"]["K"]["cagr"]), ("C2 K", res["C2"]["K"]["cagr"], main["C2"]["K"]["cagr"]),
    ("C1 postpub", res["C1_postpub"]["cagr"], main["reports"]["c1PostPub"]["C"]["cagr"]),
    ("C1 R2", res["C1_R2"]["cagr"], main["C1"]["gates"]["R2"]["C"]["cagr"]),
    ("C2 R2", res["C2_R2"]["cagr"], main["C2"]["gates"]["R2"]["C"]["cagr"]),
]
bad = 0
for name, a, b in pairs:
    ok = abs(a - b) < 0.01
    bad += not ok
    print(f"{name:<12} rep {a:9.4f} main {b:9.4f} {'OK' if ok else 'DIFF'}")
print("ALL MATCH" if bad == 0 else f"{bad} MISMATCH")
