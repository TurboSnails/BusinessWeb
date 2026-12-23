"""trader-R2：去掉挂单控制不了的下限后重数，查入场资格与第二对照够不够用。
只用买入时已知的量（最晚到买入日开盘价），不算任何买入之后的价格或收益；数据止于 2023-10-31。"""
import contextlib, io, runpy, sys
from pathlib import Path
import numpy as np, pandas as pd
H = Path(__file__).parent
with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path(str(H / "trader-R1-count.py"))
el, D, gap, fb, yin, q, ret, expl, s0, LU, LD, zb, tch, opn, near, to, codes, up, op, amt = (g[k] for k in
    "el D gap fb yin q ret expl s0 LU LD zb tch opn near to codes up op amt".split())
fin, cf, hi = g["fin"], g["cf"], g["hi"]
post = np.asarray(D >= "2017-01-01")
def row(name, m):
    m = m & el & s0[:, None]; e = m & expl; d, de = m.any(1), e.any(1)
    a, b = int((de & ~post).sum()), int((de & post).sum())
    ok = de.sum() >= 250 and a >= 80 and b >= 80
    y15 = np.asarray(D.year == 2015)
    print(f"{name:40s} 全部 {m.sum():6d} 笔 {d.sum():5d} 天（前 {int((d&~post).sum())} 后 {int((d&post).sum())}）| 探索 {e.sum():6d} 笔 {de.sum():5d} 天（前 {a} 后 {b}）2015 占 {m[y15].sum()/m.sum():.0%} {'合格' if ok else '不合格'}")
    return m
t1 = row("T1 首板次日低开≥2%，无下限", fb & (gap <= -.02))
row("T2 首阴次日低开≥2%，无下限", yin & (gap <= -.02))
row("T7 首板后缩量回调", q)
row("T6 炸板次日高开≥2%（含涨停开）", zb & (gap >= .02))
row("T8 核心票回踩10日线缩量", tch & (to <= pd.DataFrame(to).rolling(20).mean().to_numpy()))
row("T5 个股连续跌停≥2后开板", opn & ~near[:, None])
i, j = np.where(t1)
print("T1 低开分布（买入前已知）：", {k: f"{v:.0%}" for k, v in pd.Series(pd.cut(gap[i, j], [-1, -.095, -.07, -.05, -.03, -.0199])).value_counts(normalize=True).sort_index().items()})
nb = (fb & el & s0[:, None]).sum(1)[s0]; nf = t1.sum(1)[s0]
print(f"每天首板中位 {np.median(nb):.0f} 只，其中低开≥2% 的平均 {nf.mean():.1f} 只，占 {nf.sum()/nb.sum():.1%}")
r5 = cf / g["sh"](cf, 5) - 1; r20 = cf / g["sh"](cf, 20) - 1
rk = lambda x: pd.DataFrame(np.where(el, x, np.nan)).rank(axis=1, pct=True).to_numpy()
R5, R20 = rk(r5), rk(r20)
print(f"T1 信号日 5 日涨幅在合格池的分位中位 {np.median(R5[i, j]):.0%}，落在最低 20% 的 {np.mean(R5[i, j] <= .2):.1%}；20 日分位中位 {np.nanmedian(R20[i, j]):.0%}，最低 20% 的 {np.mean(R20[i, j] <= .2):.1%}")
touch = fin & (hi >= up - .0049) & (up > 0)
pools = {"甲 同日未封板、低开幅度±1点": el & ~LU, "乙 同上且当日涨≥5%、没碰过涨停": el & ~touch & (ret >= .05), "丙 同上改为当日涨≥5%、含炸板": el & ~LU & (ret >= .05)}
for nm, p in pools.items():
    n = np.array([(p[a] & (np.abs(gap[a] - gap[a, b]) <= .01)).sum() for a, b in zip(i, j)])
    print(f"T1 对照 {nm}：每笔可用中位 {np.median(n):.0f} 只；≥5 只的占 {np.mean(n >= 5):.0%}，≥10 只 {np.mean(n >= 10):.0%}，≥20 只 {np.mean(n >= 20):.0%}")
n = np.array([(pools["乙 同上且当日涨≥5%、没碰过涨停"][a] & (gap[a] <= -.02)).sum() for a in i]); print(f"   乙放宽为只要低开≥2%：中位 {np.median(n):.0f}，≥3 只 {np.mean(n >= 3):.0%}，≥5 只 {np.mean(n >= 5):.0%}")
n8 = (el & ~LU & (ret >= .08)).sum(1)[s0]; n9 = (el & LU).sum(1)[s0]
print(f"主对照找近邻：每天涨≥8% 但没封板的中位 {np.median(n8):.0f} 只，封板的中位 {np.median(n9):.0f} 只")
adv = pd.DataFrame(amt).rolling(20, min_periods=10).median().to_numpy()
b = el & (adv >= 2e8) & (ret < 0) & ~LD & s0[:, None]; sh_ = np.char.startswith(np.asarray(codes, str), "6"); old = np.asarray(D < "2018-08-20")
print(f"B 收跌大票：{b.sum()} 笔 {b.any(1).sum()} 天；沪市且 2018-08-20 前（收盘价不是竞价价）占 {(b & sh_[None, :] & old[:, None]).sum()/b.sum():.0%}")
