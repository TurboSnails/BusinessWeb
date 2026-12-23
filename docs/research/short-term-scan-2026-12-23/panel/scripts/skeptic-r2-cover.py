"""R2 用：T1 第二对照改后的覆盖率（全部代码）、按年代、近邻只数。只取权重，不读收益。数据止于锁箱前。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-r2-cover.py
"""
import sys
from pathlib import Path

import numpy as np

R = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(R / "short-term-theme-2026-12-23"), str(R / "short-term-scan-2026-12-23"), str(R.parents[1] / "research-py")]
import engine  # noqa: E402
from nnctrl import NNControl  # noqa: E402

E = engine.Engine("all")
P, D, lu = E.P, E.days, E.P.close_limit_up
T, N = lu.shape
prev = np.vstack([np.zeros((1, N), bool), lu[:-1]])
gap = np.full((T, N), np.nan)
with np.errstate(invalid="ignore", divide="ignore"):
    gap[:-1] = E.o[1:] / E.close_ff[:-1] - 1
t, j = np.where(lu & ~prev & (P.open < E.up - .0049) & P.elig & (gap <= -.02) & np.asarray(D >= "2010-01-01")[:, None] & (np.arange(T) < E.last - 26)[:, None])
K = NNControl(E)
mkt = np.nanmedian(np.where(P.elig, gap, np.nan), 1)
for name, cand, fit in (("主对照", None, None), ("第二对照：没涨停且同样低开≥2%", ~lu & (gap <= -.02), ~lu)):
    n = np.zeros(len(t))
    for d, pos, g in K.weights(t, j, gap=True, cand=cand, fit=fit):
        for a, c, w, raw, ds, q in g:
            n[pos[a]] = q
    ok, all_ = np.unique(t[n > 0]), np.unique(t)
    y = lambda x: f"{(D[x] < '2017').sum()} / {(D[x] >= '2017').sum()}"
    miss = np.setdiff1d(all_, ok)
    print(f"{name}：{(n > 0).sum()} / {len(t)} 笔、{len(ok)} / {len(all_)} 天（2017 前 / 后：有对照 {y(ok)}，全部 {y(all_)}）；近邻不足 20 只的笔占 {(n[n > 0] < 40).mean():.0%}；候选中位 {np.median(n[n > 0]):.0f}")
    if len(miss):
        print(f"   没有对照的日子，次日全市场开盘中位 {np.median(mkt[miss]) * 100:+.2f}%；有对照的 {np.median(mkt[ok]) * 100:+.2f}%（买入时已知）")
