"""冻结之后才写：旧口径复现与逐步桥接。旧档位 = robustness-2026-11-25/inputs.json 的 pageFinal。只输出汇总数字。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
M = Mkt(); N = {'defense': 0, 'lean-defense': 1, 'neutral': 2, 'lean-offense': 3, 'offense': 4}
x = json.load(open(REPO / 'docs/research/robustness-2026-11-25/inputs.json'))['realtime']; old = pd.Series([EXPO[N[r['pageFinal']]] for r in x], pd.PeriodIndex([r['d'] for r in x], freq='M'))
t = Macro().run(); new = pd.Series(EXPO[t.tier.astype(int)], t.index); old.index.name = 'm'; old.to_frame('w').to_csv('/private/tmp/bwrb/us/old_tiers.csv')
OUT = {}; f2 = lambda s: f"{s['cagr']*100:6.2f}% /{s['mdd']*100:7.2f}%"
def put(k, step, s): OUT.setdefault(k, {})[step] = dict(cagr=s['cagr'], mdd=s['mdd'], mdd_monthly=s.get('mdd_monthly', s['mdd'])); print(f"{k:12s} {step:44s} {f2(s)}  月末回撤 {OUT[k][step]['mdd_monthly']*100:7.2f}%", flush=True)
# ---- L-007 / CAP80：只换档位 ----
sm = t.index[:-1]; ex = np.array([M.day(m + 1, 3) for m in sm])
for nm, w in (('新档位', new), ('旧档位', old)):
    for id, c in (('L-007', 1), ('CAP80', .8)):
        W = w.reindex(sm).to_numpy(); ok = np.isfinite(W); b = Book(M.d, M.eq, M.c, ex[ok], M.end('2026-11-30'), .001); put(id, nm, stats(b.run(W[ok] * c), b.index))
# ---- 月度引擎：月末成交（收益月 t 用信号月 t−1），KF 大盘 + KF RF，与旧研究同口径 ----
F = kf('F-F_Research_Data_Factors', False); mk, rf = F['Mkt-RF'] + F['RF'], F['RF']; tsm = aqr_tsmom(); sd = tsm.rolling(60, min_periods=24).std(ddof=1) * 12 ** .5; mf = rf + ((.10 / sd).clip(upper=3).shift(1) * tsm) - .015 / 12
spm = (1 + M.tr).groupby(M.m).prod() - 1; csm = (1 + M.cash).groupby(M.m).prod() - 1
def mrun(a, z, R, cash, W, rate, crate=0.):
    """R: DataFrame（月 × 资产）；W: 收益月 × 资产。年数按月数 / 12（旧口径）。"""
    ix = pd.period_range(a, z, freq='M'); X = np.vstack([np.zeros(R.shape[1]), R.reindex(ix).to_numpy()]); c = np.r_[0, cash.reindex(ix).to_numpy()]; n = len(ix)
    b = Book(pd.period_range(pd.Period(a) - 1, z, freq='M').to_timestamp('M').normalize(), X, c, np.arange(n), n, rate, crate); v = b.run(W); return dict(cagr=float(v[-1] ** (12 / n) - 1), mdd=mdd(v))
sg = refill_signals(M.p); h = pd.period_range('1987-01', '2026-05', freq='M'); rfm = refill_months(sg, h)
Km = kf('12_Industry_Portfolios', False).drop(columns='Other'); cols = list(Km.columns); P1 = pd.DataFrame(top3(mom_s1(Km).fillna(-9).to_numpy(), cols), Km.index); P2_ = pd.DataFrame(top3(mom_s2(Km).fillna(-9).to_numpy(), cols), Km.index)
mm15 = lambda e: np.minimum(.15, 1 - e)
def r2set(w):
    W = w.reindex(h - 1).to_numpy(); e = np.where(rfm, 1., W); return {'B': (W, 0 * W), 'E1': (W, mm15(W)), 'R1': (e, 0 * e), 'R2': (e, mm15(e)), 'K1': (W, 0 * W), 'K2': (W, mm15(W))}
for step, w, eq, cash in (('旧口径复现：旧档位·KF·月末成交', old, mk, rf), ('+ 换新档位', new, mk, rf), ('+ 换标普全收益与 3 个月国库券', new, spm, csm)):
    for k, (e, s) in r2set(w).items():
        if k[0] == 'K':
            sec = Km - .001 / 12; R = pd.concat([sec, mf - rf + cash], axis=1); W = np.column_stack([P1.reindex(h - 1).to_numpy() * e[:, None], s]); put(k, step, mrun('1987-01', '2026-05', R, cash, W, np.r_[np.full(11, .001), .0005], .0005))
        else: put(k, step, mrun('1987-01', '2026-05', pd.concat([eq, mf - rf + cash], axis=1), cash, np.column_stack([e, s]), .0005, .0005))
put('标普/大盘', 'KF 大盘 1987-01…2026-05', mrun('1987-01', '2026-05', mk.to_frame(), rf, np.ones((len(h), 1)), 0)); put('标普/大盘', '标普全收益 1987-01…2026-05', mrun('1987-01', '2026-05', spm.to_frame(), csm, np.ones((len(h), 1)), 0))
# ---- S1 / S2 ----
hs = pd.period_range('1927-07', '2026-09', freq='M')
for k, P in (('S1', P1), ('S2', P2_)):
    put(k, '旧口径复现：1927-07…2026-09 月末成交', mrun('1927-07', '2026-09', Km - .001 / 12, rf, P.reindex(hs - 1).to_numpy(), .001))
    h2 = pd.period_range('1928-01', '2026-10', freq='M'); put(k, '+ 窗口改为 1928-01…2026-10', mrun('1928-01', '2026-10', Km - .001 / 12, rf, P.reindex(h2 - 1).to_numpy(), .001))
S9 = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']; X = {c: yahoo(c)['adj'] for c in S9}; Xm = pd.DataFrame({c: X[c].groupby(X[c].index.to_period('M')).last().pct_change() for c in S9}).iloc[1:]
sec9 = np.nan_to_num(np.column_stack([on_calendar(X[c].pct_change(), M.d) for c in S9]))
for k, f in (('S1-ETF', mom_s1), ('S2-ETF', mom_s2)):
    P = pd.DataFrame(top3(f(Xm).fillna(-9).to_numpy(), S9), Xm.index)
    for z in ('2026-09', '2026-11'): hh = pd.period_range('2000-01', z, freq='M'); put(k, ('旧口径复现' if z == '2026-09' else '+ 窗口') + f'：2000-01…{z} 月末成交', mrun('2000-01', z, Xm, csm, P.reindex(hh - 1).to_numpy(), .0005))
    s9 = pd.period_range('1999-12', '2026-10', freq='M')
    for nth in (1, 2, 3): b = Book(M.d, sec9, M.c, np.array([M.day(m + 1, nth) for m in s9]), M.end('2026-11-30'), .0005); put(k, f'次月第 {nth} 个交易日成交（日净值）', stats(b.run(P.reindex(s9).to_numpy()), b.index))
    exm = np.array([M.day(m + 1) - 1 for m in s9]); b = Book(M.d, sec9, M.c, exm, M.end('2026-11-30'), .0005); put(k, '信号月最后一个交易日成交（日净值）', stats(b.run(P.reindex(s9).to_numpy()), b.index))
# ---- P2 ----
bl = kf49_blocks(); vw = bl['vw']; names = list(vw.columns); sdv = vw.rolling(36, min_periods=36).std(ddof=1); o = sorted(range(49), key=lambda i: names[i]); L = np.zeros(sdv.shape)
for r in range(len(sdv)):
    v = sdv.iloc[r].to_numpy(); L[r, sorted([i for i in o if np.isfinite(v[i])], key=lambda i: v[i])[:10]] = .1
L = pd.DataFrame(L, sdv.index); cap = (bl['firms'] * bl['size']).shift(1).where(vw.notna()); m49 = (vw * cap).sum(1) / cap.sum(1)
for k, a, z in (('P2-1934', '1934-01', '1972-12'), ('P2-1973', '1973-01', '2026-09')):
    hh = pd.period_range(a, z, freq='M'); W = np.column_stack([np.full(len(hh), .7), .3 * L.reindex(hh - 1).to_numpy()])
    for nm, core in (('旧口径复现：核心 = 49 行业市值加权', m49), ('+ 核心换成 KF 全市场', mk)): put(k, nm, mrun(a, z, pd.concat([core, (vw - .0015 / 12).fillna(0)], axis=1), csm, W, .001))
    put(k, '基准 49 行业市值加权', mrun(a, z, m49.to_frame(), csm, np.ones((len(hh), 1)), 0))
json.dump(OUT, open('/private/tmp/bwrb/us/compare_runs.json', 'w'), ensure_ascii=False, indent=1)
