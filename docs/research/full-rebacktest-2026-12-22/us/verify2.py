"""冻结后补的手工核对：L-026 P2 与 L-069 各两个换仓日。输出 verify2.txt。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
L = []; say = lambda *a: (L.append(' '.join(str(x) for x in a)), print(*a)); M = Mkt()
vw = kf49_blocks()['vw']; KD = kf('49_Industry_Portfolios', True)[list(vw.columns)]; F = kf('F-F_Research_Data_Factors', True); mk = F['Mkt-RF'] + F['RF']; x = pd.read_csv(HERE / 'series/L-026_P2.csv', index_col=0, parse_dates=True)
def low(m): v = vw.loc[m - 35:m]; v = v.loc[:, v.notna().all()]; return list(v.std(ddof=1).sort_values(kind='stable').index[:10])
for m in ('1965-03', '2008-06'):
    m = pd.Period(m); a, b = M.d[M.day(m)], M.d[M.day(m + 1)]; days = KD.index[(KD.index > a) & (KD.index <= b)]; o, n = low(m - 1), low(m); fee = {q: .0015 / 12 / (M.m == q).sum() for q in (m, m + 1)}
    g = {'M': .7 * np.prod(1 + mk[days])}; g.update({k: .03 * np.prod([1 + KD.at[d, k] - fee[d.to_period('M')] for d in days]) for k in o}); s = sum(g.values()); tgt = {'M': .7, **{k: .03 for k in n}}
    tr = sum(abs(tgt.get(k, 0) - g.get(k, 0) / s) for k in set(tgt) | set(g)); v = x.strategy[a] * s * (1 - tr * .001); say(f'L-026 P2 {b.date()}: 换入 {sorted(set(n)-set(o))} 换出 {sorted(set(o)-set(n))} 交易额 {tr:.4f} 费用 {tr*.001:.5%} 手算 {v:.5f} 引擎 {x.strategy[b]:.5f} 差 {v/x.strategy[b]-1:+.1e}')
s, y, z = yahoo('SLV'), yahoo('SPY'), pd.read_csv(HERE / 'series/L-069_silver2m.csv', index_col=0, parse_dates=True); g, si, vx = yahoo('GCF').close, yahoo('SIF').close, yahoo('VIX').close; ra = (g / si).dropna()
for sig, buy in (('2008-09-16', '2008-09-17'), ('2024-08-05', '2024-08-06')):
    w = ra.loc[:sig].iloc[-2520:]; i = y.index.get_loc(pd.Timestamp(buy)); r1 = y.adj.iloc[i] / y.adj.iloc[i - 1] - 1; nx = y.index[i + 1]; r2 = s.adj[nx] / s.adj[buy] - 1; k = z.index.get_loc(pd.Timestamp(buy)); v = z.strategy.iloc[k - 1] * (1 + r1) * (1 - .002); v2 = v * (1 + r2)
    say(f'L-069 信号 {sig}: 金银比 {ra[sig]:.2f} 分位 {(w<=w.iloc[-1]).mean():.4f} VIX {vx[sig]:.2f}；{buy} 收盘 SPY 卖 {y.close[buy]:.2f}（当日 {r1:+.3%}）、SLV 买 {s.close[buy]:.2f}，两腿费 0.20%；手算 {v:.6f} 引擎 {z.strategy[buy]:.6f} 差 {v/z.strategy[buy]-1:+.1e}；次日 {nx.date()} 只拿 SLV {r2:+.3%} 手算 {v2:.6f} 引擎 {z.strategy[nx]:.6f} 差 {v2/z.strategy[nx]-1:+.1e}')
(HERE / 'verify2.txt').write_text('\n'.join(L), encoding='utf8')
