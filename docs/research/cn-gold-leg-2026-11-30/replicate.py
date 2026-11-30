"""L-103 第二实现（不 import run.py）：pandas / numpy 独立读原始文件、定日历与调仓期、按持有期累乘记账，重算关键数字 → replication.json。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-gold-leg-2026-11-30/replicate.py
"""
import gzip
import json
import math
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = pd.Timestamp("2026-11-27")

l092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
l082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())


def ser(rows):
    s = pd.Series({pd.Timestamp(r[0]): float(r[1]) for r in rows}).sort_index()
    return s[s.index <= END]


h = ser(l092["csi_H00300"]).drop(pd.Timestamp("2018-06-18"))
cal = h.index
bond = ser(l092["em_000012"]).reindex(cal.union(ser(l092["em_000012"]).index)).ffill().reindex(cal)
au_s = ser(l092["em_au9999"])
au = au_s.reindex(cal.union(au_s.index)).ffill().reindex(cal)

sh = pd.DataFrame(l082["series"]["shibor_3m"]["rows"], columns=["d", "v"])
sh["d"] = pd.to_datetime(sh["d"])
sh = sh.set_index("d")["v"].astype(float).sort_index()
# 现金：严格早于 t 的最近一个 Shibor；没有则用定期存款利率
# 在「日历 ∪ Shibor 日期」上 ffill 再 shift(1)：取严格早于 t 的最近一个 Shibor
union = cal.union(sh.index)
s_union = sh.reindex(union)
last_strict = s_union.ffill().shift(1)
cash_rate = last_strict.reindex(cal)
dep = pd.Series(np.where(cal <= pd.Timestamp("2006-08-18"), 1.71, 1.80), index=cal)
cash_rate = cash_rate.where(cash_rate.notna(), dep)
cash = cash_rate / 100 / 252

ret = pd.DataFrame({"S": h.pct_change(), "B": bond.pct_change(), "G": au.pct_change(), "C": cash}).iloc[1:]
dates = ret.index
n = len(dates)

ym = pd.Series(dates.to_period("M"), index=dates)
is_me = (ym != ym.shift(-1)).values
is_me[-1] = True
day = np.asarray(dates.day)
first15 = pd.Series(day >= 15, index=dates)
is_mid = np.zeros(n, bool)
seen = set()
for i, (p, ok) in enumerate(zip(ym.values, first15.values)):
    if ok and p not in seen:
        seen.add(p)
        is_mid[i] = True

K_BASE = np.array([0.001, 0.0005, 0.001, 0.0])
FEE = 0.005


def run(w, reb=None, k=K_BASE, fee=FEE, gold=None):
    """按持有期累乘：每个调仓日（含起点）后到下一个调仓日之间各腿按累计因子增长。"""
    reb = is_me if reb is None else reb
    w = np.asarray(w, float)
    R = ret[["S", "B", "G", "C"]].to_numpy().copy()
    if gold is not None:
        R[:, 2] = gold
    R[:, 2] = R[:, 2] - fee / 252
    grow = 1 + R
    # 起点建仓（从现金）
    hold = np.array([0, 0, 0, 1.0])
    tgt = w * hold.sum()
    V = hold.sum() - (k * np.abs(tgt - hold)).sum()
    hold = w * V
    vals = np.empty(n)
    # 期段：调仓日（不含最后一天）把下一天开始的期段分开
    cut = np.flatnonzero(reb[:-1])  # 在第 cut 天收盘调仓
    starts = np.concatenate([[0], cut + 1])
    ends = np.concatenate([cut + 1, [n]])
    for a, b in zip(starts, ends):
        cp = np.cumprod(grow[a:b], axis=0)
        path = cp * hold
        vals[a:b] = path.sum(1)
        hold = path[-1]
        if b < n:
            V0 = hold.sum()
            tgt = w * V0
            V1 = V0 - (k * np.abs(tgt - hold)).sum()
            hold = w * V1
            vals[b - 1] = V1
    nav = pd.Series(vals, index=dates)
    return nav.div(nav.shift(1).fillna(1.0)) - 1


def stats(r, a=None, b=None):
    x = r.loc[a:b]
    nav = (1 + x).cumprod()
    dd = (nav / np.maximum.accumulate(np.concatenate([[1.0], nav.values]))[1:] - 1).min()
    dd = min(dd, 0.0)
    start = dates[dates.get_loc(x.index[0]) - 1] if dates.get_loc(x.index[0]) > 0 else cal[0]
    D = (x.index[-1] - start).days
    ann = nav.iloc[-1] ** (365.25 / D) - 1
    ex = x - ret["C"].loc[x.index]
    return {"ann": float(ann), "mdd": float(dd), "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(252))}


W = {"B": (.7, .3, 0, 0), "C1": (.6, .25, .15, 0), "K1": (.6, .4, 0, 0), "C2": (.25, .25, .25, .25), "K2": (.25, .5, 0, .25)}
R = {k: run(v) for k, v in W.items()}
R["H"] = ret["S"]

out = {"main": {k: stats(v) for k, v in R.items()}}
win = {"H1": ("2005-01-04", "2015-12-31"), "H2": ("2016-01-04", "2026-11-27"), "R6": ("2015-01-05", None),
       "2020": ("2020-01-02", None), "2023": ("2023-01-03", None), "EX24": (None, "2023-12-29"), "EX24_H2": ("2016-01-04", "2023-12-29")}
out["win"] = {wn: {k: stats(R[k], *ab) for k in ("B", "C1", "K1", "C2", "K2")} for wn, ab in win.items()}

R_mid = {k: run(W[k], reb=is_mid) for k in ("B", "C1", "C2")}
R_2x = {k: run(W[k], k=K_BASE * 2, fee=FEE * 2) for k in ("B", "C1", "C2")}
out["R2"] = {k: stats(v) for k, v in R_mid.items()}
out["R5"] = {k: stats(v) for k, v in R_2x.items()}


def mdd_only(r):
    nav = np.cumprod(1 + np.asarray(r))
    pk = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    return float(min((nav / pk - 1).min(), 0.0))


g_raw = ret["G"].to_numpy()
shifts = list(range(252, n - 252 + 1, 21))
out["R3"] = {}
for c in ("C1", "C2"):
    base = mdd_only(R[c])
    dist = np.array([mdd_only(run(W[c], gold=np.roll(g_raw, -s))) for s in shifts])
    out["R3"][c] = {"p": float((1 + (dist >= base).sum()) / (len(dist) + 1)), "K": len(dist)}

# R4：H 危机段
hn = np.concatenate([[1.0], np.cumprod(1 + ret["S"].to_numpy())])
segs = []
pk = tr = 0
for i in range(1, len(hn)):
    if hn[i] >= hn[pk]:
        if hn[tr] / hn[pk] - 1 <= -0.2:
            segs.append((pk, tr))
        pk = tr = i
    elif hn[i] < hn[tr]:
        tr = i
if tr != pk and hn[tr] / hn[pk] - 1 <= -0.2:
    segs.append((pk, tr))
out["R4"] = {}
for c in ("C1", "C2"):
    rc, rb = R[c].to_numpy(), R["B"].to_numpy()
    con = [np.log(np.prod(1 + rc[p:t])) - np.log(np.prod(1 + rb[p:t])) for p, t in segs]
    p, t = segs[int(np.argmax(con))]
    mask = np.ones(n, bool)
    mask[p:t] = False  # 收益日 p+1..t 对应数组下标 p..t-1
    out["R4"][c] = {"peak": str(cal[p].date()), "trough": str(cal[t].date()), "mdd_diff": mdd_only(rc[mask]) - mdd_only(rb[mask])}

# 大跌月份
me_idx = cal[np.concatenate([[True], is_me])]
hm, gm, bm = h.loc[me_idx].pct_change().dropna(), au.loc[me_idx].pct_change().dropna(), bond.loc[me_idx].pct_change().dropna()
out["down_months"] = {}
for lab, mask in (("le_-5", hm <= -0.05), ("le_-10", hm <= -0.10), ("all", hm == hm)):
    out["down_months"][lab] = {"n": int(mask.sum()), "GOLD": float(gm[mask].mean()), "BOND": float(bm[mask].mean()), "gold_pos": float((gm[mask] > 0).mean())}
out["corr_gold_H"] = float(np.corrcoef(gm.values, hm.values)[0, 1])

(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))

# ---------- 与主实现比对 ----------
main = json.loads((HERE / "results.json").read_text())
pairs = []
for k in ("H", "B", "K1", "C1", "K2", "C2"):
    for f in ("ann", "mdd", "sharpe"):
        pairs.append((f"main.{k}.{f}", main["main"][k][f], out["main"][k][f]))
for c in ("C1", "C2"):
    g = main["gates"][c]
    for j, wn in enumerate(("H1", "H2")):
        pairs.append((f"{c}.R1.{wn}.mdd", g["R1_halves"][j]["mdd_diff"], out["win"][wn][c]["mdd"] - out["win"][wn]["B"]["mdd"]))
        pairs.append((f"{c}.R1.{wn}.ann", g["R1_halves"][j]["ann_diff"], out["win"][wn][c]["ann"] - out["win"][wn]["B"]["ann"]))
    pairs.append((f"{c}.R6.mdd", g["R6_mdd_diff"], out["win"]["R6"][c]["mdd"] - out["win"]["R6"]["B"]["mdd"]))
    pairs.append((f"{c}.R6.ann", g["R6_ann_diff"], out["win"]["R6"][c]["ann"] - out["win"]["R6"]["B"]["ann"]))
    for tag in ("R2", "R5"):
        pairs.append((f"{c}.{tag}.mdd", g[f"{tag}_mdd_diff"], out[tag][c]["mdd"] - out[tag]["B"]["mdd"]))
        pairs.append((f"{c}.{tag}.ann", g[f"{tag}_ann_diff"], out[tag][c]["ann"] - out[tag]["B"]["ann"]))
    pairs.append((f"{c}.R4.mdd", g["R4_mdd_diff"], out["R4"][c]["mdd_diff"]))
    for wn, key in (("2020", "2020起"), ("2023", "2023起")):
        pairs.append((f"{c}.{wn}.ann", main["windows"][key][c]["ann"], out["win"][wn][c]["ann"]))
        pairs.append((f"{c}.{wn}.mdd", main["windows"][key][c]["mdd"], out["win"][wn][c]["mdd"]))
    eg = main["ex2024"]["gates"][c]
    ki = "K1" if c == "C1" else "K2"
    pairs.append((f"{c}.ex24.D1", eg["D1_mdd_diff"], out["win"]["EX24"][c]["mdd"] - out["win"]["EX24"]["B"]["mdd"]))
    pairs.append((f"{c}.ex24.D2", eg["D2_ann_diff"], out["win"]["EX24"][c]["ann"] - out["win"]["EX24"]["B"]["ann"]))
    pairs.append((f"{c}.ex24.D3", eg["D3_ann_vs_K"], out["win"]["EX24"][c]["ann"] - out["win"]["EX24"][ki]["ann"]))
    pairs.append((f"{c}.ex24.H2.ann", eg["R1_halves"][1]["ann_diff"], out["win"]["EX24_H2"][c]["ann"] - out["win"]["EX24_H2"]["B"]["ann"]))
for lab in ("le_-5", "le_-10", "all"):
    for f in ("GOLD", "BOND", "gold_pos"):
        pairs.append((f"down.{lab}.{f}", main["down_months"][lab][f], out["down_months"][lab][f]))
pairs.append(("corr.gold_H", main["corr"]["全期"]["gold_H"], out["corr_gold_H"]))

maxrel, bad = 0.0, []
for name, a, b in pairs:
    rel = abs(a - b) / max(1e-12, abs(a)) if abs(a) > 1e-9 else abs(a - b)
    maxrel = max(maxrel, rel)
    if rel > 1e-9:
        bad.append((name, a, b))
p_same = all(main["gates"][c]["R3_p"] == out["R3"][c]["p"] and main["gates"][c]["R3_K"] == out["R3"][c]["K"] for c in ("C1", "C2"))
r4_same = all(main["gates"][c]["R4_removed"]["peak"] == out["R4"][c]["peak"] and main["gates"][c]["R4_removed"]["trough"] == out["R4"][c]["trough"] for c in ("C1", "C2"))
summary = {"n_compared": len(pairs), "max_rel_diff": maxrel, "mismatches": bad, "R3_p_identical": p_same, "R4_segment_identical": r4_same,
           "ok": (not bad) and p_same and r4_same}
out["comparison"] = summary
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps(summary, ensure_ascii=False, indent=1))
print("R3", out["R3"], "main", {c: main["gates"][c]["R3_p"] for c in ("C1", "C2")})
