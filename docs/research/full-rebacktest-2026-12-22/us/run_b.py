"""L-078（R2 与拆分）、L-077（K2 与拆分）、管理期货费率复核。含 AQR 月值的净值只写 /private/tmp/bwrb/series/。
可用 --tiers <csv 或 json> 换档位输入（对照旧档位用），--tag 改 id 后缀。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
import argparse
ap = argparse.ArgumentParser(); ap.add_argument('--tiers'); ap.add_argument('--tag', default=''); ap.add_argument('--quick', action='store_true'); A = ap.parse_args()
M = Mkt(); out = []; tg = A.tag
if A.tiers: z = pd.read_csv(A.tiers, index_col=0); w = pd.Series(z.iloc[:, 0].to_numpy(float), pd.PeriodIndex(z.index, freq='M'))
else: t = Macro().run(); w = pd.Series(EXPO[t.tier.astype(int)], t.index)
sg = refill_signals(M.p); NB = 200 if A.quick else 2000
END = '2026-05-29'; sm = pd.period_range('1986-12', '2026-04', freq='M'); hold = sm + 1
W = w.reindex(sm).to_numpy(); rf = refill_months(sg, hold); rn = refill_months(sg, hold, sustain=False)
def refill_w(W, r): return np.where(r, 1.0, W)
def pair(e, cap=.15): return np.column_stack([e, np.minimum(cap, 1 - e)])
def lagW(fn):                                                 # 晚一个月：档位、回补窗口、续持都用再早一个月
    W1 = w.reindex(sm - 1).to_numpy(); r1 = refill_months(sg, hold, lag=1); return fn(W1, r1)
def navs(R, **P):
    def f(bk): return [(k, Book(M.d, R, M.c, bk.ex, bk.end, .0005, .0005).run(v)) for k, v in P.items()]
    return f
mf = mf_daily(M); R2 = np.column_stack([M.eq[:, 0], mf]); R2x = np.nan_to_num(R2)
B, E1 = np.column_stack([W, 0 * W]), pair(W); kw = dict(rate=.0005, cash_rate=.0005, end=END, seg_extra=('2010+',), nboot=NB, plac=not A.quick)
kw2 = dict(kw, R=R2x, eqcol=lambda bk, X: X[:, 0].mean(), alts=navs(R2x, **{'现行 v2.2（不回补、无管理期货）': B, 'E1（v2.2 + 管理期货）': E1}))
res = {}
def go(id, name, X, Xd, **k):
    r, s, b, bk = monthly(M, id + tg, name, sm, X, W_delay=Xd, **{**kw2, **k}); out.append(r); res[id] = (s, b, bk); r['extra'] = {**(r.get('extra') or {}), 'avg_equity': float(np.asarray(X)[:, 0].mean()), 'refill_months': int(rf.sum())}; return r
go('L-078/B', '现行 v2.2（R2 的被替换对象，同口径）', B, lagW(lambda a, r: np.column_stack([a, 0 * a])), notes='首个交易日成交、0.05%、现金计费')
go('L-078/E1', '只加管理期货（不回补）', E1, lagW(lambda a, r: pair(a)), private=True)
go('L-078/R1', '只回补（无管理期货）', np.column_stack([refill_w(W, rf), 0 * W]), lagW(lambda a, r: np.column_stack([refill_w(a, r), 0 * a])))
r2 = go('L-078/R2', '谷底回补 + 管理期货补位', pair(refill_w(W, rf)), lagW(lambda a, r: pair(refill_w(a, r))), private=True, notes='管理期货 = AQR TSMOM 月值缩放到 10% 波动、扣 1.5%/年，月值均摊到日；净值不入库')
go('L-078/R2-nosustain', 'R2 去掉「续持」条件', pair(refill_w(W, rn)), None, private=True)
go('L-078/R1-nosustain', '只回补，去掉「续持」条件', np.column_stack([refill_w(W, rn), 0 * W]), None)

# 逐段回补与 2008 依赖
d = res['L-078/R2'][2].index; sR, sE, sB, sR1 = (res[f'L-078/{k}'][0] for k in ('R2', 'E1', 'B', 'R1')); b = res['L-078/R2'][1]
ep = []; i = 0
while i < len(rf):
    if rf[i]:
        j = i
        while j + 1 < len(rf) and rf[j + 1]: j += 1
        a, z = M.day(hold[i]) - M.day(hold[0]), (M.day(hold[j] + 1) if j + 1 < len(hold) else M.end(END)) - M.day(hold[0])
        ep.append(dict(months=f'{hold[i]}…{hold[j]}', n=j - i + 1, R2_over_E1=float(sR[z] / sR[a] / (sE[z] / sE[a]) - 1), R1_over_B=float(sR1[z] / sR1[a] / (sB[z] / sB[a]) - 1), spx=float(b[z] / b[a] - 1))); i = j
    i += 1
yrs = (d[-1] - d[0]).days / 365.25; lg = np.log(np.array([1 + e['R1_over_B'] for e in ep]))
def ann(lo, hi, X, Y): i, j = d.searchsorted(pd.Timestamp(lo)), d.searchsorted(pd.Timestamp(hi), side='right') - 1; return float((np.log(X[j] / X[i]) - np.log(Y[j] / Y[i])) / yrs)
r2['extra'].update(episodes=ep, refill_logadv_per_year_total=float(lg.sum() / yrs), refill_logadv_per_year_best=float(lg.max() / yrs), signal_months=[str(m) for m in sg.index[sg.S] if m >= pd.Period('1973-01') and m <= pd.Period('2026-11')],
    adv_vs_B_per_year=dict(total=float(np.log(sR[-1] / sB[-1]) / yrs), in_2007_07_2009_12=ann('2007-07-01', '2009-12-31', sR, sB), refill_part_2009=ann('2009-01-01', '2010-06-30', sR1, sB), mf_part_2008=ann('2007-07-01', '2009-06-30', sE, sB)),
    drop_2008_vs_B=splice(sR, sB, d, (d.searchsorted(pd.Timestamp('2007-10-09')), d.searchsorted(pd.Timestamp('2009-12-31')))), vs_B=cmp(sR, sB, d), vs_E1=cmp(sR, sE, d), R1_vs_B=cmp(sR1, sB, d))
for e in ep: print('  回补段', e)
# 回补信号单独平移：档位与管理期货不动
if not A.quick:
    bk = res['L-078/R2'][2]; Sx = sg.S.reindex(pd.period_range('1986-06', '2026-04', freq='M')).to_numpy(bool); per = pd.period_range('1986-06', '2026-04', freq='M'); act = np.log(sR[-1]); vals = []
    for k in range(1, len(Sx)):
        g2 = sg.copy(); g2.loc[per, 'S'] = np.roll(Sx, k); vals.append(np.log(bk.run(pair(refill_w(W, refill_months(g2, hold))))[-1]))
    r2['extra']['refill_only_shift_p_cagr'] = float((1 + np.sum(np.array(vals) >= act - 1e-12)) / (1 + len(vals)))
# 费率压力
fe = {}
for f_ in (.0, .015, .03, .045, .06):
    Rx = np.nan_to_num(np.column_stack([M.eq[:, 0], mf_daily(M, f_)])); bk = Book(M.d, Rx, M.c, res['L-078/R2'][2].ex, M.end(END), .0005, .0005); fe[f'{f_:.3f}'] = dict(R2=cmp(bk.run(pair(refill_w(W, rf))), b, d), E1=cmp(bk.run(E1), b, d))
r2['extra']['mf_fee_stress'] = fe

# ---------- 管理期货实盘复核 ----------
def rawy(n): r = json.load(open(REPO / f'data-raw/managed-futures/raw/yahoo-{n}-1d.json'))['chart']['result'][0]; s = pd.Series(r['indicators']['adjclose'][0]['adjclose'], pd.DatetimeIndex([pd.Timestamp(dt.datetime.fromtimestamp(x, NY).date()) for x in r['timestamp']]), dtype=float).dropna(); return s.loc[:CUT]
me = lambda s: s.groupby(s.index.to_period('M')).last().pct_change().dropna()
mm = lambda x: (1 + pd.Series(x, M.d)).groupby(M.m).prod() - 1
ts = mm(np.nan_to_num(mf)).loc['1987-01':'2026-05']; rfm = mm(M.c); ov = {}
F = {n: me(yahoo(n)['adj'] if n in ('DBMF', 'KMLM') else rawy(n)) for n in ('DBMF', 'KMLM', 'CTA', 'AQMIX', 'ASFYX', 'WTMF', 'RYMFX', 'PQTIX')}; F['DBMF+KMLM'] = ((F['DBMF'] + F['KMLM']) / 2).dropna()
for n, x in F.items():
    x = x.loc['2021-01':] if n == 'DBMF+KMLM' else x.iloc[1:] if n == 'DBMF' else x; j = pd.concat([ts, x, rfm], axis=1, keys='afr').dropna(); n_ = len(j); C = lambda z: float((1 + z).prod() ** (12 / n_) - 1); v = j.std() * 12 ** .5; xs = (j.f - j.r); lev = v.a / v.f
    ov[n] = dict(months=n_, start=str(j.index[0]), aqr_cagr=C(j.a), fund_cagr=C(j.f), aqr_vol=float(v.a), fund_vol=float(v.f), corr=float(j.a.corr(j.f)), extra_drag_same_vol=float((j.a - j.r).mean() * 12 - xs.mean() * 12 * lev), aqr_mdd=mdd(np.r_[1, (1 + j.a).cumprod()]), fund_mdd=mdd(np.r_[1, (1 + j.f).cumprod()]))
    print('  MF', n, {k: (round(v, 4) if isinstance(v, float) else v) for k, v in ov[n].items()})
r2['extra']['mf_live_check'] = ov
# 用实盘基金替换重叠期：2021-01 起 DBMF/KMLM 各半日收益，延伸到 2026-11-30
live = (on_calendar(yahoo('DBMF')['adj'].pct_change(), M.d) + on_calendar(yahoo('KMLM')['adj'].pct_change(), M.d)).to_numpy() / 2; mfl = np.where(M.d >= pd.Timestamp('2021-01-01'), live, mf); RL = np.nan_to_num(np.column_stack([M.eq[:, 0], mfl]))
sl = pd.period_range('1986-12', '2026-10', freq='M'); Wl = w.reindex(sl).to_numpy(); el = refill_w(Wl, refill_months(sg, sl + 1))
r, *_ = monthly(M, 'L-078/R2-live2021' + tg, 'R2，2021 年起管理期货用 DBMF/KMLM 实盘', sl, pair(el), '2026-11-30', .0005, .0005, R=RL, eqcol=lambda bk, X: X[:, 0].mean(), private=True, seg_extra=('2010+', '2021+'), plac=False, nboot=NB); out.append(r)
# R1 长窗口
s7 = pd.period_range('1973-01', '2026-10', freq='M'); W7 = w.reindex(s7).to_numpy(); r7 = refill_months(sg, s7 + 1)
r, *_ = monthly(M, 'L-078/R1-1973' + tg, '只回补（1973 起，到 2026-11）', s7, refill_w(W7, r7), '2026-11-30', .0005, .0005, plac=not A.quick, nboot=NB,
     alts=lambda bk: [('现行 v2.2', Book(M.d, M.eq, M.c, bk.ex, bk.end, .0005, .0005).run(W7))]); out.append(r)

# ---------- K2 ----------
K = kf('12_Industry_Portfolios', True).drop(columns='Other'); Km = kf('12_Industry_Portfolios', False).drop(columns='Other'); cols = list(K.columns)
nd = pd.Series(1, M.d).groupby(M.m).transform('sum').to_numpy()
sec = np.column_stack([on_calendar(K[c], M.d) for c in cols]) - .001 / 12 / nd[:, None]; pick = pd.DataFrame(top3(mom_s1(Km).fillna(-9).to_numpy(), cols), Km.index)
RK = np.nan_to_num(np.column_stack([sec, mf])); rate = np.r_[np.full(11, .001), .0005]
def kw_(W, sm_, s): P = pick.reindex(sm_).to_numpy(); return np.column_stack([P * W[:, None], s])
kb = dict(rate=rate, cash_rate=.0005, end=END, R=RK, eqcol=lambda bk, X: X[:, :11].sum(1).mean(), seg_extra=('2010+',), private=True, nboot=NB, plac=not A.quick)
fk = kf('F-F_Research_Data_Factors', True); mk = on_calendar(fk['Mkt-RF'] + fk['RF'], M.d).fillna(0).to_numpy()
al = lambda bk: [('现行 v2.2（同口径）', Book(M.d, M.eq, M.c, bk.ex, bk.end, .0005, .0005).run(W)), ('Ken French 全市场', np.cumprod(np.r_[1, 1 + mk[bk.a + 1:bk.end + 1]])), ('板块轮动 S1 满仓', Book(M.d, RK, M.c, bk.ex, bk.end, rate, .0005).run(kw_(np.ones(len(sm)), sm, 0 * W)))]
Wd = w.reindex(sm - 1).to_numpy(); Pd = pick.reindex(sm - 1).to_numpy()
for id, nm, s, sd in (('L-077/K2', '板块轮动 + 管理期货（KF 行业）', np.minimum(.15, 1 - W), np.minimum(.15, 1 - Wd)), ('L-077/K1', '板块轮动，不加管理期货（KF 行业）', 0 * W, 0 * W)):
    r, *_ = monthly(M, id + tg, nm, sm, kw_(W, sm, s), W_delay=np.column_stack([Pd * Wd[:, None], sd]), alts=al, notes='板块腿 0.10% + 0.1%/年（L-037 原规则），管理期货与现金腿 0.05%', **kb); out.append(r)
S9 = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']; X = {c: yahoo(c)['adj'] for c in S9}; Xm = pd.DataFrame({c: X[c].groupby(X[c].index.to_period('M')).last().pct_change() for c in S9}).iloc[1:]
sec9 = np.column_stack([on_calendar(X[c].pct_change(), M.d) for c in S9]); sm9 = pd.period_range('1999-12', '2026-10', freq='M'); W9 = w.reindex(sm9).to_numpy(); P9 = pd.DataFrame(top3(mom_s1(Xm).fillna(-9).to_numpy(), S9), Xm.index).reindex(sm9).to_numpy()
r, *_ = monthly(M, 'L-077/K2-ETF' + tg, '板块轮动 + 管理期货（9 只 SPDR；2021 起 DBMF/KMLM）', sm9, np.column_stack([P9 * W9[:, None], np.minimum(.15, 1 - W9)]), '2026-11-30', .0005, .0005, R=np.nan_to_num(np.column_stack([sec9, mfl])), eqcol=lambda bk, X: X[:, :9].sum(1).mean(), private=True,
     seg_extra=('2010+', '2021+'), nboot=NB, plac=not A.quick, alts=lambda bk: [('现行 v2.2（同口径）', Book(M.d, M.eq, M.c, bk.ex, bk.end, .0005, .0005).run(W9))]); out.append(r)
json.dump(out, open(f'/private/tmp/bwrb/us/part_b{tg}.json', 'w'), ensure_ascii=False, indent=1)
