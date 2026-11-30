"""L-096 第二实现（pandas，不 import run.py；只依据 SPEC.md 独立重算关键数字）→ replication.json。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/calendar-cn-2026-11-30/replicate.py
"""
import itertools
import json
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
rd = lambda p: json.loads((ROOT / p).read_text())

clean = rd("docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json")["series"]
l018 = rd("docs/research/etf-volume-2026-11-25/inputs.json")["targets"]
extra = rd("docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json")["tail"]["series"]
l082 = rd("docs/research/money-credit-cn-2026-11-30/inputs.json")["series"]
own = json.loads((HERE / "inputs.json").read_text())

BAD = {"2008-01-01", "2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01", "2018-06-18"}


def series(code):
    s = {}
    for d, c in clean[code]:
        s[d] = c
    for row in l018[code]["rows"]:
        if "2010-12-31" < row[0] <= "2026-11-25":
            s[row[0]] = row[1]
    for d, c in extra[code]:
        if d > "2026-11-25":
            s[d] = c
    s = pd.Series(s).sort_index()
    return s[~s.index.isin(BAD) & (s.index >= "2004-12-31") & (s.index <= "2026-11-27")]


px = pd.DataFrame({c: series(c) for c in ["H00300", "H00905", "H00852"]})
assert not px.isna().any().any()
ret = px.pct_change().iloc[1:]
dates = pd.to_datetime(ret.index)

shib = pd.Series({d: r for d, r in l082["shibor_3m"]["rows"] if r is not None}).sort_index()
allidx = sorted(set(shib.index) | set(px.index))
prevshib = shib.reindex(allidx).ffill().shift(1).reindex(px.index)  # 严格早于当日的最近值
# shift(1) 在并集上取「前一个日期」的值；若前一日是非 shibor 日则已 ffill
rate = pd.Series(np.where(px.index <= "2006-08-18", 1.71, 1.80), index=px.index)
rate = rate.where(px.index < "2006-10-09", prevshib)
cash = (rate / 100 / 252).iloc[1:]


def simulate(weights, kappa=0.001):
    """weights: DataFrame（列 = 三个指数）按收益日。"""
    w = weights.values
    prev = np.vstack([[1.0, 0, 0], w[:-1]])
    cost = kappa * np.abs(w - prev).sum(1)
    r = (w * ret.values).sum(1) + (1 - w.sum(1)) * cash.values - cost
    return pd.Series(r, index=ret.index)


def stats(r):
    r = r.dropna()
    first = r.index[0]
    prevday = px.index[px.index.get_loc(first) - 1]
    days = (pd.Timestamp(r.index[-1]) - pd.Timestamp(prevday)).days
    nav = (1 + r).cumprod()
    cagr = nav.iloc[-1] ** (365.25 / days) - 1
    peak = np.maximum.accumulate(np.r_[1.0, nav.values])
    mdd = (np.r_[1.0, nav.values] / peak - 1).min()
    ex = r - cash.loc[r.index]
    return dict(cagr=float(cagr), mdd=float(mdd), sharpe=float(ex.mean() / ex.std() * np.sqrt(252)))


def single(col, frac):
    w = pd.DataFrame(0.0, index=ret.index, columns=px.columns)
    w[col] = frac
    return w


def summer(months, low=0.5):
    return np.where(dates.month.isin(months), low, 1.0)


pos = {d: i for i, d in enumerate(ret.index)}
cal_all = list(px.index)


def cny_days(pre=3, post=3, shift=0):
    out = set()
    for c in own["cny"]["dates"]:
        if not ("2005-01-01" <= c <= "2026-11-27"):
            continue
        before = [d for d in cal_all if d < c][-1]
        after = [d for d in cal_all if d > c][0]
        ib, ia = cal_all.index(before), cal_all.index(after)
        for k in range(pre):
            out.add(ib - k + shift)
        for k in range(post):
            out.add(ia + k + shift)
    return {cal_all[i] for i in out if 1 <= i < len(cal_all)}


def switch(days):
    w = pd.DataFrame(0.0, index=ret.index, columns=px.columns)
    m = ret.index.isin(list(days))
    w["H00300"] = np.where(m, 0.0, 1.0)
    w["H00852"] = np.where(m, 1.0, 0.0)
    return w


def cut(r, a, b):
    return r[(r.index >= a) & (r.index <= b)]


H = ret["H00300"]
out = {}
SUMMER = [5, 6, 7, 8, 9, 10]
c1 = simulate(single("H00300", summer(SUMMER)))
c2 = simulate(switch(cny_days()))
wbar = summer(SUMMER).mean()
bavg = wbar * H + (1 - wbar) * cash
for nm, r in [("H", H), ("C1", c1), ("C2", c2), ("Bavg", bavg)]:
    out[nm] = {"main": stats(r)}
    for p, (a, b) in {"h1": ("2005-01-04", "2015-12-31"), "h2": ("2016-01-04", "2026-11-27"), "r6": ("2015-01-05", "2026-11-27"),
                      "y2020": ("2020-01-02", "2026-11-27"), "y2023": ("2023-01-03", "2026-11-27")}.items():
        out[nm][p] = stats(cut(r, a, b))
out["C1_R2"] = stats(simulate(single("H00300", summer([6, 7, 8, 9, 10, 11]))))
out["C1_R5"] = stats(simulate(single("H00300", summer(SUMMER)), kappa=0.002))
out["C2_R2"] = stats(simulate(switch(cny_days(shift=1))))
out["C2_R5"] = stats(simulate(switch(cny_days()), kappa=0.002))


def mdd_only(r):
    v = np.r_[1.0, (1 + r.values).cumprod()]
    return (v / np.maximum.accumulate(v) - 1).min()


mdds = [mdd_only(simulate(single("H00300", summer(list(S))))) for S in itertools.combinations(range(1, 13), 6)]
actual = mdd_only(c1)
out["C1_R3_p"] = float(np.sum(np.array(mdds) >= actual - 1e-15) / 924)
cg = []
for k in [k for k in range(-125, 126) if abs(k) >= 7]:
    cg.append(stats(simulate(switch(cny_days(shift=k))))["cagr"])
out["C2_R3_p"] = float((1 + np.sum(np.array(cg) >= out["C2"]["main"]["cagr"] - 1e-15)) / (len(cg) + 1))

# R4（C1）：H 的跌幅 ≥ 20% 段
nav = np.r_[1.0, (1 + H.values).cumprod()]
segs, pk, tr = [], 0, 0
for k in range(1, len(nav)):
    if nav[k] >= nav[pk]:
        if nav[tr] / nav[pk] - 1 <= -0.2:
            segs.append((pk, tr))
        pk = tr = k
    elif nav[k] < nav[tr]:
        tr = k
if tr > pk and nav[tr] / nav[pk] - 1 <= -0.2:
    segs.append((pk, tr))
contrib = [np.log1p(c1.values[p:q]).sum() - np.log1p(H.values[p:q]).sum() for p, q in segs]
p, q = segs[int(np.argmax(contrib))]
keep = np.ones(len(H), bool)
keep[p:q] = False
out["C1_R4_mdd_diff"] = float(mdd_only(c1[keep]) - mdd_only(H[keep]))
out["segments"] = [[cal_all[p], cal_all[q]] for p, q in segs]

# R4（C2）：删去差最大的日历年
yrs = dates.year
diff = {y: np.log1p(c2.values[yrs == y]).sum() - np.log1p(H.values[yrs == y]).sum() for y in sorted(set(yrs))}
yb = max(diff, key=diff.get)
k2 = yrs != yb
yd = ret.index[yrs == yb]
span = (pd.Timestamp(yd[-1]) - pd.Timestamp(px.index[px.index.get_loc(yd[0]) - 1])).days
tot = (pd.Timestamp("2026-11-27") - pd.Timestamp("2004-12-31")).days - span
g = lambda r: float(np.prod(1 + r) ** (365.25 / tot) - 1)
out["C2_R4"] = {"year": int(yb), "cagr_diff": g(c2.values[k2]) - g(H.values[k2])}

(HERE / "replication.json").write_text(json.dumps(out, indent=1))

# ---- 与主实现比较 ----
res = json.loads((HERE / "results.json").read_text())
pairs = []
for nm, key in [("H", None), ("C1", "C1"), ("C2", "C2")]:
    for p in ["main", "h1", "h2", "r6", "y2020", "y2023"]:
        src = res["hold"]["H00300"][p] if key is None else res[key]["periods"][p]
        for m in ["cagr", "mdd", "sharpe"]:
            pairs.append((f"{nm}.{p}.{m}", out[nm][p][m], src[m]))
pairs.append(("Bavg.cagr", out["Bavg"]["main"]["cagr"], res["C1"]["bavg"]["cagr"]))
hm = res["hold"]["H00300"]["main"]
pairs += [
    ("C1.R2.mdd_diff", out["C1_R2"]["mdd"] - hm["mdd"], res["C1"]["gates"]["R2"]["value"]["mdd_diff"]),
    ("C1.R2.cagr_diff", out["C1_R2"]["cagr"] - hm["cagr"], res["C1"]["gates"]["R2"]["value"]["cagr_diff"]),
    ("C1.R5.cagr_diff", out["C1_R5"]["cagr"] - hm["cagr"], res["C1"]["gates"]["R5"]["value"]["cagr_diff"]),
    ("C2.R2.cagr_diff", out["C2_R2"]["cagr"] - hm["cagr"], res["C2"]["gates"]["R2"]["value"]["cagr_diff"]),
    ("C2.R5.cagr_diff", out["C2_R5"]["cagr"] - hm["cagr"], res["C2"]["gates"]["R5"]["value"]["cagr_diff"]),
    ("C1.R3.p", out["C1_R3_p"], res["C1"]["gates"]["R3"]["value"]["p"]),
    ("C2.R3.p", out["C2_R3_p"], res["C2"]["gates"]["R3"]["value"]["p"]),
    ("C1.R4.mdd_diff", out["C1_R4_mdd_diff"], res["C1"]["gates"]["R4"]["value"]["mdd_diff"]),
    ("C2.R4.cagr_diff", out["C2_R4"]["cagr_diff"], res["C2"]["gates"]["R4"]["value"]["cagr_diff"]),
]
worst = 0.0
for name, a, b in pairs:
    d = abs(a - b)
    worst = max(worst, d)
    if d > 1e-9:
        print("不一致", name, a, b)
assert out["segments"] == res["crisis_segments_h300"], (out["segments"], res["crisis_segments_h300"])
assert out["C2_R4"]["year"] == res["C2"]["gates"]["R4"]["value"]["removed_year"]
print(f"比较 {len(pairs)} 项，最大绝对差 {worst:.2e}")
summary = {"n": len(pairs), "max_abs_diff": worst, "ok": worst <= 1e-9}
(HERE / "replication.json").write_text(json.dumps({"compare": summary, "values": out}, indent=1))
assert summary["ok"]
