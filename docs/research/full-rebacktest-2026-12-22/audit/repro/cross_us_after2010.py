"""质询：① 各条从 2010-01、2011-01 起与 1990–99、2003–06、2009-04 起的表现；② 熊市保本占比；③ 去掉续持的回补只平移 p 与去掉最大两段；④ 组合逐年起点。"""
import sys, contextlib, io; from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent)); from cross_us_core import *
from cross_cn_segments import seg
U = A.parent / 'us/series'; V = Path('/private/tmp/bwrb/series'); fs = sorted(U.glob('*.csv')) + sorted(p for p in V.glob('*.csv') if p.name.startswith(('L-078', 'L-077')))
def dj(x, a, b='2026-11-30'):
    x = x.loc[:b]; i = max(x.index.searchsorted(pd.Timestamp(a)) - 1, 0); x = x.iloc[i:]; p, q = st(x.strategy), st(x.benchmark); return p[0] - q[0], abs(p[1]) - abs(q[1])
for f in fs:
    if f.stem == 'v22-tiers': continue
    x = pd.read_csv(f, parse_dates=['date']).set_index('date'); o = []
    for a, b in (('2010-01-01', '2026-11-30'), ('2011-01-01', '2026-11-30'), ('1990-01-01', '1999-12-31')):
        if x.index[0] <= pd.Timestamp(a) + pd.Timedelta('5D') and x.index[-1] > pd.Timestamp(a) + pd.Timedelta('900D'): d = dj(x, a, b); o.append(f"{a[:4]} {d[0]:+.2f}/{d[1]:+.2f}{'过' if d[0] > d[1] and d[0] >= -1 else '不过'}")
    b = x.benchmark; s = b.values; L = np.diff(np.log(x.strategy.values)) - np.diff(np.log(s)); m = np.zeros(len(L), bool); [m.__setitem__(slice(a, e), True) for a, e, v in seg(b) if v <= -.2]
    if m.any(): u, w = L[m].mean(), L[~m].mean(); t = x.index[1:] >= '2010'; o.append(f'熊市日占 {m.mean():.1%}（2010 后 {m[t].mean():.1%}）保本占比 {-w/(u-w):.1%}' if u > 0 > w else '')
    print(f.stem, ' | '.join(o))
with contextlib.redirect_stdout(io.StringIO()): import cross_us_refill as Q
ms, w, T, r, cg, H = Q.grid('1987-01', '2026-05', True); per = pd.period_range('1986-07', '2026-04', freq='M'); S = SIG.reindex(per).fillna(False).values; look = np.array([[per.get_loc(m - k) for k in range(1, 7)] for m in ms]); b = cg(w)[0]
q = S[look].any(1); x = cg(np.where(q, 1., w))[0]; c = cg(np.where(np.stack([np.roll(S, k)[look].any(1) for k in range(1, len(S))]), 1., w)); print(f'去续持：增量 {x-b:+.2f} 对标普 {x-H:+.2f} 只平移 S 的 p {(1+(c>=x-1e-9).sum())/(1+len(c)):.4f}')
e = np.split(np.flatnonzero(q), np.flatnonzero(np.diff(np.flatnonzero(q)) > 1) + 1); g = []
for z in e: m = np.zeros(len(ms), bool); m[z] = 1; g.append(cg(np.where(m, 1., w))[0] - b)
m = q.copy(); [m.__setitem__(e[i], False) for i in np.argsort(g)[::-1][:2]]; print(f'   去掉最大两段 {[str(ms[e[i][0]]) for i in np.argsort(g)[::-1][:2]]}：增量 {cg(np.where(m,1.,w))[0]-b:+.2f}')
for z in sorted(V.glob('L-078_R2-live2021.csv')): pass
with contextlib.redirect_stdout(io.StringIO()): import cross_us_portfolio as G
for k in ('R2', 'v2.2', '回补', 'MA10 100/70', '持有标普'):
    o = []
    for y in range(2005, 2022): s, t = (G.st(G.port([(G.u[n], 1), (p, 0)], [.8, .2], f'{y}-12-28', '新', '首日', .001)) for n, p in ((k, G.PX), ('持有标普', G.PB))); d = s[0] - t[0], abs(s[1]) - abs(t[1]); o.append(f"{y+1}:{d[0]:+.2f}{'过' if d[0] > d[1] and d[0] >= -1 else '×'}")
    print('80/20 起点', k, ' '.join(o))
