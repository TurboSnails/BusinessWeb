#!/usr/bin/env python3
"""L-091 第二实现（独立重算，不 import modules / common / build / run）。

只依据 SPEC.md：直接读 ff-factors.json、robustness-2026-11-25/inputs.json、CBOE 原始 xls / csv、Yahoo JSON，
自己拼接月收益、自己写向量化组合引擎，重算关键数字，与 results.json 比对 → replication.json。
用法：cd research-py && uv run python -I ../docs/research/option-income-us-2026-11-30/replicate.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = HERE / "inputs" / "raw"
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}

# ---------------------------------------------------------------- 数据
ff = json.loads((ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
FF = pd.DataFrame(ff["rows"], columns=["m", "x", "rf"]).set_index("m")
MKT = (FF["x"] + FF["rf"]) / 100
RF = FF["rf"] / 100
tiers = pd.Series({r["d"]: SHARE[r["pageFinal"]] for r in json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())["realtime"]})


def mlist(a, b):
    return [p.strftime("%Y-%m") for p in pd.period_range(a, b, freq="M")]


def shift(m, k):
    return (pd.Period(m, freq="M") + k).strftime("%Y-%m")


master = pd.read_excel(RAW / "cboe_monthend_1986_2019.xls", header=None, engine="xlrd")


def xl_dates(col):
    """pandas 把带日期格式的单元格读成 datetime，其余可能是序列号；两种都转成日期，非日期行返回 NaT。"""
    def one(v):
        if hasattr(v, "year"):
            return pd.Timestamp(v)
        if isinstance(v, (int, float)) and v > 30000:
            return pd.Timestamp("1899-12-30") + pd.Timedelta(days=float(v))
        return pd.NaT
    return col.map(one)


_d = xl_dates(master[0])
master = master[_d.notna()]
master.index = _d[_d.notna()].dt.strftime("%Y-%m")
MCOL = {"BXM": 1, "SPTR": 2, "PUT": 4, "CLL": 5, "BXY": 6, "BXMD": 9, "CNDR": 13}
lev_master = {k: pd.to_numeric(master[c], errors="coerce") for k, c in MCOL.items()}


def cdn_me(t, start=None):
    df = pd.read_csv(RAW / f"{t}_History.csv")
    df["d"] = pd.to_datetime(df["DATE"], format="%m/%d/%Y")
    if t == "PUT":
        df = df[df["d"] >= "2007-01-03"]
    s = df.set_index("d")[t].astype(float)
    me = s.groupby(s.index.strftime("%Y-%m")).last()
    if start:
        me = me[me.index >= start]
    return me


def yahoo_daily(name):
    r = json.loads((RAW / f"{name}_yahoo_chart.json").read_text())["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", -18000)
    idx = pd.to_datetime(np.array(r["timestamp"]) + off, unit="s").strftime("%Y-%m-%d")
    s = pd.Series(r["indicators"]["quote"][0]["close"], index=idx, dtype=float).dropna()
    adj = pd.Series(r["indicators"]["adjclose"][0]["adjclose"], index=idx, dtype=float).dropna() if "adjclose" in r["indicators"] else None
    return s, adj


def spliced(k):
    alt = (lambda: yahoo_daily("SP500TR")[0].groupby(lambda d: d[:7]).last())() if k == "SPTR" else cdn_me(k, "2019-06" if k == "CLL" else None)
    mas = lev_master[k].dropna()
    out = {}
    allm = sorted(set(alt.index) | set(mas.index))
    for a, b in zip(allm, allm[1:]):
        if a in alt.index and b in alt.index:
            out[b] = alt[b] / alt[a] - 1
        elif a in mas.index and b in mas.index:
            out[b] = mas[b] / mas[a] - 1
    return pd.Series(out)


IDX = {k: spliced(k) for k in ["PUT", "BXM", "BXMD", "CNDR", "CLL", "SPTR"]}

# ---------------------------------------------------------------- 引擎与统计


def engine(ms, W, rets, cost):
    """W: DataFrame(ms × 套)，rets: dict 套 → Series。月初调回，套间成本 = cost × Σ|目标 − 漂移|。"""
    Rm = pd.DataFrame({k: rets[k].reindex(ms) for k in W.columns}, index=ms)
    if Rm.isna().any().any():
        raise SystemExit("缺数据")
    Wv, Rv = W.values, Rm.values
    gross = (Wv * Rv).sum(1)
    drift = Wv * (1 + Rv) / (1 + gross)[:, None]
    to = np.concatenate([[0.0], np.abs(Wv[1:] - drift[:-1]).sum(1)])
    return pd.Series(gross - cost * to, index=ms)


def cagr(r):
    return float(np.prod(1 + r.values) ** (12 / len(r)) - 1)


def mdd(r):
    v = np.concatenate([[1.0], np.cumprod(1 + np.asarray(r, dtype=float))])
    return float(min(0.0, (v / np.maximum.accumulate(v) - 1).min()))


def sharpe(r, ms):
    ex = r.values - RF.reindex(ms).values
    return float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))


def vol(r):
    return float(np.std(r.values, ddof=1) * np.sqrt(12))


def sleeves(fee):
    s = {"MKT": MKT, "CASH": RF, "SPTR": IDX["SPTR"]}
    for k in ["PUT", "BXM", "BXMD", "CNDR", "CLL"]:
        s[k] = IDX[k] - fee / 12
    return s


def v22(ms, leg, sl, lag=1, cost=0.0005, scale=1.0):
    w = np.array([tiers[shift(t, -lag)] for t in ms]) * scale
    return engine(ms, pd.DataFrame({leg: w, "CASH": 1 - w}, index=ms), sl, cost)


def hold(ms, leg, sl, cost=0.0005):
    return engine(ms, pd.DataFrame({leg: np.ones(len(ms))}, index=ms), sl, cost)


def mix(ms, a, sl, cost=0.0005):
    return engine(ms, pd.DataFrame({"MKT": np.full(len(ms), a), "CASH": np.full(len(ms), 1 - a)}, index=ms), sl, cost)


def bisect(target, f):
    lo, hi = 1e-6, 1.0
    if vol(f(hi)) <= target:
        return 1.0
    while hi - lo >= 1e-10:
        mid = (lo + hi) / 2
        if vol(f(mid)) > target:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


def segments(h):
    v = np.concatenate([[1.0], np.cumprod(1 + h.values)])
    labels = [None] + list(h.index)
    segs, pk, i, n = [], 0, 0, len(v)
    while i < n - 1:
        i += 1
        if v[i] >= v[pk]:
            pk = i
            continue
        if v[i] / v[pk] - 1 <= -0.15:
            j, tr = i, i
            while j < n and v[j] < v[pk]:
                if v[j] < v[tr]:
                    tr = j
                j += 1
            segs.append((pk, tr, labels[pk], labels[tr]))
            if j >= n:
                break
            pk, i = j, j
    return segs


def r4diff(c, ref, h):
    best, cut = -np.inf, None
    for pk, tr, _, _ in segments(h):
        sl = slice(pk, tr)  # 收益月位置 pk … tr−1（净值位置 pk+1 … tr）
        d = np.prod(1 + c.values[sl]) - np.prod(1 + ref.values[sl])
        if d > best:
            best, cut = d, sl
    keep = np.ones(len(c), bool)
    keep[cut] = False
    return mdd(c.values[keep]) - mdd(ref.values[keep])


def boot(c, ref):
    a, b = c.values, ref.values
    n = len(a)
    rng = np.random.default_rng(20261130)
    cnt = 0
    for _ in range(10_000):
        u = rng.random(n)
        s = rng.integers(0, n, size=n)
        idx = np.empty(n, dtype=np.int64)
        idx[0] = s[0]
        for j in range(1, n):
            idx[j] = s[j] if u[j] < 1 / 12 else (idx[j - 1] + 1) % n
        cnt += (mdd(a[idx]) - mdd(b[idx])) <= 0
    return (1 + cnt) / 10_001


def daily_dd():
    x = pd.read_excel(RAW / "cboe_PUT_daily_1986_2006.xls", header=None, engine="xlrd")
    dd0 = xl_dates(x[0])
    x = x[dd0.notna() & pd.to_numeric(x[1], errors="coerce").notna()]
    old = pd.Series(pd.to_numeric(x[1]).values, index=dd0[x.index].dt.strftime("%Y-%m-%d"))
    df = pd.read_csv(RAW / "PUT_History.csv")
    df["d"] = pd.to_datetime(df["DATE"], format="%m/%d/%Y")
    new = df[df["d"] >= "2007-01-03"].set_index(df[df["d"] >= "2007-01-03"]["d"].dt.strftime("%Y-%m-%d"))["PUT"]
    put = pd.concat([old, new])
    put = put[~put.index.duplicated(keep="last")]
    sp = yahoo_daily("SP500TR")[0]
    common = sorted(set(put.index) & set(sp.index))
    common = [d for d in common if "1988-01-04" <= d <= "2026-09-30"]

    def dd(s):
        return float((s / s.cummax() - 1).min())
    return dd(put.reindex(common)), dd(sp.reindex(common))


# ---------------------------------------------------------------- 计算
MAIN, H1, H2, S15 = mlist("1986-07", "2026-09"), mlist("1986-07", "2006-08"), mlist("2006-09", "2026-09"), mlist("2015-01", "2026-09")
sl, sl2 = sleeves(0.004), sleeves(0.008)
got = {}


def put_stats(prefix, r, ms):
    got[f"{prefix}.cagr"], got[f"{prefix}.mdd"], got[f"{prefix}.sharpe"] = cagr(r), mdd(r), sharpe(r, ms)


B, C1, C2, H = v22(MAIN, "MKT", sl), v22(MAIN, "PUT", sl), hold(MAIN, "PUT", sl), MKT.reindex(MAIN)
k = bisect(vol(C1), lambda x: v22(MAIN, "MKT", sl, scale=x))
c = bisect(vol(C2), lambda x: mix(MAIN, x, sl))
K1, K2 = v22(MAIN, "MKT", sl, scale=k), mix(MAIN, c, sl)
for n, r in [("B", B), ("C1", C1), ("C2", C2), ("H", H), ("K1", K1), ("K2", K2)]:
    put_stats(f"main.{n}", r, MAIN)
got["k1_scale"], got["k2_share"] = k, c
for i, ms in enumerate((H1, H2)):
    for n, r in [("B", v22(ms, "MKT", sl)), ("C1", v22(ms, "PUT", sl)), ("C2", hold(ms, "PUT", sl)), ("H", MKT.reindex(ms))]:
        put_stats(f"h{i + 1}.{n}", r, ms)
b2, c12 = v22(MAIN, "MKT", sl, lag=2), v22(MAIN, "PUT", sl, lag=2)
got["C1.R2.mdd_diff"], got["C1.R2.cagr_diff"] = mdd(c12) - mdd(b2), cagr(c12) - cagr(b2)
b5, c15, c25 = v22(MAIN, "MKT", sl2, cost=0.001), v22(MAIN, "PUT", sl2, cost=0.001), hold(MAIN, "PUT", sl2, cost=0.001)
got["C1.R5.mdd_diff"], got["C1.R5.cagr_diff"] = mdd(c15) - mdd(b5), cagr(c15) - cagr(b5)
got["C2.R5.mdd_diff"], got["C2.R5.cagr_diff"] = mdd(c25) - mdd(H), cagr(c25) - cagr(H)
b6, c16, c26, h6 = v22(S15, "MKT", sl), v22(S15, "PUT", sl), hold(S15, "PUT", sl), MKT.reindex(S15)
got["C1.R6.mdd_diff"], got["C1.R6.cagr_diff"] = mdd(c16) - mdd(b6), cagr(c16) - cagr(b6)
got["C2.R6.mdd_diff"], got["C2.R6.cagr_diff"] = mdd(c26) - mdd(h6), cagr(c26) - cagr(h6)
got["C1.R4.diff"], got["C2.R4.diff"] = r4diff(C1, B, H), r4diff(C2, H, H)
pdd, sdd = daily_dd()
got["C2.R2.put"], got["C2.R2.sptr"] = pdd, sdd
got["C1.R3.p"], got["C2.R3.p"] = boot(C1, B), boot(C2, H)

# ---------------------------------------------------------------- 比对
res = json.loads((HERE / "results.json").read_text())
G, S = res["gates"], res["main"]
ref = {"k1_scale": res["k1_scale"], "k2_share": res["k2_share"],
       "C1.R2.mdd_diff": G["C1"]["R2"]["mdd_diff"], "C1.R2.cagr_diff": G["C1"]["R2"]["cagr_diff"],
       "C1.R5.mdd_diff": G["C1"]["R5"]["mdd_diff"], "C1.R5.cagr_diff": G["C1"]["R5"]["cagr_diff"],
       "C2.R5.mdd_diff": G["C2"]["R5"]["mdd_diff"], "C2.R5.cagr_diff": G["C2"]["R5"]["cagr_diff"],
       "C1.R6.mdd_diff": G["C1"]["R6"]["mdd_diff"], "C1.R6.cagr_diff": G["C1"]["R6"]["cagr_diff"],
       "C2.R6.mdd_diff": G["C2"]["R6"]["mdd_diff"], "C2.R6.cagr_diff": G["C2"]["R6"]["cagr_diff"],
       "C1.R4.diff": G["C1"]["R4"]["diff"], "C2.R4.diff": G["C2"]["R4"]["diff"],
       "C2.R2.put": G["C2"]["R2"]["put"], "C2.R2.sptr": G["C2"]["R2"]["sptr"],
       "C1.R3.p": G["C1"]["R3"]["p"], "C2.R3.p": G["C2"]["R3"]["p"]}
for n in ["B", "C1", "C2", "H", "K1", "K2"]:
    for s in ["cagr", "mdd", "sharpe"]:
        ref[f"main.{n}.{s}"] = S[n][s]
for i in (0, 1):
    h = G["C1"]["R1"]["halves"][i]
    h2 = G["C2"]["R1"]["halves"][i]
    for s in ["cagr", "mdd", "sharpe"]:
        ref[f"h{i + 1}.B.{s}"], ref[f"h{i + 1}.C1.{s}"] = h["B"][s], h["C1"][s]
        ref[f"h{i + 1}.C2.{s}"], ref[f"h{i + 1}.H.{s}"] = h2["C2"][s], h2["H"][s]
rows, worst, worst_p = [], 0.0, 0.0
for key in sorted(ref):
    d = abs(got[key] - ref[key])
    if key.endswith(".p"):
        worst_p = max(worst_p, d)
    else:
        worst = max(worst, d)
    rows.append({"key": key, "main": ref[key], "replicate": got[key], "absDiff": d})
ok = worst <= 1e-8 and worst_p <= 0.005
out = {"n": len(rows), "maxAbsDiff": worst, "maxAbsDiffP": worst_p, "tolerance": 1e-8, "toleranceP": 0.005, "match": ok, "rows": rows}
(HERE / "replication.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
print(json.dumps({k: out[k] for k in ["n", "maxAbsDiff", "maxAbsDiffP", "match"]}))
if not ok:
    for r in rows:
        if r["absDiff"] > (0.005 if r["key"].endswith(".p") else 1e-8):
            print(r)
    sys.exit(1)
