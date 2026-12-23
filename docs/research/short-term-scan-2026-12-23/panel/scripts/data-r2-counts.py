"""R2：只数信号日 / 笔数，算成本与能否买进。不读买入日之后的价格，不算收益。全部 < 2023-11-01。"""
import gzip, json, math, contextlib, io
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path.cwd()
S = ROOT / "docs/research/short-term-scan-2026-12-23/panel/scripts"
g = {"__file__": str(S / "trader-R1-count.py"), "__name__": "t"}
with contextlib.redirect_stdout(io.StringIO()):
    exec(compile((S / "trader-R1-count.py").read_text(), "trader-R1-count.py", "exec"), g)   # 复用实战派的信号定义
from engine import Engine
E = Engine("all"); P = E.P
D, codes, el, s0 = g["D"], g["codes"], g["el"], g["s0"]
ti, ji = P.days.get_indexer(D), P.codes.get_indexer(codes)
assert (ti >= 0).all() and (ji >= 0).all() and D[-1] < pd.Timestamp("2023-11-01")

print("== T1/T2/T7/B：往返成本与 t+1 开盘买不进")
fb, gap, yin, q, ret, LD = g["fb"], g["gap"], g["yin"], g["q"], g["ret"], g["LD"]
adv = P.adv[np.ix_(ti, ji)]
sig = {"T1": fb & (gap <= -.02) & (gap > -.07), "T2": yin & (gap <= -.02), "T7": q,
       "B": (ret < 0) & (adv >= 2e8) & ~LD}
for n, m in sig.items():
    i, j = np.where(m & el & s0[:, None])
    k = i < len(D) - 2; i, j = i[k], j[k]
    a, b, c = ti[i] + 1, np.minimum(ti[i] + 2, len(P.days) - 1), ji[j]
    out = {}
    for mult in (.5, 1, 2):
        cost = 1 - (1 - E.rs[b] - mult * E.slip[b, c]) / (1 + E.rb[a] + mult * E.slip[a, c])
        out[mult] = (round(1e4 * cost.mean(), 1), round(1e4 * pd.Series(cost).groupby(i).mean().mean(), 1))
    nobuy = ~E.buy[a, c]
    print(n, "笔", len(i), "天", len(np.unique(i)), "成本bp(按笔,按日) 0.5x/1x/2x", out, "买不进% 按笔", round(100 * nobuy.mean(), 2),
          "按日", round(100 * pd.Series(nobuy).groupby(i).mean().mean(), 2))

print("== 转债")
s = json.load(gzip.open("docs/research/cbond-double-low-2026-11-30/inputs.json.gz"))
nt = json.load(open("docs/research/full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"))["data"]
dates = pd.DatetimeIndex(s["dates"]); T = int(dates.searchsorted(pd.Timestamp("2023-11-01"))); dates = dates[:T]
info = {r["SECURITY_CODE"]: r for r in s["cb_list"]}
bonds = [c for c in s["cb_daily_cols"] if not c.startswith("404")]
B = len(bonds); px = np.full((T, B), np.nan); prem = px.copy()
for k, c in enumerate(bonds):
    x = s["cb_daily_cols"][c]; pos = np.cumsum(np.array(x["d"], int)); keep = pos < T
    for key, sc, arr in (("c", 1000, px), ("r", 100, prem)):
        acc, prev = [], 0
        for v in x[key]:
            if v is None: acc.append(np.nan); continue
            prev += v; acc.append(prev / sc)
        arr[pos[keep], k] = np.array(acc)[keep]
    ls = info[c]["LISTING_DATE"]
    lp = dates.searchsorted(pd.Timestamp(ls[:10])) if ls else T
    px[:lp, k] = np.nan
listed = np.cumsum(np.isfinite(px), axis=0)
df = pd.DataFrame(px)
moved = (df.diff().abs() > 0).rolling(6, min_periods=1).max().to_numpy() > 0      # 连续 6 日不变视为停牌 / 已停止交易
redeem = np.zeros((T, B), bool)
for k, c in enumerate(bonds):
    if c in nt and nt[c][0]: redeem[:, k] = dates >= pd.Timestamp(nt[c][0])
ok = np.isfinite(px) & np.isfinite(prem) & moved & ~redeem

# 怀疑派 C：每周最后交易日
wk = pd.Series(np.arange(T), index=dates).groupby(dates.to_period("W")).last().to_numpy()
rows = []
for t in wk:
    if dates[t] < pd.Timestamp("2018-01-01") or t + 6 >= T: continue
    n = int((ok[t] & (listed[t] >= 60) & (px[t] >= 90)).sum())
    rows.append((dates[t].year, n, min(max(math.ceil(.1 * n), 10), 20) if n >= 10 else 0))
w = pd.DataFrame(rows, columns=["y", "elig", "n"])
print("怀疑派C 信号日", int((w.n > 0).sum()), "笔", int(w.n.sum()), "按年", w.groupby("y").agg(days=("n", lambda v: int((v > 0).sum())), trades=("n", "sum"), elig=("elig", "median")).astype(int).to_dict("index"))

# data-C1：正股首板、转债滞后
sd = D.get_indexer(dates); cj = {c: k for k, c in enumerate(codes)}
res = {k: [] for k in ("首板且转债在市", "+滞后", "+滞后+溢价<30")}
for k, c in enumerate(bonds):
    j = cj.get(str(info[c]["CONVERT_STOCK_CODE"]))
    if j is None: continue
    for t in range(1, T):
        u = sd[t]
        if u < 0 or dates[t] < pd.Timestamp("2018-01-01") or not (ok[t, k] and listed[t, k] >= 5 and np.isfinite(px[t - 1, k]) and fb[u, j]): continue
        key = (t, c); res["首板且转债在市"].append(key)
        if px[t, k] / px[t - 1, k] - 1 < .5 * ret[u, j]:
            res["+滞后"].append(key)
            if prem[t, k] < 30: res["+滞后+溢价<30"].append(key)
for n, v in res.items():
    t = np.array([a for a, _ in v]); y = pd.Series(dates[t].year)
    print(n, "笔", len(v), "信号日", len(set(t)), "按年笔", y.value_counts().sort_index().to_dict(), "按年日", pd.Series(dates[sorted(set(t))].year).value_counts().sort_index().to_dict())

# 价差：Abdi–Ranaldo 与 Corwin–Schultz，24 只抽样（同 data-r2-cb-sample.py 的种子），2022-01 至 2023-10
import random, time, akshare as ak
live = [r for r in s["cb_list"] if r["LISTING_DATE"] and r["LISTING_DATE"][:10] <= "2022-12-30" and (not r["DELIST_DATE"] or r["DELIST_DATE"][:10] > "2022-12-30")]
random.seed(20261223); est = []
for r in random.sample(live, 24):
    c = r["SECURITY_CODE"]
    x = ak.bond_cb_daily_sina(symbol=("sh" if c.startswith("11") else "sz") + c)
    x = x[(x.date.astype(str) >= "2022-08-01") & (x.date.astype(str) < "2023-11-01") & (x.volume > 0)]
    h, l, cl = np.log(x.high.to_numpy(float)), np.log(x.low.to_numpy(float)), np.log(x.close.to_numpy(float))
    eta = (h + l) / 2
    ar = 4 * np.mean((cl[:-1] - eta[:-1]) * (cl[:-1] - eta[1:]))
    beta = (h[:-1] - l[:-1]) ** 2 + (h[1:] - l[1:]) ** 2
    gm = (np.maximum(h[1:], h[:-1]) - np.minimum(l[1:], l[:-1])) ** 2
    d = 3 - 2 * math.sqrt(2); al = (np.sqrt(2 * beta) - np.sqrt(beta)) / d - np.sqrt(gm / d)
    cs = np.mean(np.maximum(2 * (np.exp(al) - 1) / (1 + np.exp(al)), 0))
    est.append((math.sqrt(max(ar, 0)), cs))
    time.sleep(1)
est = np.array(est) * 1e4
print("全价差bp（中位, 25, 75） AR:", np.percentile(est[:, 0], [50, 25, 75]).round(0), "AR=0 只数", int((est[:, 0] == 0).sum()), "CS:", np.percentile(est[:, 1], [50, 25, 75]).round(0))
