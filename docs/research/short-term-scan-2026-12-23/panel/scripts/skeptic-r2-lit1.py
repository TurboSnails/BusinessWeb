"""R2 用：文献候选 1（公告日口径、干净首版）剔除当天封涨停后的个数，和两个对照的候选只数。只用 t 日收盘前已知的量。数据止于锁箱前。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-r2-lit1.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

R = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(R / "short-term-theme-2026-12-23"), str(R / "short-term-scan-2026-12-23"), str(R.parents[1] / "research-py")]
import engine  # noqa: E402
from factorlab import store  # noqa: E402
from nnctrl import FEATS, NNControl  # noqa: E402

CUT = store.lockbox_start("cn")
a0 = pd.read_parquet(store.market_dir("cn") / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<", CUT)])
for k in ("report_period", "announce_date", "avail_date"):
    a0[k] = pd.to_datetime(a0[k])
f = a0[a0.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
f["y"], f["q"] = f.report_period.dt.year, f.report_period.dt.quarter
at = lambda s, dy, dq: s.reindex(pd.MultiIndex.from_arrays([f.code, f.y + dy, f.q + dq])).to_numpy()
f["single"] = np.where(f.q == 1, f.value, f.value - at(f.set_index(["code", "y", "q"]).value, 0, -1))
f["diff"] = f.single - at(f.set_index(["code", "y", "q"]).single, -1, 0)
f["sue"] = f["diff"] / f.groupby("code")["diff"].transform(lambda s: s.rolling(8, min_periods=6).std())
clean = ~f.is_restated.astype(bool) & (f.doc_type.astype(str) == "periodic") & (f.announce_rule.astype(str) != "statutory_deadline")
ev = f[clean & (f.sue > 1) & (f.announce_date >= "2010-01-01")]

E = engine.Engine("explore")
P, col = E.P, E.P.col
lu, (T, N) = P.close_limit_up, E.o.shape


def mark(x):
    m = np.zeros((T, N), bool)
    x = x[x.code.isin(col)]
    i = E.days.searchsorted(pd.DatetimeIndex(x.announce_date))
    k = i < T
    m[i[k], x.code.map(col).to_numpy(int)[k]] = True
    return m


prev = np.vstack([np.full((1, N), np.nan), E.close_ff[:-1]])
with np.errstate(invalid="ignore", divide="ignore"):
    jump = (E.o / prev - 1 >= .02) & (P.close_adj >= E.o)
ann = mark(a0)
quiet = ~ann & ~np.vstack([np.zeros((1, N), bool), ann[:-1]])
base = mark(ev) & P.elig & jump & ~(P.open >= E.up - .0049) & (np.arange(T) < E.last - 40)[:, None]
for name, m in (("原写法（只剔一字）", base), ("其中当天封涨停", base & lu), ("剔除封涨停", base & ~lu)):
    d = E.days[np.where(m)[0]]
    print(f"{name}：{m.sum()} 笔、{d.nunique()} 天，2017 前 / 后 {d[d < '2017'].nunique()} / {d[d >= '2017'].nunique()}")
t, j = np.where(base & ~lu)
K = NNControl(E)
with np.errstate(invalid="ignore", divide="ignore"):
    K.X["jump"], K.X["body"] = E.o / prev - 1, P.close_adj / E.o - 1         # 跳空、日内涨幅当特征，不当硬条件
print(f"两天内无公告、没封涨停的合格股，每个信号日中位 {np.median((P.elig & ~lu & quiet)[np.unique(t)].sum(1)):.0f} 只")
F7 = ("size", "r5", "r20", "tov", "jump", "body")                            # r1 约等于跳空加日内涨幅，去掉以免共线
for name, cand, fit, feats in (("主对照：当天没封涨停的", ~lu, ~lu, FEATS), ("第二对照：同样跳空收阳、没封涨停、两天内无财报公告", ~lu & jump & quiet, ~lu & quiet, FEATS), ("第二对照改：两天内无财报公告、没封涨停，跳空和日内涨幅当特征", ~lu & quiet, ~lu & quiet, F7)):
    n, dist = np.zeros(len(t)), np.full(len(t), np.nan)
    for d, pos, g in K.weights(t, j, feats=feats, cand=cand, fit=fit):
        for a, c, w, raw, ds, q in g:
            n[pos[a]], dist[pos[a]] = q, ds
    k = n > 0
    print(f"{name}：{k.sum()} / {len(t)} 笔、{len(np.unique(t[k]))} / {len(np.unique(t))} 天有对照；可当近邻的只数中位 {np.median(n[k]):.0f}；平均距离 {np.nanmean(dist):.1f}")
