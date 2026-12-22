"""质询：逐段删牛熊、逐个完整周期删、5 / 10 年滚动窗口。分段：标普全收益按 20% 反转。读 us 已冻结净值与 /private/tmp 的私有净值（只读），判定用用户标准。"""
import sys, warnings; warnings.filterwarnings('ignore'); from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent))
import numpy as np, pandas as pd
from cross_cn_segments import seg, test
U = Path(__file__).resolve().parents[2] / 'us/series'; V = Path('/private/tmp/bwrb/series')
F = [('R2 1987', V / 'L-078_R2'), ('R2 去续持', V / 'L-078_R2-nosustain'), ('只加管期', V / 'L-078_E1'), ('R1 1973', U / 'L-078_R1-1973'), ('v2.2 1973', U / 'L-007_v2.2'), ('CAP80', U / 'SPEC-CAP80'), ('MA10 85/70', U / 'L-027_MA10'), ('MA10 100/70', U / 'L-027_MA10-100-70'), ('K2 KF', V / 'L-077_K2'), ('K2 SPDR', V / 'L-077_K2-ETF'), ('S1 1928', U / 'L-037_S1'), ('S2 1928', U / 'L-037_S2'), ('S1 SPDR', U / 'L-037_S1-ETF'), ('S2 SPDR', U / 'L-037_S2-ETF'), ('P2 1934', U / 'L-026_P2'), ('L-069 开盘版', U / 'L-069_silver2m'), ('恒定 80%', U / 'CONST_80')]
def rolls(s, b, d, Y):
    m = pd.Series(range(len(d)), d).groupby(d.to_period('M')).last().values; w = []
    for i in m:
        j = d.searchsorted(d[i] + pd.DateOffset(years=Y), side='right') - 1
        if d[i] + pd.DateOffset(years=Y) > d[-1]: break
        x, y = s[i:j + 1] / s[i], b[i:j + 1] / b[i]; f = lambda n: (100 * (n[-1] ** (1 / Y) - 1), 100 * abs((n / np.maximum.accumulate(n) - 1).min())); p, q = f(x), f(y); w.append((p[0] - q[0], p[1] - q[1], d[i].year))
    w = np.array(w); ok = (w[:, 0] > w[:, 1]) & (w[:, 0] >= -1); l = w[:, 2] >= 2010; return f'{Y}年 跑赢 {np.mean(w[:,0]>0):.0%} 过线 {ok.mean():.0%} 年化差中位 {np.median(w[:,0]):+.2f} | 2010 起点后 跑赢 {np.mean(w[l,0]>0):.0%} 过线 {ok[l].mean():.0%}（n={len(w)}）'
for n, f in F:
    x = pd.read_csv(str(f) + '.csv', parse_dates=['date']); d = pd.DatetimeIndex(x.date); s, b = x.strategy.values, x.benchmark.values; rs, rb = s[1:] / s[:-1] - 1, b[1:] / b[:-1] - 1; N = len(rs)
    G = [g for g in seg(pd.Series(b, d))]; be = [g for g in G if g[2] <= -.2]; bu = [g for g in G if g[2] > 0]; q = lambda L: [(*test(rs, rb, d, ~((np.arange(N) >= a) & (np.arange(N) < e))), a, e, v) for a, e, v in L]
    cy = [(a, e, v) for (a, _, v), (_, e, w) in zip(G, G[1:]) if (e - a) / N < .8]; B, K, C = q(be), q(bu), q(cy); bad = lambda L: ' '.join(f'{d[z[3]]:%Y-%m}~{d[z[4]]:%Y-%m}' for z in L if not z[2]) or '无'; r = lambda L: f'{sum(z[2] for z in L)}/{len(L)}'
    both = np.ones(N, bool); [both.__setitem__(slice(a, e), False) for a, e, v in be if d[a].year in (2000, 2001, 2002, 2007, 2008, 2009)]; t2 = test(rs, rb, d, both) if both.sum() < N else (0, 0, 0)
    inb = np.zeros(N, bool); [inb.__setitem__(slice(a, e), True) for a, e, v in be]; L = np.log1p(rs) - np.log1p(rb); print(f'{n}: 删一段熊 {r(B)}（不过 {bad(B)}） 删一段牛 {r(K)}（{bad(K)}） 删一个周期 {r(C)}（{bad(C)}）| 2000–09 的熊市全删 {t2[0]:+.2f}/{t2[1]:+.2f} {"过" if t2[2] else "不过"} | 熊市里每年 {100*L[inb].mean()*252:+.1f} 牛市里每年 {100*L[~inb].mean()*252:+.1f}')
    for Y in (5, 10):
        if (d[-1] - d[0]).days / 365.25 > Y + 3: print('    ', rolls(s, b, d, Y))
b = pd.read_csv(U / 'HOLD_SPX.csv', parse_dates=['date']); print('1973 起熊段', [(f'{b.date[a]:%Y-%m-%d}', f'{b.date[e]:%Y-%m-%d}', f'{v:.0%}') for a, e, v in seg(pd.Series(b.benchmark.values, pd.DatetimeIndex(b.date))) if v < 0])
