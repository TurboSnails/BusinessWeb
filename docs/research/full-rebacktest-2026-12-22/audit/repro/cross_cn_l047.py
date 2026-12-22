"""质询：L-047 复牌日漏算。宽表独立实现（不 import cn，也不 import 旧 run.py）。只读 2023-10-31 及以前。
三种市场收益：旧=复牌日丢掉；补=复牌日用停牌前收盘算、停牌期不计权重（cn）；持=停牌期按停牌前市值留在组合里（真正一直持有）。"""
from pathlib import Path
import json, numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[5]; CUT = pd.Timestamp('2023-10-31')
c = ['date', 'code', 'close_adj', 'amount', 'mcap_float', 'limit_down', 'is_st', 'is_suspended']
d = pd.read_parquet(ROOT / 'research-py/factor-data/cn/prices.parquet', columns=c, filters=[('date', '<=', CUT)]); assert d.date.max() <= CUT
w = {k: d.pivot(index='date', columns='code', values=k) for k in c[2:]}; del d
px = w['close_adj'].astype('float64'); cap = w['mcap_float'].astype('float64'); b = lambda k: w[k].fillna(False).astype(bool)
ok = ~b('is_st') & ~b('is_suspended') & (w['amount'].astype(float) > 0) & (px.notna().cumsum() > 60)
LD = (b('limit_down') & ok).sum(1) / ok.sum(1)
def mk(r, wt): m = r.notna() & (wt > 0); return (r.where(m, 0) * wt.where(m, 0)).sum(1) / wt.where(m, 0).sum(1)
M = {'旧': mk((px / px.shift(1) - 1).where(ok), cap.shift(1)), '补': mk((px / px.ffill().shift(1) - 1).where(ok), cap.ffill().shift(1))}
live = px.bfill().notna() & px.ffill().notna()      # 上市后、最后一个价格之前
st = b('is_st') .where(px.notna()).ffill().fillna(False).astype(bool); age = px.notna().cumsum() > 60
M['持'] = mk((px.ffill() / px.ffill().shift(1) - 1).where(live & ~st & age), cap.ffill().shift(1))
idx = LD.index; t = np.flatnonzero((LD >= .05).values); e = np.ones(len(idx))
for i in t: e[i + 2:i + 22] = .5
e = pd.Series(e, idx); a = slice('2006-01-04', '2023-10-31'); nd = len(LD[a]); yr = (CUT - pd.Timestamp('2005-12-30')).days / 365.25
def st_(x): n = np.r_[1, np.cumprod(1 + x)]; y = x - .015 / 252; return 100 * (n[-1] ** (1 / yr) - 1), 100 * (n / np.maximum.accumulate(n) - 1).min(), y.mean() / y.std(ddof=1) * 252 ** .5
def run(m, e): r = m[a].fillna(0).values; q = e[a].values; return q * r + (1 - q) * .015 / 252 - .001 * np.abs(np.diff(np.r_[q[0], q]))
for k, m in M.items():
    s, h = run(m, e), m[a].fillna(0).values; S, H = st_(s), st_(h); q = e[a].values; K = st_(q.mean() * h + (1 - q.mean()) * .015 / 252)
    n0 = S[2] - H[2]; z = [st_(run(m, pd.Series(np.r_[e[:a.start].values[:-1] if 0 else e.loc[:'2006-01-03'].values, np.roll(q, j)], idx)))[2] - H[2] for j in range(21, nd - 21, 21)]
    print(f'{k}: C1 {S[0]:.2f}/{S[1]:.2f} 夏普 {S[2]:.3f} | 满仓 {H[0]:.2f}/{H[1]:.2f} 夏普 {H[2]:.3f} | 同平均仓位 {K[0]:.2f}/{K[1]:.2f} | Δ {S[0]-H[0]:+.2f}/{abs(S[1])-abs(H[1]):+.2f} Δ夏普 {n0:+.3f} 平移p(步长21) {(1+(np.array(z)>=n0).sum())/(1+len(z)):.4f}')
g = px.notna() & px.shift(1).isna() & px.ffill().shift(1).notna() & ok; r = (px / px.ffill().shift(1) - 1).where(g).loc['2006-01-04':]; print('复牌行', int(g.loc['2006-01-04':].sum().sum()), '平均 %.2f%%' % (100 * np.nanmean(r.values)))
x = pd.Series({pd.Timestamp(q[0]): q[2] for q in json.load(open(ROOT / 'docs/research/divergent-cn-timing-2026-11-30/ld-series.json'))['rows']}, dtype=float); j = (M['旧'] - x).dropna(); print('L-075 ld-series.json 里的 M 与「旧」最大差 %.1e' % j.abs().max())
# 另一处同类公式：个股 60 日波动、等权市场（只看描述，不重跑因子）
f = lambda p: p / p.shift(1) - 1; ew = mk(f(px).where(ok), ok.astype(float)); ew2 = mk((px / px.ffill().shift(1) - 1).where(ok), ok.astype(float)); print('等权市场年化 旧 %.2f 补 %.2f，日收益相关 %.5f' % (st_(ew[a].fillna(0).values)[0], st_(ew2[a].fillna(0).values)[0], ew[a].corr(ew2[a])))
