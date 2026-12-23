"""R2 用：数最终规则的信号个数。只用买入时已知的量，不读买入之后的价格。数据止于锁箱前。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-r2-count.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

R = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(R / "short-term-theme-2026-12-23"), str(R / "short-term-scan-2026-12-23"), str(R.parents[1] / "research-py")]
import engine  # noqa: E402
from factorlab import store  # noqa: E402

CUT = store.lockbox_start("cn")
f = pd.read_parquet(store.market_dir("cn") / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<", CUT)])
f["report_period"], f["announce_date"], f["avail_date"] = (pd.to_datetime(f[k]) for k in ("report_period", "announce_date", "avail_date"))
print("公告日 → avail_date 的自然日差（分位 10/50/90）", (f.avail_date - f.announce_date).dt.days.quantile([.1, .5, .9]).tolist(),
      "；两者同一天的占", f"{(f.avail_date == f.announce_date).mean():.1%}")
f = f[f.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
f["y"], f["q"] = f.report_period.dt.year, f.report_period.dt.quarter
at = lambda s, dy, dq: s.reindex(pd.MultiIndex.from_arrays([f.code, f.y + dy, f.q + dq])).to_numpy()
cum = f.set_index(["code", "y", "q"]).value
f["single"] = np.where(f.q == 1, f.value, f.value - at(cum, 0, -1))
f["diff"] = f.single - at(f.set_index(["code", "y", "q"]).single, -1, 0)
f["sue"] = f["diff"] / f.groupby("code")["diff"].transform(lambda s: s.rolling(8, min_periods=6).std())
ev = f[(f.sue > 1) & (f.announce_date >= "2010-01-01")]

for part in ("explore", "validate"):
    E = engine.Engine(part)
    P, col = E.P, E.P.col
    lu, T = P.close_limit_up, len(E.days)
    with np.errstate(invalid="ignore", divide="ignore"):
        gap = np.vstack([np.full((1, lu.shape[1]), np.nan), E.o[1:] / E.close_ff[:-1] - 1])      # 当天开盘对前收
        body = E.P.close_adj >= E.o
    x = ev[ev.code.isin(col)]
    j = x.code.map(col).to_numpy(int)
    for name, when in (("用公告日（真正的反应日）", x.announce_date), ("用 avail_date（文献稿写法）", x.avail_date)):
        i = E.days.searchsorted(pd.DatetimeIndex(when))
        k = (i < E.last - 40)
        a, b = i[k], j[k]
        m = P.elig[a, b] & (gap[a, b] >= .02) & body[a, b] & ~(P.open[a, b] >= E.up[a, b] - .0049)
        d = E.days[a[m]]
        print(f"{part} 文献 1，{name}：{m.sum()} 笔、{d.nunique()} 天，2017 前 / 后 {d[d < '2017'].nunique()} / {d[d >= '2017'].nunique()} 天")
    prev = np.vstack([np.zeros((1, lu.shape[1]), bool), lu[:-1]])
    g1 = np.vstack([gap[1:], np.full((1, lu.shape[1]), np.nan)])
    s = ((E.days >= "2010-01-01") & (np.arange(T) < E.last - 26))[:, None]
    fb = lu & ~prev & (P.open < E.up - .0049) & P.elig & s
    for name, m in (("低开≥2%", fb & (g1 <= -.02)), ("低开≥2% 且开在跌停", fb & (g1 <= -.02) & np.vstack([P.open[1:] <= E.dn[1:] + .0049, np.zeros((1, lu.shape[1]), bool)])),
                    ("低开≥2% 且低于 −7%", fb & (g1 <= -.07))):
        a, b = np.where(m)
        d = E.days[a]
        n = pd.Series(1, d).groupby(level=0).sum()
        print(f"{part} T1，{name}：{len(a)} 笔、{len(n)} 天，2017 前 / 后 {(n.index < '2017').sum()} / {(n.index >= '2017').sum()} 天，最挤 10 天占 {n.nlargest(10).sum() / max(len(a), 1):.0%}，2015 年占 {(d.year == 2015).mean():.0%}")
