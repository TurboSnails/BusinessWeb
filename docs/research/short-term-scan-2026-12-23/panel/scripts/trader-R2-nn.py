"""trader-R2：检查 nnctrl.py 用在 T1 上时，近邻是谁、第二对照的候选够不够。只取权重与特征，不读任何收益。"""
import sys
from pathlib import Path
import numpy as np, pandas as pd
R = Path(__file__).resolve().parents[2]; ROOT = R.parents[2]
sys.path[:0] = [str(R), str(R.parent / "short-term-theme-2026-12-23"), str(ROOT / "research-py")]
import engine, nnctrl
E = engine.Engine("all"); P = E.P; D = E.days; assert D[-1] < pd.Timestamp("2023-11-01")
LU = P.close_limit_up & P.elig; T, N = LU.shape
prev = np.vstack([np.zeros((1, N), bool), P.close_limit_up[:-1]])
one = P.open >= E.up - .0049                                    # 近似：开盘即涨停的不算换手首板
gap = np.full((T, N), np.nan); gap[:-1] = E.o[1:] / E.close_ff[:-1] - 1
fb = LU & ~prev & ~one; s0 = np.asarray(D >= "2010-01-01")[:, None]
t, j = np.where(fb & (gap <= -.02) & s0)
C = nnctrl.NNControl(E)
cand = ~P.close_limit_up & (gap <= -.02)
n2 = np.array([(P.elig[a] & cand[a] & (C.band[a] == C.band[a, b])).sum() for a, b in zip(t, j)])
crash = pd.Series(np.nanmean(np.where(P.elig, C.X["r1"], np.nan), 1))
print(f"T1（近似口径）{len(t)} 笔；第二对照候选（同制度、没涨停、低开≥2%）中位 {np.median(n2):.0f} 只；≥100 只的笔占 {np.mean(n2 >= 100):.0%}，≥30 只 {np.mean(n2 >= 30):.0%}，≥20 只 {np.mean(n2 >= 20):.0%}")
dd = pd.DataFrame({"t": t, "ok": n2 >= 100}).groupby("t").ok.any()
print(f"   min_pool=100 时有对照的信号日 {dd.sum()} / {len(dd)}；2017 前 {dd[D[dd.index] < '2017'].sum()}，之后 {dd[D[dd.index] >= '2017'].sum()}")
rng = np.random.default_rng(1); ds = np.sort(rng.choice(np.unique(t), 500, replace=False)); k = np.isin(t, ds)
for gapon in (False, True):
    lu, r1, g, dist = [], [], [], []
    for d, pos, groups in C.weights(t[k], j[k], gap=gapon):
        for at, c, w, raw, ds_ in groups:
            for a in range(len(at)):
                nb = c[raw[a] > 0]; lu.append(P.close_limit_up[d, nb].mean()); r1.append(C.X["r1"][d, nb].mean()); g.append(np.nanmean(gap[d, nb])); dist.append(ds_[a])
    print(f"主对照 gap={gapon}：抽 500 天 {len(lu)} 笔；最近 20 只里当天也涨停的平均 {np.mean(lu):.0%}，过半是涨停股的笔占 {np.mean(np.array(lu) > .5):.0%}；近邻当日涨幅均值 {np.mean(r1):.1%}（信号股约 {np.mean(C.X['r1'][t, j]):.1%}），近邻次日开盘涨跌均值 {np.mean(g):.1%}（信号股 {np.mean(gap[t, j]):.1%}），平均距离 {np.mean(dist):.2f}")
