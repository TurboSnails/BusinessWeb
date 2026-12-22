"""自查：1) 截断检验（把每个数据源砍到信号日，信号不变）；2) 每条策略两个换仓日手工核对；3) 回撤位置。输出 verify.txt。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
import data, common, macro
from common import *
L = []; say = lambda *a: (L.append(' '.join(str(x) for x in a)), print(*a, flush=True))
M = Mkt(); T = pd.read_csv(HERE / 'series/v22-tiers.csv', index_col=0); T.index = pd.PeriodIndex(T.index, freq='M'); sg = refill_signals(M.p)
Km = kf('12_Industry_Portfolios', False).drop(columns='Other'); cols = list(Km.columns); S1 = top3(mom_s1(Km).fillna(-9).to_numpy(), cols); S2 = top3(mom_s2(Km).fillna(-9).to_numpy(), cols)
vw = kf49_blocks()['vw']; sd = vw.rolling(36, min_periods=36).std(ddof=1)
# 1) 截断
rng = np.random.default_rng(3); ms = sorted(rng.choice(np.arange(len(T) - 1), 14, replace=False)); bad = 0
for i in ms:
    m = T.index[i]; e = m.to_timestamp('M').normalize(); data.CUT = e; macro.CUT = e
    r = macro.Macro().tier(m); s = refill_signals(data.gspc()).iloc[-1]
    a = r['tier'] == T.tier[m]; b = (s == sg.loc[m]).all(); k = Km.loc[:m]; j = Km.index.get_loc(m)
    c = (top3(mom_s1(k).fillna(-9).to_numpy(), cols)[-1] == S1[j]).all() and (top3(mom_s2(k).fillna(-9).to_numpy(), cols)[-1] == S2[j]).all()
    bad += not (a and b and c)
data.CUT = macro.CUT = pd.Timestamp('2026-11-30'); say('截断检验：抽查月份', [str(T.index[i]) for i in ms], '不一致', bad)
ts = aqr_tsmom(); say('AQR 缩放 k 只用 t−1 及以前：2008-10 的 k 手算', round(min(3, .1 / (ts.loc['2003-10':'2008-09'].std(ddof=1) * 12 ** .5)), 6), '实现', round((0.10 / (ts.rolling(60, min_periods=24).std(ddof=1) * 12 ** .5)).clip(upper=3).shift(1)['2008-10'], 6))
say('S 信号月数 1973-03…2026-10：', int(sg.S.loc['1973-03':'2026-10'].sum()))
# 2) 换仓日
def nav(id):
    f = HERE / 'series' / f'{id.replace("/", "_")}.csv'; f = f if f.exists() else PRIV / f.name; x = pd.read_csv(f, index_col=0, parse_dates=True); return x
def hand(id, day, tgt, rate, crate=0.):
    """单一股票腿：漂移后权重 → 交易额 → 费用 → 当日净值，与引擎净值对。"""
    x = nav(id); i = x.index.get_loc(pd.Timestamp(day)); d = x.index[i]; eq = M.tr[d]; c = M.cash[d]; w0 = x.weight.iloc[i - 1]; g = 1 + w0 * eq + (1 - w0) * c; dr = w0 * (1 + eq) / g; t = abs(tgt - dr); fee = t * rate + t * crate
    v = x.strategy.iloc[i - 1] * g * (1 - fee); say(f'  {id} {day}: 前日权重 {w0:.4f} 标普日收益 {eq:+.4%} 漂移到 {dr:.4f} → 目标 {tgt:.2f} 交易 {t:.4f} 费用 {fee:.6%} 手算净值 {v:.6f} 引擎 {x.strategy.iloc[i]:.6f} 差 {v/x.strategy.iloc[i]-1:+.1e}')
for m in ('2008-01', '2020-04'):
    r = T.loc[m]; d = M.d[M.day(pd.Period(m) + 1, 3)]; say('L-007 信号月', m, {k: r[k] for k in ('sahm', 'claims', 'payems', 'indpro', 'hours', 'sprPct', 'spr6', 'nfciC', 'nfciC13', 'ff12', 'ff6', 'curve', 'nfci', 'nfci13', 'real', 'pce12', 'pce6', 'P', 'MA')}); say('   打分', r.scores, '支柱', [round(r[f's_{k}'], 3) for k in ('growth', 'credit', 'money', 'infl')], 'R', r.R, '底子', NAMES[int(r.base)], '熔断后', NAMES[int(r.afterCap)], '均线下', r.below, '修复', r.repair, '→', NAMES[int(r.tier)])
    hand('L-007/v2.2', str(d.date()), EXPO[int(r.tier)], .001); hand('SPEC-CAP80', str(d.date()), .8 * EXPO[int(r.tier)], .001)
P = M.p.groupby(M.m).mean()
for m in ('1987-10', '2022-01'):
    m = pd.Period(m); lo = P[m] < P.loc[m - 9:m].mean(); say(f'L-027 {m}: 月均 {P[m]:.2f} 十月均 {P.loc[m-9:m].mean():.2f} 跌破 {lo}'); hand('L-027/MA10', str(M.d[M.day(m + 1)].date()), .70 if lo else .85, .0005)
for m in ('2009-06', '2020-05'):
    m = pd.Period(m); say(f'L-078 {m} 末：', sg.loc[m].to_dict(), '近 6 月 S', [str(k) for k in sg.index[sg.S] if m - 5 <= k <= m]); f = refill_months(sg, [m + 1])[0]; hand('L-078/R1', str(M.d[M.day(m + 1)].date()), 1.0 if f else EXPO[int(T.tier[m])], .0005, .0005)
def sector(id, m, R, W, rate, cost_leg=None):
    x = nav(id); m = pd.Period(m); i = M.day(m + 1); j = M.day(m); d = M.d[i]; h = W[0] * np.prod(1 + R[j + 1:i + 1], 0); cash = (1 - W[0].sum()) * np.prod(1 + M.c[j + 1:i + 1]); g = h.sum() + cash; tr = np.abs(W[1] - h / g); fee = (tr * rate).sum() + (0 if cost_leg is None else abs((1 - W[1].sum()) - cash / g) * cost_leg)
    v = x.strategy[M.d[j]] * g * (1 - fee); say(f'  {id} {d.date()}: 上月末净值 {x.strategy[M.d[j]]:.6f} 段内增长 {g:.6f} 换手合计 {tr.sum():.4f} 费用 {fee:.6%} 手算 {v:.6f} 引擎 {x.strategy[d]:.6f} 差 {v/x.strategy[d]-1:+.1e}')
nd = pd.Series(1, M.d).groupby(M.m).transform('sum').to_numpy(); K = kf('12_Industry_Portfolios', True).drop(columns='Other'); sec = np.nan_to_num(np.column_stack([on_calendar(K[c], M.d) for c in cols]) - .001 / 12 / nd[:, None]); mf = np.nan_to_num(mf_daily(M))
for m in ('1999-12', '2022-03'):
    p = pd.Period(m); a = Km.loc[p - 11:p - 1]; mo = ((1 + a).prod() - 1).sort_values(ascending=False); say(f'L-037 S1 {m}：t−11…t−1 累计', mo.head(4).round(4).to_dict()); j = Km.index.get_loc(p); W = np.vstack([S1[j - 1], S1[j]]); assert set(np.array(cols)[S1[j] > 0]) == set(mo.index[:3]); sector('L-037/S1', m, sec, W, .001); sector('L-037/S2', m, sec, np.vstack([S2[j - 1], S2[j]]), .001)
    w = [EXPO[int(T.tier[p - 1])], EXPO[int(T.tier[p])]]; RK = np.column_stack([sec, mf]); W2 = np.column_stack([W * np.array(w)[:, None], [min(.15, 1 - z) for z in w]]); sector('L-077/K2', m, RK, W2, np.r_[np.full(11, .001), .0005], .0005)
    f = refill_months(sg, [p, p + 1]); e = [1.0 if f[k] else w[k] for k in (0, 1)]; sector('L-078/R2', m, np.column_stack([M.eq[:, 0], mf]), np.array([[z, min(.15, 1 - z)] for z in e]), .0005, .0005)
for m in ('1949-06', '2008-06'):
    p = pd.Period(m); v = vw.loc[p - 35:p]; v = v.loc[:, v.notna().all()].std(ddof=1).sort_values(); say(f'L-026 P2 {m}：36 月波动最低 10 个', {k: round(z * 100, 2) for k, z in v.head(10).items()}, '第 11 名', v.index[10], round(v.iloc[10] * 100, 2))
# 3) 回撤位置
for f in sorted((HERE / 'series').glob('*.csv')) + sorted(PRIV.glob('L-07*.csv')):
    if 'tiers' in f.name: continue
    x = pd.read_csv(f, index_col=0, parse_dates=True).strategy; dd = x / x.cummax() - 1; lo = dd.idxmin(); say(f'  最大回撤 {f.stem:26s} {dd.min():.2%}  {x.loc[:lo].idxmax().date()} → {lo.date()}')
(HERE / 'verify.txt').write_text('\n'.join(L), encoding='utf8')
