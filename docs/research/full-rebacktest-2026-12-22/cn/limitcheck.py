"""ETF 版换仓日：开盘价就封在涨跌停、理论上成交不了的有几次；顺延到下一个能成交的开盘后差多少。输出 limitcheck.json。"""
import sys, os, json, warnings; warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B, daily as D
from lib import *
R = jload('etf-adjust-audit-2026-11-30/inputs-raw.json.gz')['kline']; print('原始字段', R['518880_fqt0'][0] if '518880_fqt0' in R else [k for k in R][:6]); RK = {}
def lim(c, t): return .20 if c in ('159915',) and t >= pd.Timestamp('2020-08-24') else .10
def frames(c):
    x = B.E(c); r = x.on - 1; l = np.array([lim(c, t) for t in x.index]); return pd.DataFrame({'up': r >= l - .003, 'dn': r <= -l + .003, 'on': r, 'oc': x.id - 1}, x.index)
F = {c: frames(c) for c in set(D.ETF5 + B.FOUR)}; O = {}
def g(c, t, k): return bool(F[c][k].get(t, False))
P = D.l092_prices(); Q = pd.DataFrame({c: B.E(c).P.reindex(B.E(c).P.index.union(B.CAL)).ffill().reindex(B.CAL) for c in D.ETF5})
for nm, f, X, st in (('L-092/C1-etf', D.sig_C1, P, '2013-10-08'), ('L-092/C1-etf-ownsig', D.sig_C1, Q, '2013-10-08'), ('L-092/C2-etf', D.sig_C2, P, '2013-10-08'), ('L-092/C2-etf-ownsig', D.sig_C2, Q, '2014-08-01')):
    s = f(X); s = s[0] if isinstance(s, tuple) else s; d, p = window(B.CAL, st, '2026-11-27'); h = s.shift(1).reindex(d).fillna(4).values.astype(int); I = np.arange(len(d))
    on = np.column_stack([B.E(c).on.reindex(d).fillna(1).values for c in D.ETF5]); id_ = np.column_stack([B.E(c).id.reindex(d).fillna(1).values for c in D.ETF5]); C = D.ETF5
    def nav(h): q = np.r_[-1, h[:-1]]; return np.where(q < 0, 1.0, on[I, np.maximum(q, 0)]) * (1 - .001 * np.where(q < 0, 1, np.where(q != h, 2, 0))) * id_[I, h]
    bad = []; k = h.copy()
    for t in range(1, len(d)):
        a, b = k[t - 1], h[t]
        if a != b and (g(C[a], d[t], 'dn') or g(C[b], d[t], 'up')): k[t] = a; bad.append((str(d[t].date()), C[a], C[b], '卖不出' if g(C[a], d[t], 'dn') else '买不进', round(100 * on[t, a] - 100, 1), round(100 * on[t, b] - 100, 1)))
    fb = B.h300(d, p); x, y = cmp2(nav(h), fb, d, p), cmp2(nav(k), fb, d, p); O[nm] = {'blocked': bad, 'before': x, 'after': y}; print(nm, '受阻', len(bad), bad, f"{100*x['cagr']:.2f}/{100*x['mdd']:.2f} → {100*y['cagr']:.2f}/{100*y['mdd']:.2f} {'过' if y['pass'] else '不过'}")
for tag in ('000922', '510880'):
    if tag == '510880': r = (B.E('510300').P / B.E('510880').P).dropna(); m = r.rolling(20).mean(); B.BULL = (r > m)[m.notna()]
    d, p = window(B.CAL, '2018-01-02', '2026-11-27'); bad = []
    for c in B.FOUR:
        q = B.pos_etf(c, d).values
        for t in range(1, len(d)):
            if q[t] > q[t - 1] and g(c, d[t], 'up') or q[t] < q[t - 1] and g(c, d[t], 'dn'): bad.append((str(d[t].date()), c, '买' if q[t] > q[t - 1] else '卖'))
    O[f'规则④ {tag}'] = bad; print('规则④', tag, '受阻', bad)
x = B.E('518880'); 
for t in ('2026-01-30', '2026-02-02', '2026-02-03', '2026-03-20', '2026-03-23', '2026-03-24'): t = pd.Timestamp(t); print(t.date(), '518880', x.C.get(t), 'on %.2f oc %.2f' % (100 * x.on[t] - 100, 100 * x.id[t] - 100), 'Au99.99 %.2f' % (100 * idx('au9999').pct_change().get(t, np.nan)))
json.dump(O, open(f'{HERE}/limitcheck.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
