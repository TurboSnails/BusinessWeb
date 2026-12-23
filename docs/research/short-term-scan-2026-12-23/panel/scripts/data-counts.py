"""最小报价单位与滑点对比；候选信号年均个数。只数个数与价格档位，不算任何收益。锁箱前。"""
import sys, glob, os
from pathlib import Path
import numpy as np, pandas as pd, pyarrow.parquet as pq
ROOT = Path.cwd()
sys.path[:0] = [str(ROOT / "docs/research/short-term-theme-2026-12-23"), str(ROOT / "research-py")]
from engine import Engine
E = Engine("all"); P = E.P; d = P.days
assert d[-1] < pd.Timestamp("2023-11-01")
el = P.elig & (d >= "2010-01-01")[:, None]
half = 0.005 / P.open
for n, m in {"小": (P.size_q == 1) | (P.size_q == 2), "中": P.size_q == 3, "大": P.size_q >= 4, "全": el}.items():
    mm = el & m & np.isfinite(half)
    print(n, "半个价位中位bp", round(1e4 * np.median(half[mm]), 1), "半价位>引擎单边滑点的股日%", round(100 * (half[mm] > E.slip[mm]).mean(), 1),
          "开盘价<5元%", round(100 * (P.open[mm] < 5).mean(), 1))

lu = P.close_limit_up
first = el & lu.copy(); first[1:] &= ~lu[:-1]
yr = d.year
def per_year(mask, a):
    s = pd.Series(mask.sum(1), index=d); s = s[s.index >= a]
    return s.groupby(s.index.year).sum()
f = per_year(first, "2010-01-01")
print("首板(合格池)年均", int(f[f.index < 2023].mean()), "2018-2022年均", int(f.loc[2018:2022].mean()), f.to_dict())

# 有转债的正股首板：上市日起至多 6 年（拿不到逐只摘牌日，为上限）
import akshare as ak
cb = ak.bond_cb_list_em()
print(cb.columns.tolist())
cb = cb[["正股代码", "上市时间"]].dropna()
have = np.zeros_like(lu)
for code, ls in cb.itertuples(index=False):
    j = E.col.get(str(code))
    if j is None: continue
    a = pd.Timestamp(ls); have[:, j] |= (d >= a) & (d < a + pd.DateOffset(years=6))
g = per_year(first & have, "2018-01-01")
print("有转债正股首板(上限)", g.to_dict())
print("有转债股票数/日(上限) 年均", {int(y): int(v) for y, v in pd.Series(have.sum(1), index=d)[d >= "2018-01-01"].groupby(yr[d >= "2018-01-01"]).mean().items()})

# min5：首板里 10:00 前首次触及涨停价、且首次触及后每根 5 分钟收盘都在涨停价的个数
cnt = {}; tot = {}
for fp in glob.glob("research-py/factor-data/cn/min5/*.parquet"):
    j = E.col.get(os.path.basename(fp)[:6])
    if j is None: continue
    days_j = np.where(first[:, j] & (d >= "2020-01-01"))[0]
    if not len(days_j): continue
    x = pq.read_table(fp, columns=["date", "bar", "high", "close"]).to_pandas()
    x["date"] = pd.to_datetime(x["date"]); x = x[x.date < "2023-11-01"]
    gb = dict(tuple(x.groupby("date")))
    for i in days_j:
        b = gb.get(d[i])
        if b is None: continue
        y = d[i].year; tot[y] = tot.get(y, 0) + 1
        up = E.up[i, j] - 0.0049
        hit = b[b.high >= up]
        if len(hit) and hit.bar.iloc[0] <= 600 and (b[b.bar > hit.bar.iloc[0] - 1].close >= up).all():
            cnt[y] = cnt.get(y, 0) + 1
print("min5 覆盖内首板", dict(sorted(tot.items())), "其中10:00前封住不开", dict(sorted(cnt.items())))
