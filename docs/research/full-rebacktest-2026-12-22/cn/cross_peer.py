"""回答审计质询：1) 同回撤下的恒定仓位对照；3) 按 20% 反转切牛熊段逐段剔除；4) 只平移牛熊开关的安慰剂、主口径 Holm。输出 cross-peer.json。"""
import sys, os, json, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
O = {}; RES_ = {e['id']: e for e in json.load(open(f'{HERE}/results.json'))}
r = (B.E('510300').P / B.E('510880').P).dropna(); m = r.rolling(20).mean(); BL = {'000922': B.BULL, '510880': (r > m)[m.notna()]}
def ser_(k): x = pd.read_csv(f'{HERE}/series/{k}.csv', index_col=0, parse_dates=True); return (x / x.shift(1)).iloc[1:], x.index[0]
print('== 1 同最大回撤的恒定仓位（四只等分长持 + 现金 1.5%，每天调回、不计费）')
d, p = window(B.CAL, '2018-01-02', '2026-11-27'); H = np.stack([B.tr(c, d) for c in B.FOUR], 1).mean(1); cs = cash_leg(d, p, CASH)
for k, s in (('000922', 'L-004_etf4'), ('510880', 'L-004_etf4-510880')):
    f = ser_(s)[0].strategy.values; t = mdd(nav_of(f)); lo, hi = 0., 1.
    for _ in range(40): w = (lo + hi) / 2; lo, hi = (w, hi) if mdd(nav_of(1 + w * H + (1 - w) * cs)) > t else (lo, w)
    x = cmp2(f, 1 + w * H + (1 - w) * cs, d, p); O[f'同回撤_{k}'] = {'w': w, **x}; print(k, f"恒定 {w:.1%} {100*x['b_cagr']:.2f}/{100*x['b_mdd']:.2f}，规则④年化多 {100*x['d_cagr']:+.2f}")
print('== 3 沪深300 按 20% 反转切段，逐段剔除')
def turns(v, th=.2):
    i_hi = i_lo = 0; mode = 0; T = [0]
    for i in range(1, len(v)):
        if mode >= 0 and v[i] > v[i_hi]: i_hi = i
        if mode <= 0 and v[i] < v[i_lo]: i_lo = i
        if mode >= 0 and v[i] <= v[i_hi] * (1 - th): T.append(i_hi); mode = -1; i_lo = i
        elif mode <= 0 and v[i] >= v[i_lo] * (1 + th): T.append(i_lo); mode = 1; i_hi = i
    return sorted(set(T + [len(v) - 1]))
for s in ('L-152_yearly', 'L-152_base', 'L-152_yearly-510880', 'L-152_base-510880', 'L-110_C1', 'L-149_post2014', 'L-004_etf4', 'L-004_etf4-510880'):
    x, p0 = ser_(s); D_ = x.index; T = turns(nav_of(x.benchmark.values)); q = []
    def cut(a, b):   # 去掉第 a..b−1 天
        k = np.ones(len(x), bool); k[a:b] = False; y = (D_[-1] - p0).days / 365.25 * k.mean(); u, v = nav_of(x.strategy.values[k]), nav_of(x.benchmark.values[k]); dc, dm = u[-1] ** (1 / y) - v[-1] ** (1 / y), abs(mdd(u)) - abs(mdd(v)); return dict(d_cagr=float(dc), d_mdd=float(dm), **{'pass': bool(dc > dm and dc >= -.01)})
    nb = nav_of(x.benchmark.values); segs = [(a, b, nb[b] / nb[a] - 1) for a, b in zip(T, T[1:])]
    for a, b, g in segs: q.append(dict(kind='牛' if g > 0 else '熊', a=str(([p0] + list(D_))[a].date()), b=str(D_[b - 1].date()), bench=float(g), **cut(a, b)))
    cyc = [dict(a=str(([p0] + list(D_))[segs[i][0]].date()), b=str(D_[segs[i + 1][1] - 1].date()), **cut(segs[i][0], segs[i + 1][1])) for i in range(len(segs) - 1)]
    n = lambda L: f"{sum(z['pass'] for z in L)}/{len(L)}"; O[f'逐段剔除_{s}'] = {'segments': q, 'cycles': cyc}
    print(s, '熊', n([z for z in q if z['kind'] == '熊']), '牛', n([z for z in q if z['kind'] == '牛']), '相邻两段', n(cyc), '| 不过的：', [(z['a'], z['b'], round(100 * z['d_cagr'], 1)) for z in q + cyc if not z['pass']])
print('== 4 只平移牛熊开关，MACD 不动')
def bull_only(bl, K=1200):
    b0 = bl.reindex(B.CAL).ffill().fillna(False).values.astype(bool); L = [B.pos_etf(c, d) for c in B.FOUR]; j0 = int(np.flatnonzero(B.CAL >= p)[0]); core = b0[j0:]; n = len(core); fb = B.h300(d, p); sh = shifts(n); out = []
    G = {}
    for c in B.FOUR:
        P = B.E(c).P; up, dn = macd(P.values)[:2]; up = up.copy(); up[:120] = False
        G[c] = (B.CAL.get_indexer(P.index), up, dn, P.index)
    def nav(core_):
        bb = np.r_[b0[:j0], core_]; fs = []
        for c in B.FOUR:
            ix, up, dn, I = G[c]; g = up & np.where(ix >= 0, bb[ix], False)
            ev = np.where(g, 1, np.where(dn, -1, 0)); s = pd.Series(np.where(ev == 0, np.nan, (ev + 1) / 2)).ffill().fillna(0).shift(1).fillna(0); q = pd.Series(s.values, I).reindex(d).ffill().fillna(0).values
            fs.append(sub_open(q, *B.legs(c, d), cs, C_ETF))
        return B.blend(fs)[0], fs
    f0, _ = nav(core); fK = np.stack([nav(np.roll(core, s))[0] for s in sh]); return f0, placebo(f0, fK, fb, d, p), cmp2(f0, fb, d, p)
for k in BL: f0, pl, x = bull_only(BL[k]); O[f'只平移比值_{k}'] = {'p': pl[0], 'n': pl[1], **x}; print(k, f"复核 {100*x['cagr']:.2f}/{100*x['mdd']:.2f}  p {pl[0]:.3f}（{pl[1]} 次）")
json.dump(O, open(f'{HERE}/cross-peer.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
