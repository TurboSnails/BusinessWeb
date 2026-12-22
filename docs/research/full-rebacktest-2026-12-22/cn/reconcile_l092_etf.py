"""冻结后追加：L-092 C1 实盘 ETF 版，按旧研究的窗口（2013-09-02 起）与成交方式（次日收盘）逐步对账。旧值 25.16% / −28.16%（代理信号）、23.80% / −32.10%（自身信号）、H00300 6.71%。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B, daily as D
from lib import *
P = D.l092_prices(); C = D.ETF5
Q = pd.DataFrame({c: B.E(c).P.reindex(B.E(c).P.index.union(B.CAL)).ffill().reindex(B.CAL) for c in C})
for st in ('2013-10-08', '2013-09-03', '2013-09-02'):
    d, p = window(B.CAL, st, '2026-11-27'); I = np.arange(len(d))
    on = np.column_stack([B.E(c).on.reindex(d).fillna(1).values for c in C]); i_ = np.column_stack([B.E(c).id.reindex(d).fillna(1).values for c in C])
    fb = B.h300(d, p); o = [f"H00300 {stats(fb, d, p)['cagr']:.2%}"]
    for n, X in (('代理', P), ('自身', Q)):
        S = D.sig_C1(X)[0]; h = S.shift(1).reindex(d).fillna(4).values.astype(int); q0 = S.shift(2).reindex(d).fillna(4).values.astype(int)[0]; q = np.r_[q0, h[:-1]]; c = np.where(q != h, .002, 0)
        for m, f in (('次日收盘', (on * i_)[I, q] * (1 - c)), ('次日开盘', on[I, q] * (1 - c) * i_[I, h])):
            s = stats(f, d, p); o.append(f"{n}/{m} {s['cagr']:.2%}/{s['mdd']:.2%}")
    print(st, ' | '.join(o))
