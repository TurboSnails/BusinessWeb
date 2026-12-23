"""trader-R1：只数信号个数与覆盖率。不计算任何买入之后的价格或收益。
信号最晚用到「买入日开盘价」（低开 / 高开条件，买入前可知）；买入日收盘及以后一律不读。
运行：research-py/.venv/bin/python <本文件>（cwd 任意）。"""
import pickle, sys
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[5]
sys.path[:0] = [str(ROOT / "research-py"), str(ROOT / "docs/research/short-term-theme-2026-12-23")]
from factorlab.guard import split_codes
import lib, signals
P = lib.panel("all", 0.3)                               # 与 engine.py 同一合格池：上市 120 日、非 ST、成交额、剔最小 30%
z = np.load(signals.CACHE); days = pd.DatetimeIndex(z["days"])
assert days[-1] < pd.Timestamp("2023-11-01")
ci = pd.Index(z["codes"]).get_indexer(P.codes); kc = ci >= 0; ci = ci[kc]; codes = pd.Index(P.codes)[kc]  # 去掉 13 只 2006 年前就没有行情的代码
di = days.get_indexer(P.days)
keep = di >= 0; di = di[keep]                            # 事件面板 2005 起、信号面板 2006 起，取交集
assert kc.sum() > 5400 and P.days[keep][0] < pd.Timestamp("2006-02-01")
g = lambda k: z[k][np.ix_(di, ci)]
op, hi, lo, cl, ca = (g(k).astype(np.float32) for k in ("open", "high", "low", "close", "close_adj"))
to, amt = g("turnover"), g("amount")
one, st = g("limit_up_oneword"), g("is_st")
fin = np.isfinite(ca); LU, LD = g("limit_up") & fin, g("limit_down") & fin
D, el = P.days[keep], P.elig[np.ix_(keep, kc)]; T, N = el.shape
cf = pd.DataFrame(ca).ffill().to_numpy()
prev = np.vstack([np.full((1, N), np.nan), cf[:-1]])     # 复权前收
ret = ca / prev - 1
adj = ca / cl; oa, ha, la = op * adj, hi * adj, lo * adj
with np.errstate(invalid="ignore", divide="ignore"):
    gap = np.vstack([oa[1:] / cf[:-1] - 1, np.full((1, N), np.nan)])   # t+1 开盘相对 t 收盘，买入前可知
def streak(x):
    b = np.zeros((T, N), np.int16)
    for i in range(1, T): b[i] = np.where(~fin[i], b[i-1], np.where(x[i], b[i-1] + 1, 0))
    return b
B, DN = streak(LU), streak(LD); real = np.zeros((T, N), np.int16)      # real = 本轮连板里非一字的板数
for i in range(1, T): real[i] = np.where(~fin[i], real[i-1], np.where(LU[i], real[i-1] + ~one[i], 0))
sh = lambda x, k=1: np.concatenate([np.zeros((k,) + x.shape[1:], x.dtype), x[:len(x) - k]])
B1, R1, DN1 = sh(B), sh(real), sh(DN)
ma = lambda n: pd.DataFrame(ca).rolling(n, min_periods=n).mean().to_numpy()
M5, M10, M20, M60 = ma(5), ma(10), ma(20), ma(60)
hh60 = pd.DataFrame(ha).rolling(60, min_periods=40).max().to_numpy(); ll60 = pd.DataFrame(la).rolling(60, min_periods=40).min().to_numpy()
rp = (ca - ll60) / (hh60 - ll60)
height = np.where(LU & ~st, B, 0).max(1)
expl = np.isin(np.asarray(codes), np.asarray(split_codes(codes, "explore")))
s0 = np.asarray(D >= "2010-01-01")
def rep(name, m, need=True):
    m = m & (el if need else True) & s0[:, None]
    i, j = np.where(m); y = pd.Series(D[i].year).value_counts().sort_index()
    nd = len(np.unique(i)); per = pd.Series(i).value_counts()
    e = expl[j]
    print(f"{name}\n   笔 {len(i)} 天 {nd} 年均 {len(i)/13.8:.0f} 笔 {nd/13.8:.0f} 天 | 探索代码 {e.sum()} 笔 {len(np.unique(i[e]))} 天 | 2017前/后天数 "
          f"{len(np.unique(i[D[i] < '2017']))}/{len(np.unique(i[D[i] >= '2017']))} | 最挤 10 天占 {per.head(10).sum()/max(len(i),1):.0%} | 年 {y.min()}–{y.max()} {y.to_dict()}")
    return m
fb = (B == 1) & LU & ~one
print("总交易日", s0.sum(), "合格池每日中位", np.median(el[s0].sum(1)))
rep("首板（非一字）", fb)
for a, b in ((-.03, -.04), (-.02, -.06), (-.02, -.07)): rep(f"T1 首板次日低开 {a:.0%} 至 {b:.0%}", fb & (gap <= a) & (gap >= b))
t1 = rep("T1* 低开 ≥2% 且未开在跌停附近(>-7%)，60日位置≤0.5", fb & (gap <= -.02) & (gap > -.07) & (rp <= .5))
brk = (B1 >= 3) & (R1 >= 2) & ~LU & fin
top = brk & (B1 >= sh(height)[:, None])
rep("断板日（≥3板、非一字≥2）", brk); rep("  其中断板前是全市场最高板", top)
yin = brk & (ret <= -.03) & ~LD
rep("首阴：断板日收跌≥3%、未封跌停", yin)
rep("T2 首阴 + 次日低开≥2%", yin & (gap <= -.02)); rep("T2 任意 3 板 首阴 + 次日低开≥1%", yin & (gap <= -.01))
rep("T2 首阴 + 次日低开≥2% + 断板前是全市场最高板", yin & top & (gap <= -.02)); rep("T2 首阴 + 次日低开≥2% 且未开在跌停附近(>-8%)", yin & (gap <= -.02) & (gap > -.08))
rep("T2b 断板日封死跌停", brk & LD)
# 龙回头：最近一次 ≥4 板断板后 5–15 日，离峰值收盘回撤 15–35%，量 ≤ 峰值日 1/2，收盘在 MA20 上
last = np.full(N, -999); pk = np.full(N, np.nan); pa = np.full(N, np.nan); lhtt = np.zeros((T, N), bool); done = np.zeros(N, bool)
for i in range(1, T):
    x = (B1[i] >= 4) & (R1[i] >= 2) & ~LU[i] & fin[i]
    last[x] = i; pk[x] = cf[i-1, x]; pa[x] = np.nanmax(np.nan_to_num(to[max(i-3, 0):i+1, :][:, x]), axis=0); done[x] = False
    dd = ca[i] / pk - 1
    y = fin[i] & ~done & (i - last >= 5) & (i - last <= 15) & (dd <= -.15) & (dd >= -.35) & (to[i] <= pa / 2) & (ca[i] >= M20[i]) & ~LU[i] & ~LD[i]
    lhtt[i] = y; done |= y
rep("T3 龙回头（≥4板断板后5–15日，回撤15–35%，换手≤高峰一半，在MA20上，每轮首次）", lhtt)
# 恐慌日
okret = np.where(el, ret, np.nan); mk = np.nanmean(okret, 1); mk5 = pd.Series(mk).rolling(5).sum().to_numpy(); lds = (LD & el).sum(1) / np.maximum(el.sum(1), 1)
for a, b in ((-.03, -.05), (-.04, -.06), (-.03, -.08)):
    p = (mk <= a) & (mk5 <= b); f = p & (pd.Series(p.astype(int)).shift(1).rolling(5, min_periods=1).sum().fillna(0).to_numpy() == 0)
    k = p & s0; print(f"T4 恐慌日：等权跌≥{-a:.0%} 且 5 日累计≤{b:.0%}：{k.sum()} 天，首次 {(f & s0).sum()} 次", pd.Series(D[k].year).value_counts().sort_index().to_dict(), "首次分年", pd.Series(D[f & s0].year).value_counts().sort_index().to_dict(), f"该日跌停占比中位 {np.median(lds[k]):.1%}")
# 连续跌停开板
opn = (DN1 >= 2) & ~LD & fin
rep("T5 连续跌停≥2 后首日未封跌停", opn); rep("T5 连续跌停≥3", (DN1 >= 3) & ~LD & fin)
p = (mk <= -.03); near = pd.Series(p.astype(int)).rolling(5, min_periods=1).sum().to_numpy() > 0
rep("  T5(≥2) 且近5日没有全市场恐慌（个股自己的事）", opn & ~near[:, None])
rep("  T5(≥3) 且近5日没有全市场恐慌", opn & (DN1 >= 3) & ~near[:, None])
# 空仓规则：昨日涨停股今日平均涨跌、昨日 ≥2 板股今日封跌停占比
lu1 = sh(LU & ~st) & fin; prem = np.nanmean(np.where(lu1, ret, np.nan), 1); hb = (B1 >= 2) & sh(~st) & fin; hd = (hb & LD).sum(1) / np.maximum(hb.sum(1), 1)
for nm, k in (("昨日涨停股今日平均≤-2%", prem <= -.02), ("昨日≥2板股≥3只且跌停占比≥20%", (hb.sum(1) >= 3) & (hd >= .2)), ("两者任一", (prem <= -.02) | ((hb.sum(1) >= 3) & (hd >= .2)))):
    k = k & s0; print(f"空仓规则 {nm}：{k.sum()} 天，占 {k.sum()/s0.sum():.0%}", pd.Series(D[k].year).value_counts().sort_index().to_dict())
# 炸板 / 烂板弱转强
from engine import limit_ratio
up = np.floor(np.nan_to_num(prev / adj) * (1 + limit_ratio(np.asarray(codes), D, st)) * 100 + .5) / 100
zb = fin & (hi >= up - .0049) & (up > 0) & ~LU
rep("炸板（最高触涨停、收盘未封）", zb)
rep("T6 炸板 + 次日高开 2–7%", zb & (gap >= .02) & (gap <= .07)); rep("T6 前一日已有板的炸板 + 次日高开 2–7%", zb & (B1 >= 1) & (gap >= .02) & (gap <= .07))
rep("T6 炸板且收盘较最高回落≥5% + 次日高开2–7%", zb & (ca / ha - 1 <= -.05) & (gap >= .02) & (gap <= .07))
# 首板缩量回调
q = np.zeros((T, N), bool)
for k in (1, 2, 3):
    F = sh(fb, k)
    quiet = ~np.any([sh(LU, a) for a in range(k)], axis=0)
    c0, t0, l0 = sh(cf, k), sh(np.nan_to_num(to), k), sh(np.nan_to_num(prev), k)
    m = F & quiet & fin & (to <= .5 * t0) & (ca <= c0) & (ca >= (c0 + l0) / 2) & ~(sh(q) | sh(q, 2))     # 每个首板只取第一次
    q |= m
rep("T7 首板后1–3日缩量回调（换手≤首板日一半，收盘在首板实体上半部内）", q)
# 趋势核心
r60 = ca / sh(cf, 60) - 1; a20 = pd.DataFrame(np.where(el, np.nan_to_num(amt), np.nan)).rolling(20, min_periods=10).mean()
rk = a20.rank(axis=1, pct=True).to_numpy(); r60r = pd.DataFrame(np.where(el, r60, np.nan)).rank(axis=1, pct=True).to_numpy()
core = (rk >= .95) & (r60r >= .9) & (M10 > M20) & (M20 > M60)
tch = core & (la <= M10) & (ca >= M10) & (np.nan_to_num(sh(la) > sh(M10)))
rep("T8 趋势核心票首次回踩10日线收回", tch)
rep("T8 且缩量（换手≤近20日均值）", tch & (to <= pd.DataFrame(to).rolling(20).mean().to_numpy()))
