"""已知答案的合成序列测净值引擎。"""
import numpy as np, pandas as pd, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
z = np.zeros(4)
# 开盘引擎：第 2 天开盘 10 买、第 4 天开盘 12 卖，中间无事件 → 12/10 × 0.999²
O = np.array([9, 10, 11, 12.]); C = np.array([9.5, 10.5, 11.5, 13.])
on = np.r_[1, O[1:] / C[:-1]]; f = sub_open(np.array([0, 1, 1, 0.]), on, C / O, z, .001)
assert abs(f.prod() - 1.2 * .999 ** 2) < 1e-12
# 收盘引擎：第 1 天收盘买 9.5、第 3 天收盘卖 11.5
r = np.r_[0, C[1:] / C[:-1] - 1]; f = sub_close(np.array([1, 1, 0, 0.]), r, z, .001)
assert abs(f.prod() - 11.5 / 9.5 * .999 ** 2) < 1e-12
# port 与 sub_close 对 0/1 仓位一致（空仓现金 1% / 日）
cs = np.full(4, .01); p = np.array([1, 1, 0, 0.])
assert np.allclose(sub_close(p, r, cs, .001), port(p[:, None], r[:, None], cs, .001)[0], atol=1e-14)
# 漂移计费：50/50 起步，A 涨 10%，调回 50% → 成交额 = |0.5 − 0.55/1.05|
F, X, T = port(np.array([[.5]]), np.array([[.1]]), np.zeros(1), .001, w0=[0.5])
to = .55 / 1.05 - .5; assert abs(T[0] - to) < 1e-15 and abs(F[0] - 1.05 * (1 - .001 * to) * (1 - .0005)) < 1e-15
# 统计：净值 1 → 1.2 → 0.9 → 1.21，365.25×2 天 → 年化 10%，回撤 −25%
d = pd.DatetimeIndex(['2020-06-01', '2021-01-04', '2022-01-01']); s = stats(np.array([1.2, .75, 1.21 / .9]), d, pd.Timestamp('2020-01-01'))
assert abs(s['mdd'] + .25) < 1e-12 and abs(s['cagr'] - (1.21 ** (365.25 / 731) - 1)) < 1e-12
# 复权：510500 两次折算、510300 分红、513100 一拆五 → 复权后单日最大涨跌都在正常范围
for c in ['510300', '510500', '512100', '159915', '512890', '510050', '159919', '510180', '159901', '159902', '159922', '512500', '159949', '513100', '518880', '511010', '588000', '159845']:
    e = etf(c); r = e.P.pct_change().dropna(); o = (e.on - 1).iloc[1:]
    ev = e[(e.m != 1)]
    print(c, e.index[0].date(), e.index[-1].date(), 'n', len(e), 'maxabs r %.3f %s | max|on| %.3f %s' % (r.abs().max(), r.abs().idxmax().date(), o.abs().max(), o.abs().idxmax().date()), 'splits', [(str(i.date()), round(v.m, 4), round(v.on - 1, 4)) for i, v in ev.iterrows()], 'div', int((e.D > 0).sum()), 'badOpen', int((e.O <= 0).sum()))
for etfc, ix in [('510300', 'H00300'), ('510500', 'H00905'), ('512100', 'H00852'), ('159915', '399606'), ('512890', 'H20269')]:
    a = etf(etfc).P; b = idx(ix); j = a.index.intersection(b.index); ra, rb = a[j].pct_change().dropna(), b[j].pct_change().dropna()
    y = (j[-1] - j[0]).days / 365.25
    print(etfc, 'vs', ix, 'beta %.3f corr %.4f 年化差 %.2f%%' % (np.polyfit(rb, ra, 1)[0], np.corrcoef(ra, rb)[0, 1], 100 * ((a[j[-1]] / a[j[0]]) ** (1 / y) - (b[j[-1]] / b[j[0]]) ** (1 / y))), '缺', len(b[(b.index >= j[0]) & (b.index <= j[-1])]) - len(j))
print('ALL ENGINE TESTS OK')
