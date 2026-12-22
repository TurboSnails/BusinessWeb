"""已知答案的合成序列测试 + 逐日朴素循环对照。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np, pandas as pd
from engine import *
d = pd.bdate_range('2020-01-01', periods=9)
# 1) 手算：股票 +10% 两天、−50% 一天……现金 0；第 0 天收盘建 50%，第 3 天收盘调回 50%，费率 1%
R = np.array([0, .10, .10, -.50, .20, 0, 0, 0, 0.])[:, None]; c = np.zeros(9)
b = Book(d, R, c, [0, 3], 8, .01); n = b.run([.5, .5])
s = .5 * 1.1 * 1.1 * .5; v3 = s + .5; tr = abs(.5 - s / v3); v3n = v3 * (1 - .01 * tr); exp = [1, 1.05, .5 * 1.21 + .5, v3n, v3n * (.5 * 1.2 + .5)]
assert np.allclose(n[:5], exp, atol=1e-14), (n[:5], exp); print('手算 5 个净值一致', np.round(n[:5], 6))
assert abs(mdd(n) - (v3n / (.5 * 1.21 + .5) - 1)) < 1e-14; print('最大回撤一致', round(mdd(n), 6))
# 2) 恒定日涨 1bp、100% 仓位、整 10 年 → 年化有闭式解
d2 = pd.date_range('2000-01-01', periods=3653 + 1); R2 = np.full((len(d2), 1), 1e-4)
b2 = Book(d2, R2, np.zeros(len(d2)), [0, 1000, 2000], len(d2) - 1, .001); st = stats(b2.run([1, 1, 1]), d2)
assert abs(st['cagr'] - (1.0001 ** 365.25 - 1)) < 1e-12 and st['mdd'] == 0; print('闭式年化一致', st['cagr'])
# 3) 随机 3 资产 + 现金，与逐日循环逐日对照
rng = np.random.default_rng(1); T = 700; R3 = rng.normal(0, .01, (T, 3)); c3 = np.full(T, 1e-4); ex = np.arange(5, 690, 21); W = rng.dirichlet(np.ones(4), len(ex))[:, :3]; rt = np.array([.001, .0005, .002])
b3 = Book(pd.bdate_range('2001-01-01', periods=T), R3, c3, ex, T - 1, rt); v = b3.run(W, 2.0)
h = np.r_[W[0], 1 - W[0].sum()]; k = 1; nav = [1.0]
for t in range(ex[0] + 1, T):
    h = h * (1 + np.r_[R3[t], c3[t]])
    if k < len(ex) and t == ex[k]:
        tot = h.sum(); tgt = np.r_[W[k], 1 - W[k].sum()]; tot2 = tot * (1 - 2 * (np.abs(tgt - h / tot)[:3] * rt).sum()); h = tgt * tot2; k += 1
    nav.append(h.sum())
assert np.abs(v - nav).max() < 1e-12; print('逐日循环最大差', np.abs(v - nav).max())
