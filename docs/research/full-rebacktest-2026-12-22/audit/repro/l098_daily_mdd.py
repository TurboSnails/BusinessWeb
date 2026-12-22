"""L-098：一直持有，没有择时，不存在月末成交问题；这里只把月末回撤换成按日回撤。复用 run.py 的取数段（不执行判定、不写盘）。"""
import math, sys
from pathlib import Path
import numpy as np, pandas as pd
P = Path(__file__).resolve().parents[3] / 'hk-dividend-2026-11-30/run.py'
src = P.read_text().split('# ---------- 月度收益 ----------')[0]
G = {'__file__': str(P), '__name__': 'x'}; exec(compile(src, str(P), 'exec'), G)
def tr(px, dv):  # 不复权价 + 除息日分红再投资
    d = dv.groupby(dv.index).sum().reindex(px.index).fillna(0.0)
    return (px + d) / px.shift(1) - 1
def st(r, a, b):
    n0 = r.index[r.index <= a][-1]; r = r[(r.index > n0) & (r.index <= b)].dropna(); v = np.r_[1.0, (1 + r).cumprod()]
    m = np.r_[1.0, (1 + r).cumprod().groupby(r.index.to_period('M')).last()]
    yrs = (r.index[-1] - n0).days / 365.25; dd = lambda x: 100 * (x / np.maximum.accumulate(x) - 1).min()
    return f'{n0.date()}→{r.index[-1].date()} 年化 {100*(v[-1]**(1/yrs)-1):.2f} 按日回撤 {dd(v):.2f} 月末回撤 {dd(m):.2f}'
end = pd.Timestamp('2026-10-31')
h = G['h20914'].pct_change(); print('C1 H20914 扣 0.6%', st(h - .006 / 246, pd.Timestamp('2014-11-30'), end))
hd = G['hsi'].pct_change() + (G['d2800o'].groupby(G['d2800o'].index).sum().reindex(G['hsi'].index).fillna(0) / G['p2800o'].reindex(G['hsi'].index).ffill().shift(1))
print('恒指 + 盈富分红（研究口径）', st(hd, pd.Timestamp('2014-11-30'), end))
print('C2 3110', st(tr(G['p3110'], G['d3110']), pd.Timestamp('2014-04-30'), end)); print('2800', st(tr(G['p2800n'], G['d2800n']), pd.Timestamp('2014-04-30'), end))
