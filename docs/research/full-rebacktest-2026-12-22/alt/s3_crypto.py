import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-039 K1（BTC 200 日均线，收盘信号、次日开盘成交）；L-131 C1/C2（GHM 动态快慢趋势，月末信号、次日收盘成交）。数据止于 2026-11-26。"""
from lib import *
B = json.load(open(RES + 'recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'))['rows']
b = pd.DataFrame(B, columns=['d', 'o', 'c', 'v']).set_index('d').astype(float); b = b[b.index <= '2026-11-26']
tb = pd.read_csv(ROOT + 'data-raw/crypto-trend/raw/fred-DGS3MO.csv'); tb.columns = ['d', 'y']; tb['y'] = pd.to_numeric(tb.y, errors='coerce'); tb = tb.dropna().set_index('d').y
def tbill(days):
    """每日现金：用前一日或更早的 3 个月国库券收益率 / 365。"""
    x = tb.reindex(sorted(set(tb.index) | set(days))).ffill().shift(1).reindex(days).fillna(0).values; return x / 100 / 365
items = []
def k1(a, z, id, name, costf, cashf, lag=0, main=True, note=''):
    i0, i1 = b.index.get_loc(a), b.index.get_loc(z); D = b.index[i0:i1 + 1]          # 区间：开盘 -> 次日开盘
    ma = b.c.rolling(200).mean(); on = (b.c >= ma).astype(float).values; on[:199] = np.nan
    o = b.o.values; r = o[i0 + 1:i1 + 1] / o[i0:i1] - 1; c = cashf(D[:-1])
    w = np.empty(len(r)); cur = 0.0
    for k, t in enumerate(range(i0, i1)):
        s = on[t - 1 - lag]
        if b.v.values[t] > 0 and s == s: cur = s
        w[k] = cur
    cost = np.array([costf(d) for d in D[:-1]])
    def path(w, mult=1.0):
        t = np.abs(np.diff(np.r_[0, w])); return (1 - mult * cost * t) * (1 + w * r + (1 - w) * c) - 1, t
    s, t = path(w); h = r.copy(); h[0] = (1 + h[0]) * (1 - cost[0]) - 1
    return D, r, c, w, s, t, h, path, cost
def const(aw, r, c, D, cost):
    """同平均仓位：每月初调回，付同样成本。"""
    m = pd.DatetimeIndex(D[:-1]).to_period('M'); reb = np.r_[True, m[1:] != m[:-1]]; return drift_path(np.full(len(r), aw), reb, r, c, cost)[0]
flat = lambda d: .001
rule = lambda d: (.005 if d < '2015-03-02' else .0025) + (.0025 if d < '2013' else .001)
zero = lambda d: np.zeros(len(d))
def run_k1():
    for id, nm, a, z in (('L-039/K1-2012', '比特币 200 日均线（旧史段 2012-03 至 2017-12）', '2012-03-05', '2018-01-01'), ('L-039/K1-2018', '比特币 200 日均线（2018 年以后）', '2018-01-01', '2026-11-26'), ('L-039/K1-all', '比特币 200 日均线（全段）', '2012-03-05', '2026-11-26')):
        D, r, c, w, s, t, h, path, cost = k1(a, z, id, nm, rule, zero)   # 裁定 6：主口径 = 规则自己的成本、现金 0
        s2 = path(w, 2)[0]; lag = k1(a, z, id, nm, rule, zero, 1)[4]; aw = w.mean(); sm = const(aw, r, c, D, cost)
        # 平移：在同一段内循环平移每日持仓
        yrs = years(D[0], D[-1]); H = stats(D, h, c); sc = lambda S: (lambda j: j['d_cagr'] - j['d_mdd'])(judge(S, H)); s0 = sc(stats(D, s, c))
        ks = np.arange(1, len(w)); ks = np.random.default_rng(1).choice(ks, 2000, replace=False) if len(ks) > 2000 else ks
        p = (1 + sum(sc(stats(D, path(np.roll(w, int(k)))[0], c)) >= s0 - 1e-12 for k in ks)) / (len(ks) + 1)
        # 同波动参考 M（规则原文）；对照口径 = 单边 0.10% + 国库券利息（冻结时的主口径）
        gs = np.array(w) * r
        best = min(np.arange(0, 1.0001, .001), key=lambda x: abs(const(x, r, c, D, 0.0).std(ddof=1) - gs.std(ddof=1)))
        M = const(best, r, c, D, float(cost[-1])); cer = lambda x: 365 * (x.mean() - 1.5 * x.var(ddof=1))
        def alt(cf, ch, L=0):
            q = k1(a, z, id, nm, cf, ch, L); S, Hh = stats(D, q[4], q[2]), stats(D, q[6], q[2]); return dict(K1=S, B0=Hh, **judge(S, Hh))
        ex = dict(flat010_tbill=alt(flat, tbill), flat010_tbill_delay1=alt(flat, tbill, 1), rule_cost_tbill=alt(rule, tbill),
                  M=stats(D, M, c), M_weight=float(best), dCER=cer(s) - cer(M), dMDD_vs_M=-mdd(nav_of(M)) + mdd(nav_of(s)),
                  switches=int((np.diff(np.r_[0, w]) != 0).sum()), exits=int((np.diff(np.r_[0, w]) < 0).sum()))
        items.append(report(id, nm, D, s, h, c, '一直持有 BTC', weight=w, cost2x=s2, delay=lag, placebo=p, turnover=float(t.sum() / yrs), depth=.5, same=sm, extra=ex,
                            notes='UTC 日线收盘信号，次日开盘成交；成本按规则原文：2012 年单边 0.75%、2013-01 至 2015-03-01 0.60%、之后 0.35%（含滑点）；现金 0；same_exposure = 同平均仓位、每月调回、同成本。冻结时的口径（单边 0.10%、国库券利息）放在 extra.flat010_tbill。12 月起未读。'))
        print({k: (v if not isinstance(v, dict) else {a: round(x, 4) for a, x in v.items()}) for k, v in ex['flat010_tbill'].items()}, ex['switches'])
def ghm(px, upto=None):
    """月末 -> 目标仓位。只用当时已实现的 (状态, 下月收益) 对。"""
    me = px.groupby(pd.DatetimeIndex(px.index).to_period('M')).tail(1); r = me.values[1:] / me.values[:-1] - 1; n = len(r); out = {}; st = [None] * n; raw = {}
    for m in range(n):
        if m < 11: continue
        S = 1 if r[m - 11:m + 1].mean() >= 0 else -1; F = 1 if r[m] >= 0 else -1; st[m] = (S, F)
        pr = [(st[j], r[j + 1]) for j in range(11, m)]; a = .5
        s = st[m]
        if S != F and len(pr) >= 36:
            g = {k: np.array([y for q, y in pr if q == k]) for k in ((1, 1), (1, -1), (-1, -1), (-1, 1))}; N = len(pr)
            bb = np.r_[g[(1, 1)], g[(-1, -1)]]
            if min(len(g[(1, 1)]), len(g[(-1, -1)])) > 0 and len(g[s]) >= 3:
                den = g[(1, 1)].sum() / N - g[(-1, -1)].sum() / N; K = (bb ** 2).mean() * len(bb) / N / den if den > 0 else None
                if K is not None:
                    q = K * g[s].mean() / (g[s] ** 2).mean(); a = .5 * (1 - q) if S == 1 else .5 * (1 + q); a = min(1, max(0, a))
        w = (1 - a) * S + a * F; out[me.index[m + 1]] = (w + 1) / 2; raw[me.index[m + 1]] = (S, F, a)
    return out, raw
def l131(id, nm, px, start):
    sig, raw = ghm(px); days = list(px.index); pos = {d: i for i, d in enumerate(days)}; ms = sorted(sig)
    i0 = pos[start]; D = days[i0:]; v = px.values; r = v[i0 + 1:] / v[i0:-1] - 1; c = tbill(D[1:]); mm = [m for m in ms if pos[m] + 1 >= i0 and pos[m] + 1 < len(days) - 1]
    assert pos[mm[0]] + 1 == i0, (mm[0], start)
    reb = np.zeros(len(r), bool); mid = np.zeros(len(r), int)
    for q, m in enumerate(mm): k = pos[m] + 1 - i0; reb[k] = True; mid[k:] = q
    tgt = np.array([sig[m] for m in mm]); lagt = np.array([sig[ms[ms.index(m) - 1]] if ms.index(m) else sig[m] for m in mm])
    s, t, act = drift_path(tgt[mid], reb, r, c, .001); s2 = drift_path(tgt[mid], reb, r, c, .002)[0]; lg = drift_path(lagt[mid], reb, r, c, .001)[0]
    h = r.copy(); aw = act.mean(); sm = drift_path(np.full(len(r), tgt.mean()), reb, r, c, .001)[0]
    p, nk = month_placebo(tgt, mid, reb, r, c, .001, h, D); z = np.zeros(len(r)); s0 = drift_path(tgt[mid], reb, r, z, .001)[0]
    ex = dict(zero_cash=stats(D, s0, z), same_exposure_zero_cash=stats(D, drift_path(np.full(len(r), tgt.mean()), reb, r, z, .001)[0], z), mean_target=float(tgt.mean()), n_shifts=nk, months=len(tgt), signals={m: [*raw[m], sig[m]] for m in mm})
    items.append(report(id, nm, D, s, h, c, '一直持有', weight=act, cost2x=s2, delay=lg, placebo=p, turnover=float(t.sum() / years(D[0], D[-1])), depth=.5, same=sm, extra=ex,
                        notes=f'月末信号、次日收盘成交，单边 0.10%，现金 = 3 个月国库券（规则原文为 0，见 extra）；平移只有 {nk} 种（月度），达不到 1000 次；delay_1 = 晚一个月。'))
    print({k: v for k, v in ex.items() if k != 'signals'})
def eth():
    q = json.load(open(RES + 'trend-frontier-2026-12-06/inputs/cm_eth_raw.json')); q = q if isinstance(q, list) else q['data']
    return pd.Series({x['time'][:10]: float(x['PriceUSD']) for x in q if x.get('PriceUSD') and x['time'][:10] <= '2026-11-26'}).sort_index()
if __name__ == '__main__':
    run_k1(); l131('L-131/C1', 'BTC 动态快慢趋势', b.c, '2012-09-01'); e = eth(); print(e.index[0], e.index[-1], len(e)); l131('L-131/C2', 'ETH 动态快慢趋势', e, '2016-09-01'); save('s3', items)
