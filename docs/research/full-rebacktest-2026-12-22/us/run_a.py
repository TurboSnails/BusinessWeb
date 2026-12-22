"""L-007、CAP80、L-027、恒定仓位、持有标普、L-069。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
M = Mkt(); mac = Macro(); t = mac.run(); out = []; END = '2026-11-30'
sm = t.index[:-1]; w = EXPO[t.tier.astype(int)][:-1]                    # 信号月 1973-01…2026-10
SE = ('1988+', '2000+', '2011+')
def const(x):
    def f(bk):
        o = Book(M.d, M.eq, M.c, bk.ex, bk.end, .0005); return [(f'恒定 {int(y*100)}%', o.run(np.full(len(bk.ex), y))) for y in x]
    return f
kw = dict(rate=.001, nth=3, alts=const((.6, .7, .8)), seg_extra=SE)
r, s22, b22, bk = monthly(M, 'L-007/v2.2', '宏观攻守 v2.2', sm, w, END, notes='次月第 3 个交易日收盘调到目标，每月再平衡；单边 0.10%；NFCI 为现行回推版', **kw); out.append(r)
out.append(monthly(M, 'SPEC-CAP80', '宏观攻守 v2.2 × 0.8', sm, w * .8, END, notes='同上，仓位 × 0.8', **kw)[0])
# 单独十个月均线
P = mac.P; ma = P.rolling(10).mean(); w10 = np.where((P < ma).reindex(sm), .70, .85); k5 = dict(rate=.0005, seg_extra=SE)
out.append(monthly(M, 'L-027/MA10', '单独十个月均线（85% / 70%）', sm, w10, END, alts=const((.7, .8, .85)), notes='月均价 < 含当月 10 个月均值 → 70%，否则 85%；次月首个交易日收盘成交', **k5)[0])
sl = pd.period_range('1928-09', '2026-10', freq='M')
out.append(monthly(M, 'L-027/MA10-1928', '单独十个月均线（长窗口）', sl, np.where((P < ma).reindex(sl), .70, .85), END, alts=const((.8,)), rate=.0005, seg_extra=('1973+',), notes='1928-12 起；1988 前为 ^GSPC + 席勒股息')[0])
out.append(monthly(M, 'L-027/MA10-100-70', '十个月均线（100% / 70%，敏感性）', sm, np.where((P < ma).reindex(sm), .70, 1.0), END, notes='非原规则，只作对照', **k5)[0])
for x in (1.0, .6, .7, .8):
    out.append(monthly(M, 'HOLD/SPX' if x == 1 else f'CONST/{int(x*100)}', '一直持有标普' if x == 1 else f'恒定 {int(x*100)}%', sm, np.full(len(sm), x), END, plac=False, notes='每月首个交易日再平衡', **k5)[0])

# ---- 敏感性：v2.2 的每个未写死的选择，以及发布时点核查 ----
base = t.tier.to_numpy(); sens = {}
V = {'主口径': {}, 'NFCI 用 ALFRED 当时版本（2011-05 / 2013-01 起）': dict(nfci='realtime'), '完全不用 NFCI': dict(nfci='none'), '2000 前核心 PCE 用 m−1': dict(pce_lag=1), '利率月均值全部晚一个月': dict(rates_lag=1),
     '百分位用「严格小于」': dict(pct='lt'), '初请低点用 53 周': dict(claims_win=53), '10年−3个月用债券等价收益率': dict(rate10y3m='bey'), '不做修复确认': dict(no_repair=True)}
def one(W, **k):
    ex = np.array([M.day(m + 1, 3) for m in sm]); b = Book(M.d, M.eq, M.c, ex, M.end(END), .001); return b.run(W), b
for k, o in V.items():
    x = mac.run(**o).tier.to_numpy(); s, b = one(EXPO[x.astype(int)][:-1]); sens[k] = {**{a: stats(s, b.index)[a] for a in ('cagr', 'mdd')}, **judge(stats(s, b.index), stats(b22, b.index)), 'tier_months_changed': int((x != base).sum())}
pre = mac.run(nfci='none').tier.to_numpy().copy(); mix = np.where(t.index < pd.Period('2011-05'), pre, base); s, b = one(EXPO[mix.astype(int)][:-1])
sens['2011-05 前不用 NFCI，之后用'] = {**{a: stats(s, b.index)[a] for a in ('cagr', 'mdd')}, **judge(stats(s, b.index), stats(b22, b.index)), 'tier_months_changed': int((mix != base).sum())}
for nm, nth in (('次月首个交易日成交', 1), ('次月第 5 个交易日成交', 5)):
    bb = Book(M.d, M.eq, M.c, np.array([M.day(m + 1, nth) for m in sm]), M.end(END), .001); s = bb.run(w); q = np.cumprod(np.r_[1, 1 + M.eq[bb.a + 1:bb.end + 1, 0]]); sens[nm] = {k: v for k, v in cmp(s, q, bb.index).items() if k in ('cagr', 'mdd', 'd_cagr', 'd_mdd', 'pass')}
ch = np.r_[True, np.diff(w) != 0]; bb = Book(M.d, M.eq, M.c, np.array([M.day(m + 1, 3) for m in sm])[ch], M.end(END), .001); s = bb.run(w[ch]); sens['只在换档时交易（平时漂移）'] = {**{a: stats(s, bb.index)[a] for a in ('cagr', 'mdd')}, **judge(stats(s, bb.index), stats(b22, bb.index))}
out[0]['extra'] = dict(sensitivity=sens, tier_months={NAMES[i]: int((base == i).sum()) for i in range(5)}, tier_changes=int((np.diff(base) != 0).sum()))
for k, v in sens.items(): print(f"  {k:36s} {v['cagr']*100:6.2f} {v['mdd']*100:7.2f} d {v['d_cagr']*100:+.2f} {v['d_mdd']*100:+.2f} {v['pass']} 改变档位月数 {v.get('tier_months_changed','')}")

# ---- L-069 ----
g, si = yahoo('GCF')['close'], yahoo('SIF')['close']; ra = (g / si).dropna(); rk = ra.rolling(2520, min_periods=1260).apply(lambda x: (x <= x[-1]).mean(), raw=True)
vix = yahoo('VIX')['close']; q = pd.concat([rk, vix], axis=1, keys='rv').dropna(); st = (q.r >= .9) & (q.v >= 30); new = st.index[st & ~st.shift(1, fill_value=False)]
spy, slv = yahoo('SPY'), yahoo('SLV'); d = spy.loc['2005-09-22':].index; f = lambda x: pd.DataFrame(dict(o=x.open * x.adj / x.close, c=x.adj)).reindex(d)
Y, L = f(spy), f(slv); rY, rL = Y.c.pct_change().fillna(0).to_numpy(), L.c.pct_change().fillna(0).to_numpy()
oY, iY = (Y.o / Y.c.shift(1) - 1).to_numpy(), (Y.c / Y.o - 1).to_numpy(); oL, iL = (L.o / L.c.shift(1) - 1).to_numpy(), (L.c / L.o - 1).to_numpy()
trades = []; busy = pd.Timestamp('1900')
for x in new:
    i = d.searchsorted(x, side='right')
    if i >= len(d) or x < d[0] or np.isnan(L.c.iloc[i]) or x < busy: continue
    due = d[i] + pd.DateOffset(months=2); j = d.searchsorted(due); trades.append((x, i, min(j, len(d) - 1), due)); busy = d[min(j, len(d) - 1)]
# 主口径（manager 2026-12-22 裁定，按规则原文）：信号次日收盘换入、到期日收盘换出，每边 0.10%。开盘成交只作敏感性。
def path(tr, c=.001, mode='close', lag=0):
    r = rY.copy()
    for _, i, j, due in tr:
        i += lag
        if mode == 'open': r[i] = (1 + oY[i]) * (1 - 2 * c) * (1 + iL[i]) - 1
        else: r[i] = (1 + rY[i]) * (1 - 2 * c) - 1
        r[i + 1:j + 1] = rL[i + 1:j + 1]
        if d[j] >= due: r[j] = (1 + rL[j]) * (1 - 2 * c) - 1
    return np.cumprod(1 + r)
def mix_path(c=.0005):                                    # 只把第一笔（2008-09-17）改成收盘买入，其余仍按开盘
    a, q = path(trades, c, 'open'), path(trades, c); i = trades[0][1]; ra = np.r_[1, a[1:] / a[:-1]]; ra[i] = q[i] / q[i - 1]; return np.cumprod(ra)
c = M.cash.reindex(d).fillna(0).to_numpy()[1:]; s = path(trades); b = np.cumprod(1 + rY); sp = np.cumprod(1 + M.tr.reindex(d).fillna(0).to_numpy()); sp /= sp[0]
h = np.zeros(len(d), bool)
for _, i, j, _d in trades: h[i + 1:j + 1] = True
a0 = d.searchsorted(pd.Timestamp('2006-05-01')); T = len(d) - a0
def shp(k):
    z = h.copy(); z[a0:] = np.roll(h[a0:], k); r = np.where(z, rL, rY); sw = np.r_[False, z[1:] != z[:-1]]; return np.cumprod(1 + r - np.where(sw, 2 * .001, 0))
rng = np.random.default_rng(7); tr = [dict(signal=str(x.date()), buy=str(d[i].date()), sell=str(d[j].date()), slv=float(L.c.iloc[j] / L.c.iloc[i] * (1 - .002) ** 2 - 1), spy=float(Y.c.iloc[j] / Y.c.iloc[i] - 1), vix=float(q.v[x]), pct=float(q.r[x])) for x, i, j, _d in trades]
ex = [z['slv'] - z['spy'] for z in tr]
r = report('L-069/silver2m', '金银比+VIX 双高买白银两个月，平时持有标普', d, s, b, c, bench='SPY（含息）', alts=[('^SP500TR', sp)], cost2=path(trades, .002), delay=path(trades, lag=1), weight=h.astype(float), exposure=1.0,
           turnover=2 * len(trades) / ((d[-1] - d[0]).days / 365.25), placebo=(shp(int(k)) for k in rng.choice(np.arange(5, T - 5), 2000, replace=False)), seg_extra=('2011+',), notes='信号次日收盘卖 SPY 买 SLV，满两个月的首个交易日收盘换回；每边 0.10%；weight = 白银占比；冻结后按 manager 裁定由次日开盘改为次日收盘', extra=dict(trades=tr, n=len(tr), slv_wins=int(sum(e > 0 for e in ex)), mean_excess=float(np.mean(ex)), median_excess=float(np.median(ex)), mean_excess_drop_best=float((sum(ex) - max(ex)) / (len(ex) - 1))))
r['extra']['open_fill_0.05pct（冻结时的主口径）'] = cmp(path(trades, .0005, 'open'), b, d); r['extra']['open_fill_0.1pct'] = cmp(path(trades, .001, 'open'), b, d); r['extra']['open_fill_first_trade_at_close'] = cmp(mix_path(), b, d); out.append(r)
for x in tr: print('  ', x)
print({k: v for k, v in r['extra'].items() if k != 'trades'})
json.dump(out, open('/private/tmp/bwrb/us/part_a.json', 'w'), ensure_ascii=False, indent=1)
