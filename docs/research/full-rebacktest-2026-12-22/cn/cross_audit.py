"""交叉质询：独立复算审计 V2（L-117）、N4、N5、N6、N7、M8。只用本目录自己的引擎。输出 cross-audit-a.json。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B, sizing as S
from lib import *
O = {}; pc = lambda m: f"{100*m['cagr']:.2f}/{100*m['mdd']:.2f}"; pp = lambda m: f"{100*m['d_cagr']:+.2f}/{100*m['d_mdd']:+.2f} {'过' if m['pass'] else '不过'}"
def bootd(a, b, y, n=4000, L=122):
    r = np.random.default_rng(1); N = len(a); st = r.integers(0, N, (n, math.ceil(N / L))); la, lb = np.log(a), np.log(b); o = []
    for q in np.array_split(st, 16):
        ix = ((q[:, :, None] + np.arange(L)) % N).reshape(len(q), -1)[:, :N]; o.append(np.exp(la[ix].sum(1) / y) - np.exp(lb[ix].sum(1) / y))
    o = np.concatenate(o); return [float(x) for x in np.quantile(o, [.05, .5, .95])] + [float((o > 0).mean())]
# V2
print('== V2 L-117：对同平均仓位的年化差，成交日、利率发布滞后')
ones = pd.DataFrame(1.0, S.fracs().index, ['A', 'H'])
for nm, kw in (('利率当月可得', {}), ('利率晚 1 个月', {'lag_ir': 1}), ('利率晚 2 个月', {'lag_ir': 2})):
    f = S.fracs('C1', **kw)
    for dl in (0, 1, 2, 4, 7):
        r = S.run('C1', delay=dl, f=f); d, p = r[3], r[4]; k = r[7].mean(0); b = S.run(f=ones, delay=dl)[0]; s = S.run(f=ones * k, delay=dl)[0]; m, q = cmp2(r[0], b, d, p), cmp2(r[0], s, d, p)
        O[f'V2 {nm} 次月第{dl+1}日'] = {'vs_fixed': m, 'vs_same_exposure': q}
        t = f'{nm} 第{dl+1}日 {pc(m)} 对固定 {pp(m)}；对同仓位 {pp(q)}'
        if dl == 0: z = bootd(r[0], s, (d[-1] - p).days / 365.25); O[f'V2 {nm} 自助'] = z; t += '；对同仓位年化差 90%% 区间 %+.2f ~ %+.2f，为正的比例 %.0f%%' % (100 * z[0], 100 * z[2], 100 * z[3])
        print(t)
# N4 N5
print('== N4 / N5：15 指数，空仓 0%，逐指数年化差的中位数与两中位数之差')
def idx_run(st, mode, rate=0.0, codes=IDX15, base=None):
    d, p = window(B.CAL, st, '2026-11-27'); o = []
    for c in codes:
        s = idx(c); q = hold_state(s, B.BULL, mode=mode); q = q.pos if mode == 'old' else q; r = (s / s.shift(1)).reindex(d).fillna(1).values
        o.append(cmp2(sub_close(q.reindex(d).ffill().values.astype(float), r - 1, cash_leg(d, p, rate), .001, float(q[p])), r, d, p))
    return o
for st in ('2011-01-04', '2014-01-02', '2015-01-05', '2016-01-04', '2020-01-02'):
    for mode, nm in (('old', '当日卖'), ('next', '次日卖')):
        o = idx_run(st, mode); md = lambda k: 100 * float(np.median([x[k] for x in o]))
        O[f'N5 {st} {nm}'] = dict(cagr=md('cagr'), mdd=md('mdd'), hold=md('b_cagr'), paired=md('d_cagr'), n_pass=sum(x['pass'] for x in o), n_up=sum(x['d_cagr'] > 0 for x in o))
        print(f"{st} {nm} 中位 {md('cagr'):.2f}/{md('mdd'):.2f} 持有 {md('b_cagr'):.2f} 两中位数之差 {md('cagr')-md('b_cagr'):+.2f} 逐指数差中位 {md('d_cagr'):+.2f} 年化更高 {sum(x['d_cagr']>0 for x in o)}/15 过线 {sum(x['pass'] for x in o)}/15")
# N7
print('== N7：L-088 创业板')
d, p = window(B.CAL, '2011-01-04', '2026-11-27'); A, HS = idx('399606'), idx('H00300'); ra, rh = [(x / x.shift(1)).reindex(d).fillna(1).values for x in (A, HS)]
def two(x, c=.001):   # x[t]：收盘后状态 0 现金 1 创业板 2 沪深300；含起点
    f = np.ones(len(d)); 
    for t in range(len(d)): a, b = x[t], x[t + 1]; f[t] = (1, ra[t], rh[t])[a] * ((1 - c) ** ((a > 0) + (b > 0)) if a != b else 1)
    return f
me_ = HS[B.CAL].groupby(B.CAL.to_period('M')).agg(['last']); me_.index = HS[B.CAL].groupby(B.CAL.to_period('M')).apply(lambda s: s.index[-1]); M = (me_['last'] > me_['last'].rolling(10).mean()).reindex(B.CAL).ffill().shift(1).fillna(False)
ixs = pd.DatetimeIndex([p]).append(d)
for mode, nm in (('old', '当日卖'), ('next', '次日卖')):
    g = lambda s: (lambda q: q.pos if mode == 'old' else q)(hold_state(s, B.BULL, mode=mode)).reindex(ixs).ffill().fillna(0).values.astype(int)
    c1 = g(A); s = g(HS); c2 = np.where(s == 0, 0, np.where(M.reindex(ixs).values.astype(bool), 1, 2))
    for k, x in (('C1', c1), ('C2', c2)): m, h = cmp2(two(x), rh, d, p), cmp2(two(x), ra, d, p); O[f'N7 {k} {nm}'] = {'vs_h300': m, 'vs_cyb': h}; print(k, nm, pc(m), '对沪深300', pp(m), '对创业板', pp(h))
# C1 分解：哪几次死叉造成差
qo, qn = hold_state(A, B.BULL, mode='old').pos.reindex(ixs).values, hold_state(A, B.BULL, mode='next').reindex(ixs).values; z = [(str(d[t].date()), float(ra[t] - 1)) for t in range(len(d)) if qo[t] == 0 and qn[t] == 1]; z.sort(key=lambda x: -abs(x[1])); print('只有次日卖多持有的那一天，共', len(z), '天，平均 %.2f%%，最大几天' % (100 * np.mean([x[1] for x in z])), z[:6]); O['N7 多持有一天'] = z[:10] + [['n', len(z)], ['mean', float(np.mean([x[1] for x in z]))]]
json.dump(O, open(f'{HERE}/cross-audit-a.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
