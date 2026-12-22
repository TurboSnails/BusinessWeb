import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-043 cn_multi4 / L-045 hk_vqs52 最小选股回测：月末打分、次日开盘成交、停牌 / 一字板不能成交、退市收益三种假设。用法：s7_factor.py cn|hk"""
from lib import *
import warnings, time; warnings.simplefilter('ignore')
import pyarrow.parquet as pq
FD = ROOT + 'research-py/factor-data/'; mk = sys.argv[1]; T0 = time.time()
Z = np.load(f'/private/tmp/bwrb/alt/{mk}_px.npz', allow_pickle=True); days = pd.DatetimeIndex(Z['days']); codes = Z['codes']; ci = pd.Index(codes); T, N = len(days), len(codes)
CUT = {'cn': '2023-10-31', 'hk': '2023-09-30'}[mk]; assert days[-1] <= pd.Timestamp(CUT)
oa, ca, cl, am, tn, mf, mt, af = (Z[k] for k in ('open_adj', 'close_adj', 'close', 'amount', 'turnover', 'mcap_float', 'mcap_total', 'adj_factor'))
sec = pd.read_parquet(FD + mk + '/securities.parquet').drop_duplicates('code').set_index('code').reindex(codes); lst = sec.list_date.values; dl = sec.delist_date.where(sec.delist_date <= CUT).values
per = days.to_period('M'); ME = np.flatnonzero(np.r_[per[1:] != per[:-1], False])          # 最后一个月没有后续交易日，不出信号
trd = np.isfinite(cl) & np.isfinite(oa)
def fin(items, extra=()):
    c = ['code', 'report_period', 'period_start', 'item', 'value', 'avail_date', 'version'] + list(extra)
    d = pq.read_table(FD + mk + '/fin_pit.parquet', columns=c, filters=[('item', 'in', items), ('avail_date', '<=', pd.Timestamp(CUT))]).to_pandas(); d = d[d.code.isin(set(codes))].copy(); d['i'] = ci.get_indexer(d.code); return d.sort_values(['avail_date', 'version'], kind='stable')
def z(x, ok, sign=1):
    x = np.where(ok, x, np.nan).astype(float); m = np.nanmedian(x); s = 1.4826 * np.nanmedian(np.abs(x - m))
    if s > 0: x = np.clip(x, m - 5 * s, m + 5 * s)
    return sign * (x - np.nanmean(x)) / np.nanstd(x)
def comb(cs):
    A = np.vstack(cs); n = np.isfinite(A).sum(0); return np.where(n >= 2, np.nanmean(A, 0), np.nan)
listed_ok = lambda t: (days[t] - pd.DatetimeIndex(lst)).days >= 175                             # 约 120 个交易日
SC = {}; UN = {}; CW = {}; COMP = {}; SUE_ = {}
if mk == 'cn':
    d = fin(['net_income_parent', 'revenue']); y0 = 1998; q = (d.report_period.dt.year - y0) * 4 + d.report_period.dt.quarter - 1; d['q'] = q
    d = d[(d.q >= 0) & (d.report_period.dt.is_quarter_end) & ((d.period_start.isna()) | (d.period_start.dt.month == 1))]; Q = 4 * 27; X = {k: np.full((N, Q), np.nan) for k in ('net_income_parent', 'revenue')}
    qe = np.array([np.datetime64((pd.Timestamp(y0 + k // 4, 3 * (k % 4) + 3, 1) + pd.offsets.MonthEnd(0))) for k in range(Q)])
    av = d.avail_date.values; it = d.item.values; pi, pq_, pv = d.i.values, d.q.values.astype(int), d.value.values; ptr = 0
    def single(Y): S = Y.copy(); k = np.arange(Q) % 4 != 0; S[:, k] = Y[:, k] - np.roll(Y, 1, 1)[:, k]; return S
    def sue(Y, t):
        S = single(Y); D = S - np.roll(S, 4, 1); D[:, :4] = np.nan; el = np.flatnonzero(qe <= days[t].to_datetime64()); L = np.full(N, -1)
        for k in el[-3:]: L[np.isfinite(S[:, k]) | np.isfinite(Y[:, k])] = k
        age = (days[t].to_datetime64() - qe[np.maximum(L, 0)]).astype('timedelta64[D]').astype(int); ok = (L >= 12) & (age <= 200); w = np.array([D[np.arange(N), np.maximum(L - j, 0)] for j in range(8)]); sd = np.nanstd(w, 0, ddof=1); n = np.isfinite(w).sum(0)
        return np.where(ok & (n >= 4) & (sd > 0), w[0] / sd, np.nan)
    def ttm(Y, t):
        el = np.flatnonzero(qe <= days[t].to_datetime64()); L = np.full(N, -1)
        for k in el[-5:]: L[np.isfinite(Y[:, k])] = k
        I = np.arange(N); L0 = np.maximum(L, 4); fy = L0 - (L0 % 4) - 1; return np.where(L >= 4, np.where(L0 % 4 == 3, Y[I, L0], Y[I, L0] + Y[I, fy] - Y[I, L0 - 4]), np.nan)
    tv = pd.DataFrame(tn).rolling(20, min_periods=15).std().values
    for t in ME:
        while ptr < len(av) and av[ptr] <= days[t].to_datetime64(): X[it[ptr]][pi[ptr], pq_[ptr]] = pv[ptr]; ptr += 1
        ok = trd[t] & listed_ok(t) & np.isfinite(mf[t])
        if ok.sum() < 100: continue
        ok &= mf[t] > np.quantile(mf[t][ok], .30); ni = X['net_income_parent']
        c = [z(sue(ni, t), ok), z(sue(X['revenue'], t), ok), z(tv[t], ok, -1), z(ttm(ni, t) / mt[t], ok)]; SC[t] = comb(c); UN[t] = ok; CW[t] = np.where(ok, mf[t], 0.0); COMP[t] = c
else:
    d = fin(['net_income_parent', 'eps_basic', 'total_equity_parent'], ('currency', 'fx_hkd', 'period_months')); d['m'] = (d.report_period.dt.year - 2000) * 12 + d.report_period.dt.month - 1; d = d[(d.m >= 0)]
    Q = 12 * 24; A = {k: np.full((N, Q), np.nan) for k in ('Y', 'H', 'eY', 'eH', 'eq', 'fx', 'cur')}; cc = {c: i for i, c in enumerate(sorted(d.currency.dropna().unique()))}
    rec = [(a, i, m, itm, v, pm, cc.get(c, -1), fx) for a, i, m, itm, v, pm, c, fx in zip(d.avail_date.values, d.i.values, d.m.values.astype(int), d.item.values, d.value.values, d.period_months.fillna(0).values, d.currency.values, d.fx_hkd.values)]; ptr = 0
    hi = pd.DataFrame(ca).rolling(252, min_periods=120).max().values; am20 = pd.DataFrame(am).rolling(20, min_periods=5).median().values
    lf = np.log(af); jump = np.vstack([np.zeros((1, N)), np.nan_to_num(np.diff(pd.DataFrame(lf).ffill().values, axis=0))]); jump = np.where(np.abs(np.expm1(jump)) > .20, jump, 0); CJ = np.cumsum(jump, 0)
    mend = np.array([np.searchsorted(days, pd.Timestamp(2000 + m // 12, m % 12 + 1, 1) + pd.offsets.MonthEnd(0), 'right') - 1 for m in range(Q)])
    I = np.arange(N)
    for t in ME:
        if days[t] < pd.Timestamp('2006-12-01'):
            continue
        while ptr < len(rec) and rec[ptr][0] <= days[t].to_datetime64():
            _, i, m, itm, v, pm, c, fx = rec[ptr]; ptr += 1
            if itm == 'total_equity_parent': A['eq'][i, m] = v
            elif pm in (12, 6): A[('Y' if pm == 12 else 'H') if itm == 'net_income_parent' else ('eY' if pm == 12 else 'eH')][i, m] = v
            A['cur'][i, m] = c; A['fx'][i, m] = fx
        now = (days[t].year - 2000) * 12 + days[t].month - 1; L = np.full(N, -1)
        for m in range(max(0, now - 10), now + 1): L[np.isfinite(A['Y'][:, m]) | np.isfinite(A['H'][:, m])] = m
        ok_ = (L >= 24); L = np.maximum(L, 40); g = lambda k, m: A[k][I, m]; cur = g('cur', L); same = lambda m: g('cur', m) == cur
        isY = np.isfinite(g('Y', L)); T_ = np.where(isY, g('Y', L), np.where(same(L - 6) & same(L - 12), g('H', L) + g('Y', L - 6) - g('H', L - 12), np.nan)); T_ = np.where(ok_, T_, np.nan)
        roe = np.where((g('eq', L) > 0) & (g('eq', L - 12) > 0) & same(L - 12), T_ / ((g('eq', L) + g('eq', L - 12)) / 2), np.nan)
        sh = np.where(isY, g('Y', L) / g('eY', L), g('H', L) / g('eH', L)); sh = np.where((sh > 0) & np.isfinite(sh), sh, np.nan) * np.exp(CJ[t] - CJ[np.maximum(mend[L], 0), I]); ep = T_ * g('fx', L) / (sh * cl[t])
        S = np.where(np.isfinite(A['H']), A['H'], np.nan); yy = A['Y'] - np.roll(A['H'], 6, 1); yy[:, :6] = np.nan; yy = np.where(A['cur'] == np.roll(A['cur'], 6, 1), yy, np.nan); S = np.where(np.isfinite(A['Y']), yy, S)
        D = np.where(A['cur'] == np.roll(A['cur'], 12, 1), S - np.roll(S, 12, 1), np.nan); D[:, :12] = np.nan; w = np.array([D[I, L - 6 * j] for j in range(6)]); sd = np.nanstd(w, 0, ddof=1); su = np.where(ok_ & (np.isfinite(w).sum(0) >= 4) & (sd > 0), w[0] / sd, np.nan)
        ok = trd[t] & listed_ok(t) & (cl[t] >= 1); cov = np.isfinite(mf[t][ok]).mean() if ok.any() else 0; size = mf[t] if cov > .5 else am20[t]; size = np.where(ok & np.isfinite(size), size, -1)
        ok &= size > 0; k = np.argsort(-size, kind='stable')[:500]; u = np.zeros(N, bool); u[k] = True; ok &= u
        if ok.sum() < 100: continue
        c = [z(ep, ok), z(roe, ok), z(su, ok), z(ca[t] / hi[t], ok)]; SC[t] = comb(c); SUE_[t] = su; UN[t] = ok; CW[t] = np.where(ok, size, 0.0); COMP[t] = c
print('scores', time.time() - T0, len(SC), days[min(SC)], '池', np.mean([u.sum() for u in UN.values()]), '有分', np.mean([np.isfinite(SC[t][UN[t]]).mean() for t in SC]), '成分覆盖', np.mean([[np.isfinite(c[UN[t]]).mean() for c in COMP[t]] for t in SC], 0).round(3))
CA = pd.DataFrame(ca).ffill().values; last = np.array([np.flatnonzero(np.isfinite(cl[:, j]))[-1] if np.isfinite(cl[:, j]).any() else -1 for j in range(N)])
dead = np.isfinite(dl.astype('datetime64[D]').astype(float)) if False else ~pd.isna(dl)
buyb = Z['limit_up_oneword'] if mk == 'cn' else np.zeros((T, N), bool); selb = Z['limit_down_oneword'] if mk == 'cn' else buyb
def stamp(d):
    s = str(d.date())
    if mk == 'cn': return (.003, .003) if s < '2008-04-24' else (.001, .001) if s < '2008-09-19' else (0, .001) if s < '2023-08-28' else (0, .0005)
    x = .0013 if '2021-08-01' <= s <= '2023-11-16' else .001; return x, x
FEE = {'cn': .00026, 'hk': .0004}[mk]                                                                # 佣金过户（单边）
# 滑点（单边）：港股主口径按成交前 20 日成交额中位数分档（2026-12-22 裁定，与 factorlab 默认相同），固定 0.15% 作敏感性；A 股主口径固定 0.10%，分档作敏感性
TIER = {'cn': ((1e9, .0005), (2e8, .001), (5e7, .002), (0., .004)), 'hk': ((5e8, .0008), (1e8, .0015), (2e7, .003), (0., .006))}[mk]; FLAT = {'cn': .001, 'hk': .0015}[mk]; MAIN = {'cn': FLAT, 'hk': None}[mk]
ADV = pd.DataFrame(am).rolling(20, min_periods=10).median().shift(1).values
def slip(d, flat):
    if flat is not None: return np.full(N, flat)
    a = np.nan_to_num(ADV[d]); o = np.full(N, TIER[-1][1])
    for th, x in reversed(TIER): o = np.where(a >= th, x, o)
    return o
def sim(W, start, delist=-1.0, mult=1.0, lag=0, flat=MAIN):
    """W: {信号日 t: 目标权重向量}。t+1+lag 日开盘成交；买入排除当日无行情 / 一字涨停（名额内重新等分），卖不出的继续持有。"""
    ts = [t for t in sorted(W) if t >= start and t + 1 + lag < T]; ex = {t + 1 + lag: t for t in ts}; s0 = ts[0] + 1 + lag; pos = np.zeros(N); cash = 1.0; nav = np.empty(T - s0 + 1); nav[0] = 1; to = []; stuck = 0; dn = 0; paid = 0.0
    for d in range(s0, T):
        tr = trd[d]
        if d in ex:
            on = np.where(tr, oa[d] / CA[d - 1], 1.0); on = np.nan_to_num(on, nan=1.0); pos *= on; tot = pos.sum() + cash; tg = W[ex[d]].copy(); tg[~tr | buyb[d]] = np.where(pos[~tr | buyb[d]] > 0, 0, 0)
            keep = (pos > 0) & (~tr | selb[d]); stuck += int((keep & (W[ex[d]] == 0)).sum()); lock = pos[keep].sum(); fr = tot - lock; tg[keep] = 0; tg = tg / tg.sum() * fr if tg.sum() > 0 else tg; dv = tg - np.where(keep, 0, pos); buy, sell = dv[dv > 0].sum(), -dv[dv < 0].sum(); sb, ss = stamp(days[d]); sl_ = slip(d, flat); cost = mult * (buy * (FEE + sb) + sell * (FEE + ss) + (np.abs(dv) * sl_).sum()); paid += cost / tot; sc = 1 - cost / max(tg.sum(), 1e-12)
            pos = np.where(keep, pos, tg * sc); cash = tot - lock - tg.sum(); to.append((buy + sell) / 2 / tot); pos *= np.nan_to_num(np.where(tr, ca[d] / oa[d], 1.0), nan=1.0)
        else: pos *= np.nan_to_num(np.where(tr, CA[d] / CA[d - 1], 1.0), nan=1.0)
        x = (pos > 0) & dead & (last < d) & (dl <= days[d].to_datetime64())
        if x.any(): dn += int(x.sum()); cash += pos[x].sum() * (1 + delist); pos[x] = 0
        nav[d - s0 + 1] = pos.sum() + cash
    ds = days[s0 - 1:]; return ds, nav[1:] / nav[:-1] - 1, np.array(to), dict(stuck=stuck, delisted_held=dn, cost_per_year=paid / years(ds[0], ds[-1]))
def top(t, s=None):
    s = SC[t] if s is None else s; k = np.flatnonzero(UN[t] & np.isfinite(s)); n = int(np.floor(.2 * len(k) + .5)); return k[np.argsort(-s[k], kind='stable')][:n]
def wts(sel, t, cap): w = np.zeros(N); w[sel] = CW[t][sel] if cap else 1.0; return w / w.sum()
START = min(SC) if mk == 'cn' else ME[np.searchsorted(days[ME], pd.Timestamp('2006-12-01'))]
if mk == 'cn':
    h = pd.Series({r[0]: r[1] for r in json.load(open(RES + 'cn-timing-frontier-2026-12-06/inputs/csindex-H00300.json'))['rows']}); BN = '沪深300全收益 H00300'
else:
    from s2_hk import Hx; h = Hx; BN = '恒指含息'
h.index = pd.to_datetime(h.index); h = h[h.index <= CUT].reindex(days.union(h.index)).ffill().reindex(days)
dump = {}
for t in (ME[np.searchsorted(days[ME], pd.Timestamp('2014-04-01'))], ME[np.searchsorted(days[ME], pd.Timestamp('2020-08-01'))]):
    k = top(t); e = t + 1; nx = ME[np.searchsorted(ME, t) + 1]; raw = None
    if mk == 'cn':
        Yv = np.full((N, Q), np.nan); m = av <= days[t].to_datetime64()
        for a, b, v, i in zip(pi[m], pq_[m], pv[m], it[m]):
            if i == 'net_income_parent': Yv[a, b] = v
        raw = sue(Yv, t)
    else: raw = SUE_[t]
    dump[str(days[t].date())] = dict(exec=str(days[e].date()), next_prev=str(days[nx].date()), names=[str(codes[j]) for j in k], sue0=None if not np.isfinite(raw[k[0]]) else float(raw[k[0]]), bought=[str(codes[j]) for j in k if trd[e, j] and not buyb[e, j]])
json.dump(dump, open(OUT + f's7_dump_{mk}.json', 'w'))
items = []; IDS = {'cn': ('L-043/cn_multi4', 'A 股组合因子 cn_multi4'), 'hk': ('L-045/hk_vqs52', '港股组合因子 hk_vqs52')}[mk]
for cap in (False, True):
    tag = '市值加权' if cap else '等权'; W = {t: wts(top(t), t, cap) for t in SC}; PW = {t: wts(np.flatnonzero(UN[t]), t, cap) for t in SC}
    ds, s, to, inf = sim(W, START); _, pool, _, pinf = sim(PW, START); b = h.reindex(ds).pct_change().values[1:]; b = np.nan_to_num(b); c = 1.015 ** (np.diff(ds.values).astype('timedelta64[D]').astype(int) / 365.25) - 1
    s2 = sim(W, START, mult=2)[1]; ks = sorted(SC); Lg = {t: wts([j for j in top(ks[q - 1]) if trd[t, j]], t, cap) for q, t in enumerate(ks) if q}; Lg[ks[0]] = W[ks[0]]; sl = sim(Lg, START)[1]
    dv = {}
    for nm, x in (('-100%', -1.), ('-50%', -.5), ('最后成交价（0%）', 0.)): a = stats(ds, sim(W, START, x)[1], c); p = stats(ds, sim(PW, START, x)[1], c); dv[nm] = dict(cagr=a['cagr'], mdd=a['mdd'], pool_cagr=p['cagr'], pool_mdd=p['mdd'], vs_pool=judge(a, p))
    # 安慰剂：池内把分数随机打乱（按月整体置换代码），60 次；太慢不做更多
    rng = np.random.default_rng(7); H = stats(ds, b, c); f = lambda x: (lambda j: j['d_cagr'] - j['d_mdd'])(judge(x, H)); s0 = f(stats(ds, s, c)); R = []
    for _ in range(40):
        G = {}
        for t in SC: k = np.flatnonzero(UN[t] & np.isfinite(SC[t])); n = int(np.floor(.2 * len(k) + .5)); G[t] = wts(rng.choice(k, n, replace=False), t, cap)
        R.append(f(stats(ds, sim(G, START)[1], c)))
    R = np.array(R)
    alt = None if MAIN is None else 'tier'; q = {'cn': '分档 0.05%–0.40%', 'hk': '固定 0.15%'}[mk]; fl = None if alt else FLAT
    a_, p_ = stats(ds, sim(W, START, flat=fl)[1], c), stats(ds, sim(PW, START, flat=fl)[1], c); sens = dict(name=q, strategy=a_, pool=p_, vs_index=judge(a_, H), vs_pool=judge(a_, p_))
    ex = dict(slippage_sensitivity=sens, delisting=dv, **inf, pool_delisted_held=pinf['delisted_held'], months=len(SC), pool_size=float(np.mean([u.sum() for u in UN.values()])), placebo_n=len(R), placebo_score_mean=float(R.mean()), score=s0, avg_names=float(np.mean([len(top(t)) for t in SC])))
    items.append(report(IDS[0] + ('-cap' if cap else '-ew'), IDS[1] + ' 前 20% ' + tag, ds, s, b, c, BN, alts={'同资格池' + tag + '（同成本）': pool}, cost2x=s2, delay=sl, placebo=(1 + int((R >= s0).sum())) / (len(R) + 1), turnover=float(to[1:].sum() / years(ds[0], ds[-1])), extra=ex,
        notes=f'月末打分、次日开盘；停牌 / 一字板不成交；主口径退市 −100%；单边佣金 {FEE:.3%} + 滑点' + ('按成交额分档 0.08%–0.60%' if mk == 'hk' else '0.10%') + f'，另加当时印花税；全部证券、数据止于 {CUT}（之后锁箱未读）；placebo = 池内随机选股 40 次（只看量级）；' + ('港股只有当前上市股，幸存者偏差等级 B。' if mk == 'hk' else '')))
    a = items[-1]['alt_benchmarks'][0]; print('  vs 池', round(a['cagr'], 4), round(a['mdd'], 4), {k: a[k] for k in a if k.startswith('vs_')}, 'to', items[-1]['turnover_per_year'], inf, pinf); print('  退市', {k: (round(v['cagr'], 4), round(v['pool_cagr'], 4), round(v['vs_pool']['d_cagr'], 4)) for k, v in dv.items()}, '晚一月', items[-1]['robust']['delay_1'], time.time() - T0)
save('s7' + mk, items)
