"""L-137 第二实现：不 import run.py / cb_terms.py / fut_data.py / L-093 common_data.py / L-093 run.py。

C1：转债数据与回测借 L-093 的**第二实现** replicate.py（纯 Python、与 L-093 主实现独立），BS 理论价、条款解析、
波动率在本文件独立重写（纯 Python 循环）。C2：直接读 inputs-futures.json.gz，用 pandas 独立重算。
输出 replication.json，并与 results.json 对照。
"""
import bisect
import datetime as dt
import gzip
import importlib.util
import json
import math
import pathlib
import re
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
_p = ROOT / "docs/research/cbond-double-low-2026-11-30/replicate.py"
_s = importlib.util.spec_from_file_location("l093rep", _p)
R = importlib.util.module_from_spec(_s)
_s.loader.exec_module(R)


def ncdf(x):
    return 0.5 * math.erfc(-x / math.sqrt(2))


def plus_years(d, k):
    try:
        return d.replace(year=d.year + k)
    except ValueError:
        return d.replace(year=d.year + k, day=28)


# ---------- 条款（独立解析） ----------
terms = {}
for r in json.loads((HERE / "inputs-cb-terms.json").read_text())["data"]:
    rates = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)\s*%", r.get("INTEREST_RATE_EXPLAIN") or "")]
    cl = (r.get("REDEEM_CLAUSE") or "").replace("，", ",").replace("（", "(").replace("）", ")")
    red = None
    m = re.search(r"到期赎回.{0,120}?(?:面值|票面面值|票面值)(?:的)?\s*(\d{3}(?:\.\d+)?)\s*%\s*(\(不含|（不含)?", cl)
    if m:
        v = float(m.group(1)) + (rates[-1] if (m.group(2) and rates) else 0.0)
        if 100 <= v <= 135:
            red = v
    if red is None:
        m = re.search(r"到期赎回.{0,120}?(\d{3}(?:\.\d+)?)\s*元", cl)
        if m and 100 <= float(m.group(1)) <= 135:
            red = float(m.group(1)) + (rates[-1] if ("不含" in cl[m.end():m.end() + 12] and rates) else 0.0)
    if red is None:
        red = 100.0 + (rates[-1] if rates else 0.0)
    trig = 130.0
    m = re.search(r"有条件赎回.{0,300}?(?:不低于|达到|超过|高于)(?:当期)?转股价(?:格)?的\s*(\d{3}(?:\.\d+)?)\s*%", r.get("REDEEM_CLAUSE") or "")
    if m and 100 <= float(m.group(1)) <= 200:
        trig = float(m.group(1))
    vd = (r.get("VALUE_DATE") or "")[:10]
    terms[r["SECURITY_CODE"]] = (dt.date.fromisoformat(vd) if vd else None, rates, red, trig)

# ---------- 每只券的逐日转股价值、转股价（沿用） ----------
days, ix, ND = R.days, R.ix, R.ND
cvd, cpd = {}, {}
for c in R.CODES:
    b = R.bonds[c]
    cv = [None] * ND
    cp = [None] * ND
    for row in R.snap["cb_daily"][c]:
        d = row[0]
        if d in ix and row[1] is not None and ix[d] <= b["kl"] and ix[d] >= b["kf"]:
            if row[3] is not None:
                cv[ix[d]] = row[3]
        if d in ix and row[1] is not None and row[2] is not None:
            cp[ix[d]] = row[2]
    last = None
    for k in range(ND):
        if cp[k] is not None:
            last = cp[k]
        cp[k] = last
    cvd[c], cpd[c] = cv, cp


def sigma(c, k):
    cv, cp = cvd[c], cpd[c]
    xs = []
    for t in range(max(1, k - 119), k + 1):
        if cv[t] is None or cv[t - 1] is None or cp[t] is None or cp[t - 1] is None or cp[t] != cp[t - 1]:
            continue
        xs.append(math.log(cv[t] / cv[t - 1]))
    if len(xs) < 60:
        return None
    mu = sum(xs) / len(xs)
    return math.sqrt(sum((x - mu) ** 2 for x in xs) / (len(xs) - 1)) * math.sqrt(252)


def theory(c, k):
    vd, rates, red, trig = terms.get(c, (None, [], None, 130.0))
    yrs = len(rates)
    if vd is None or yrs < 3:
        return None
    d = dt.date.fromisoformat(days[k])
    T = (plus_years(vd, yrs) - d).days / 365.25
    sg = sigma(c, k)
    cv = cvd[c][k]
    if T < 0.25 or sg is None or sg <= 0 or cv is None:
        return None
    if not cv < trig:
        return None
    r = R.rate[k]
    y = r + 0.02
    pv = sum(cp * math.exp(-y * (plus_years(vd, j) - d).days / 365.25) for j, cp in enumerate(rates[:yrs - 1], start=1)
             if (plus_years(vd, j) - d).days > 0)
    pv += red * math.exp(-y * T)
    st = sg * math.sqrt(T)
    d1 = (math.log(cv / red) + (r + sg * sg / 2) * T) / st
    return pv + cv * ncdf(d1) - red * math.exp(-r * T) * ncdf(d1 - st)


def c1_sel(t, n=20):
    sc = []
    for c in R.eligible(t):
        v = theory(c, t)
        if v is None:
            continue
        sc.append((R.bonds[c]["close"][t] / v - 1, c))
    return [c for _, c in sorted(sc)[:n]]


sels = [c1_sel(t) for t, _ in R.PTS]
nav_c1 = R.run(sels)
nav_h = R.bench(R.h832)
rep = {"C1": R.metrics(nav_c1), "H": R.metrics(nav_h),
       "C1_from2020": R.metrics(nav_c1, "2020-01-02"), "H_from2020": R.metrics(nav_h, "2020-01-02"),
       "C1_firstHalf": R.metrics(nav_c1, None, R.HALF), "C1_secondHalf": R.metrics(nav_c1, R.HALF),
       "H_firstHalf": R.metrics(nav_h, None, R.HALF), "H_secondHalf": R.metrics(nav_h, R.HALF)}
lag = [sels[0]] + [[c for c in sels[p - 1] if R.bonds[c]["alive"] or R.bonds[c]["kl"] - R.PTS[p][1] >= 10] for p in range(1, len(sels))]
rep["C1_lag"] = R.metrics(R.run(lag))
rep["C1_cost2"] = R.metrics(R.run(sels, kappa=0.003))

# ---------- C2 ----------
snap = json.loads(gzip.decompress((HERE / "inputs-futures.json.gz").read_bytes()))
frames = []
for mk, dd in snap["markets"].items():
    for d, rows in dd.items():
        f = pd.DataFrame(rows, columns=["sym", "var", "close", "settle", "vol", "oi"])
        f["date"] = d
        frames.append(f)
fx = pd.concat(frames, ignore_index=True)
mm = fx["sym"].str.extract(r"^([A-Z]+)(\d{3,4})$")
fx = fx[(mm[0] == fx["var"]) & mm[1].notna()].copy()
dig = mm.loc[fx.index, 1]
sy = fx["date"].str[:4].astype(int)
y4 = 2000 + dig.str[:2].astype(int)
y3 = (sy // 10) * 10 + dig.str[0].astype(int)
y3 = y3.where(y3 >= sy - 1, y3 + 10)
yr = np.where(dig.str.len() == 4, y4, y3)
mo = dig.str[-2:].astype(int)
fx["cym"] = yr * 12 + mo - 1
fx = fx[(mo >= 1) & (mo <= 12)]
fx["oi0"] = fx["oi"].fillna(0)
fx = fx.sort_values(["date", "var", "cym", "oi0"], ascending=[True, True, True, False]).drop_duplicates(["date", "var", "cym"])
fx["px"] = fx["close"].where(fx["close"] > 0, fx["settle"])
fx.loc[~(fx["px"] > 0), "px"] = np.nan
mdates = {}
for d in snap["dates"]:
    mdates.setdefault(d[:7], []).append(d)
months = [(m, v[0], v[1]) for m, v in sorted(mdates.items()) if len(v) == 2]
g = {d: f.set_index("sym") for d, f in fx.groupby("date")}

sig = []
for m, S, E in months:
    f = g.get(S)
    out = {}
    if f is not None:
        sym_m = int(S[:4]) * 12 + int(S[5:7]) - 1
        c = f[(f["cym"] >= sym_m + 2) & (f["oi"] > 0) & (f["settle"] > 0)]
        fe = g.get(E)
        for v, cc in c.groupby("var"):
            if len(cc) < 2:
                continue
            cc = cc.reset_index().sort_values(["oi", "cym"], ascending=[False, True])
            h = cc.iloc[0]
            if h["oi"] < 1000 or not (h["vol"] > 0):
                continue
            liq = cc[cc["oi"] >= 0.05 * h["oi"]].sort_values("cym")
            if len(liq) < 2:
                continue
            a, b = liq.iloc[0], liq.iloc[1]
            if fe is None or h["sym"] not in fe.index or not (fe.loc[h["sym"], "px"] > 0):
                continue
            out[v] = {"H": h["sym"], "carry": (math.log(a["settle"]) - math.log(b["settle"])) * 12 / (b["cym"] - a["cym"])}
    sig.append(out)
k0 = next(k for k, s in enumerate(sig) if len(s) >= 9)


def ret(sym, d0, d1):
    a, b = g.get(d0), g.get(d1)
    if a is None or b is None or sym not in a.index or sym not in b.index:
        return 0.0
    p0, p1 = a.loc[sym, "px"], b.loc[sym, "px"]
    if not (p0 > 0 and p1 > 0):
        return 0.0
    return p1 / p0 - 1


L092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
L082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())
hs = pd.Series({d: float(v) for d, v, *_ in L092["csi_H00300"]}).sort_index()
bd = pd.Series({d: float(v) for d, v, *_ in L092["em_000012"]}).sort_index()
dcal = [d for d in hs.index if d != "2018-06-18"]
sh = pd.Series({d: float(v) for d, v in L082["series"]["shibor_3m"]["rows"]}).sort_index()
Es = [E for _, _, E in months]


def asof(s, d):
    return s[s.index <= d].iloc[-1]


rS = [asof(hs, Es[k + 1]) / asof(hs, Es[k]) - 1 for k in range(len(Es) - 1)]
rB = [asof(bd, Es[k + 1]) / asof(bd, Es[k]) - 1 for k in range(len(Es) - 1)]
rC = []
for k in range(len(Es) - 1):
    gg = 1.0
    for d in dcal:
        if Es[k] < d <= Es[k + 1]:
            prev = sh[sh.index < d]
            gg *= 1 + (prev.iloc[-1] if len(prev) else 1.80) / 100 / 252
    rC.append(gg - 1)

leg, prev_w = [], {}
for k in range(k0, len(months) - 1):
    s = sig[k]
    n = len(s)
    w, spread = {}, 0.0
    if n >= 9:
        order = sorted(s, key=lambda v: (s[v]["carry"], v))
        q = n // 3
        lo, hi = order[:q], order[-q:]
        rl = np.mean([ret(s[v]["H"], Es[k], Es[k + 1]) for v in hi])
        rsh = np.mean([ret(s[v]["H"], Es[k], Es[k + 1]) for v in lo])
        spread = 0.5 * (rl - rsh)
        w = {**{(v, s[v]["H"], 1): 0.5 / q for v in hi}, **{(v, s[v]["H"], -1): 0.5 / q for v in lo}}
    turn = sum(abs(w.get(x, 0) - prev_w.get(x, 0)) for x in set(w) | set(prev_w))
    leg.append((1 - 0.2 * sum(w.values())) * rC[k] + spread - 0.0005 * turn)
    prev_w = w


def port(other, ko, ws=0.7):
    out = []
    for i in range(len(other)):
        k = k0 + i
        if i == 0:
            cost = ws * 0.001 + (1 - ws) * ko
        else:
            a, b = ws * (1 + rS[k - 1]), (1 - ws) * (1 + other[i - 1])
            dsh = abs(a / (a + b) - ws)
            cost = dsh * (0.001 + ko)
        out.append((1 - cost) * (1 + ws * rS[k] + (1 - ws) * other[i]) - 1)
    return out


def ms(r, c):
    r, c = np.array(r), np.array(c)
    nav = np.cumprod(1 + r)
    full = np.r_[1.0, nav]
    return {"cagr": 100 * (nav[-1] ** (12 / len(r)) - 1), "mdd": 100 * (full / np.maximum.accumulate(full) - 1).min(),
            "sharpe": float((r - c).mean() / r.std(ddof=1) * math.sqrt(12))}


cash = rC[k0:len(months) - 1]
c2 = port(leg, 0.0)
b70 = port(rB[k0:len(months) - 1], 0.0005)
mlist = [m for m, _, _ in months][k0:len(months) - 1]
i15 = next(i for i, m in enumerate(mlist) if m >= "2015-01")
rep.update({"C2": ms(c2, cash), "B": ms(b70, cash), "leg": ms(leg, cash),
            "C2_from2015": ms(c2[i15:], cash[i15:]), "B_from2015": ms(b70[i15:], cash[i15:]), "startMonth": mlist[0]})

# ---------- 对照 ----------
res = json.loads((HERE / "results.json").read_text())
pairs = [
    ("C1.cagr", rep["C1"]["cagr"], res["cb"]["stats"]["C1"]["cagr"]),
    ("C1.mdd", rep["C1"]["mdd"], res["cb"]["stats"]["C1"]["mdd"]),
    ("C1.sharpe", rep["C1"]["sharpe"], res["cb"]["stats"]["C1"]["sharpe"]),
    ("H.cagr", rep["H"]["cagr"], res["cb"]["stats"]["H"]["cagr"]),
    ("H.mdd", rep["H"]["mdd"], res["cb"]["stats"]["H"]["mdd"]),
    ("C1.from2020", rep["C1_from2020"]["cagr"], res["cb"]["stats"]["C1"]["from2020"]),
    ("C1.firstHalf", rep["C1_firstHalf"]["cagr"], res["cb"]["stats"]["C1"]["firstHalf"]),
    ("C1.R2.cagrDiff", rep["C1_lag"]["cagr"] - rep["H"]["cagr"], res["C1"]["gates"]["R2"]["cagrDiff"]),
    ("C1.R5.cagrDiff", rep["C1_cost2"]["cagr"] - rep["H"]["cagr"], res["C1"]["gates"]["R5"]["cagrDiff"]),
    ("C2.cagr", rep["C2"]["cagr"], res["fut"]["stats"]["C2"]["cagr"]),
    ("C2.mdd", rep["C2"]["mdd"], res["fut"]["stats"]["C2"]["mdd"]),
    ("C2.sharpe", rep["C2"]["sharpe"], res["fut"]["stats"]["C2"]["sharpe"]),
    ("B.cagr", rep["B"]["cagr"], res["fut"]["stats"]["B"]["cagr"]),
    ("B.mdd", rep["B"]["mdd"], res["fut"]["stats"]["B"]["mdd"]),
    ("leg.cagr", rep["leg"]["cagr"], res["fut"]["legStats"]["C2"]["cagr"]),
    ("C2.from2015", rep["C2_from2015"]["cagr"], res["fut"]["stats"]["C2"]["from2015"]),
]
rows = [{"name": n, "replicate": a, "main": b, "absDiff": abs(a - b)} for n, a, b in pairs]
mx = max(r["absDiff"] for r in rows)
out = {"rows": rows, "maxAbsDiff": mx, "agree": mx < 1e-6, "startMonthMatch": rep["startMonth"] == res["fut"]["startMonth"]}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for r in rows:
    print(f"{r['name']:18s} {r['replicate']:10.5f} {r['main']:10.5f} {r['absDiff']:.2e}")
print("maxAbsDiff", mx, "startMonthMatch", out["startMonthMatch"])
sys.exit(0 if out["agree"] and out["startMonthMatch"] else 1)
