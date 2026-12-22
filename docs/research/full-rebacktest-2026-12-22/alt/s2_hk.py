import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-098 C1（H20914 减 0.60%/年 对 恒指含息）、C2（3110 对 2800）。日频重写；另报月频 SPEC 口径、2008 价格段、税费与境内 ETF 损耗。"""
import gzip
from lib import *
A = json.load(gzip.open(RES + 'hk-dividend-2026-11-30/inputs.json.gz')); T = json.load(gzip.open(RES + 'hk-timing-2026-11-30/inputs.json.gz'))
E = json.load(gzip.open(RES + 'hk-dividend-etf-cn-2026-11-30/inputs.json.gz'))
ser = lambda x: pd.Series({a: float(b) for a, b in x if a <= '2026-11-27'}).sort_index()
def divs(f0, f2):
    """加法后复权与不复权之差的跳变 = 每单位分红。"""
    d = (ser(f2) - ser(f0)).round(4); j = d.diff(); j.iloc[0] = 0; return j[j.abs() > 0.004]
P28, D28 = ser(A['em_2800_fqt0']), divs(A['em_2800_fqt0'], A['em_2800_fqt2'])
P31, D31 = ser(A['em_3110_fqt0']), divs(A['em_3110_fqt0'], A['em_3110_fqt2'])
hsi = ser(T['yahoo_hsi_daily']); H914, P914 = ser(A['csi_h20914']), ser(A['csi_930914'])
hib = pd.Series({a: b for a, b, *_ in T['hkma_hibor_month_end']})
def tri(px, dv, base=None, tax=0.0):
    """含息净值：除息日把 分红/前一日价格 加回。base 给出分红对应的价格序列（恒指用盈富价格）。"""
    q = px if base is None else base; r = px.pct_change().fillna(0.0)
    for d, v in dv.items():
        prev = q[q.index < d].iloc[-1]; t = r.index[r.index >= d]
        if len(t): r[t[0]] += v / prev * (1 - tax)
    return (1 + r).cumprod()
def cash(dates):
    d = pd.DatetimeIndex(dates); pm = (d[1:].to_period('M') - 1).astype(str); y = np.array([hib.get(p, np.nan) for p in pm], float)
    y = pd.Series(y).ffill().bfill().values; return y / 100 * np.diff(d.values).astype('timedelta64[D]').astype(int) / 365
Hx = tri(hsi, D28, P28); G28, G31 = tri(P28, D28), tri(P31, D31)
def pair(a, b, s, e, fee=0.0):
    k = a.index.intersection(b.index); k = k[(k >= s) & (k <= e)]
    d = pd.DatetimeIndex(k); dt = np.diff(d.values).astype('timedelta64[D]').astype(int)
    return d, (a[k].pct_change().values[1:] + 1) * (1 - fee) ** (dt / 365.25) - 1, b[k].pct_change().values[1:]
def month(a, s, e):
    x = a[(a.index >= s) & (a.index <= e)]; m = x.groupby(pd.DatetimeIndex(x.index).to_period('M')).tail(1); return m
def mcomp(a, b, s, e, fee=0.0):
    x, y = month(a, s, e), month(b, s, e); rx, ry = x.pct_change().values[1:] - fee / 12, y.pct_change().values[1:]; n = len(rx)
    f = lambda r: dict(cagr=float(np.prod(1 + r) ** (12 / n) - 1), mdd=mdd(nav_of(r)))
    return dict(months=n, C=f(rx), B=f(ry), **judge(f(rx), f(ry)))
def simple(a, b, s, e):
    d, x, y = pair(a, b, s, e); z = np.zeros(len(x)); return dict(window=[str(d[0].date()), str(d[-1].date())], C=stats(d, x, z), B=stats(d, y, z), **judge(stats(d, x, z), stats(d, y, z)))
if __name__ == '__main__':
    print('2800 divs', len(D28), D28.tail(3).to_dict(), '3110', len(D31), 'yahoo', len(A['yahoo_3110_divs']))
    items = []; EDATE = '2026-11-27'
    # C1 日频
    d, s, b = pair(H914, Hx, '2014-11-14', EDATE, .006); c = cash(d); _, s2, _ = pair(H914, Hx, '2014-11-14', EDATE, .012)
    hsp = ser(A['em_hshdyi_daily'])
    c2008 = simple(hsp, hsi, '2007-06-29', '2009-12-31'); live = simple(hsp, hsi, '2012-12-10', EDATE); bk = simple(hsp, hsi, '2007-06-29', '2012-12-10')
    HS2 = ser(T['em_hsigtri_daily']); chk = simple(Hx, HS2, '2019-08-12', EDATE)
    taxed = {}
    for t in (.1, .2, .28):
        dv = (H914.pct_change() - P914.pct_change()).fillna(0); a = (1 + P914.pct_change().fillna(0) + dv * (1 - t)).cumprod(); hb = tri(hsi, D28, P28, t)
        d_, x_, y_ = pair(a, hb, '2014-11-14', EDATE, .006); taxed[f'{t:.0%}'] = dict(C=stats(d_, x_, cash(d_)), B=stats(d_, y_, cash(d_)), **judge(stats(d_, x_, cash(d_)), stats(d_, y_, cash(d_))))
        nb = stats(d_, pair(a, Hx, '2014-11-14', EDATE, .006)[1], cash(d_)); taxed[f'{t:.0%}']['only_C_taxed'] = judge(nb, stats(d, b, c))
    # 人民币口径
    fx = (ser(E['csi_h20915']) / ser(E['csi_h20914'])).dropna(); H915 = ser(A['csi_h20915']); Hc = (Hx.reindex(fx.index) * fx).dropna()
    ex = dict(spec_monthly=mcomp(H914, Hx, '2014-11-14', '2026-10-31', .006), pre_launch=seg(d, s, b, c, '2014-11-14', '2016-11-25'), post_launch=seg(d, s, b, c, '2016-11-25', None),
              crisis2008_price_HSHDYI_vs_HSI=c2008, HSHDYI_price_backfill_2007_2012=bk, HSHDYI_price_live_2012_2026=live, hsi_tr_vs_official_HSIGTRI=chk, dividend_tax=taxed,
              rmb=simple(H915, Hc, '2014-11-14', EDATE), dividend_yield_part=float(stats(*[(q := pair(H914, P914, '2014-11-14', EDATE))[0], q[1], np.zeros(len(q[1]))])['cagr'] - stats(q[0], q[2], np.zeros(len(q[1])))['cagr']))
    items.append(report('L-098/C1', '港股通高股息全收益 H20914（扣 0.60%/年）代替恒指', d, s, b, c, '恒指含息（价格 + 盈富分红）', cost2x=s2, delay=None, placebo=None, turnover=0.0, half='2020-10-30',
        notes='静态持有，无信号，delay_1 与 placebo 不适用；2014-11 至 2016-11-25 为发布前回填。H20914 没有 2008 年数据，2008 段用恒生高股息率指数价格对恒指价格（该指数 2012-12 才发布，2008 段也是回填）。cost2x = 每年扣 1.20%。', extra=ex))
    # C2
    d, s, b = pair(G31, G28, '2014-04-11', EDATE); c = cash(d); dt = np.diff(d.values).astype('timedelta64[D]').astype(int); s2 = (1 + s) * (1 - .0068) ** (dt / 365.25) - 1
    ex2 = dict(spec_monthly=mcomp(G31, G28, '2014-04-01', '2026-10-31'), traded_days_3110=int(((P31.index >= '2014-04-11')).sum()), days_2800=int((P28.index >= '2014-04-11').sum()),
               yahoo_check=dict(px_max_rel=float((ser(A['yahoo_3110_daily']) / P31 - 1).dropna().abs().quantile(.99))))
    items.append(report('L-098/C2', 'Global X 恒生高股息率 ETF 3110 代替盈富 2800', d, s, b, c, '盈富基金 2800（价格 + 分红）', cost2x=s2, placebo=None, turnover=0.0, half='2020-07-31',
        notes='两只都是实盘 ETF、已含各自费用；指数 2012-12 发布，本窗口全部在发布之后；日频用两只都有成交的日子。cost2x = 再扣一份 0.68%/年。没有 2008 年数据，见 C1 的 2008 段。', extra=ex2))
    # 境内 ETF 损耗（L-111）
    rows = []
    U = {'513530': 'h20915', '513820': 'h20915', '159331': 'h20915', '159302': 'h20915', '159691': 'h20840', '513630': None, '159545': None, '513920': None, '513690': None}
    def etf(code):
        k = E[f'tx_{code}_daily']; px = pd.Series({r[0]: float(r[2]) for r in k if r[0] <= EDATE}); f = E[f'fhsp_{code}']; r = px.pct_change().fillna(0)
        nv = pd.Series({a[0]: float(a[1]) for a in E[f'nav_{code}'] if a[0] <= EDATE}); rn = nv.pct_change().fillna(0)
        assert not f['splits'], code
        for v in f['dividends']:
            for q, rr in ((px, r), (nv, rn)):
                t = q.index[q.index >= v['ex']]; 
                if len(t) and t[0] > q.index[0]: rr[t[0]] += v['per10'] / 10 / q[q.index < t[0]].iloc[-1]
        return px, (1 + r).cumprod(), nv, (1 + rn).cumprod()
    q15 = ser(E['csi_h20915']); p15 = ser(E['csi_930915']); hs = etf('159920')
    for code, ix in U.items():
        px, tr, nv, nt = etf(code)
        for wn, s0 in (('上市以来', px.index[0]), ('共同窗口', '2024-09-02')):
            o = dict(code=code, window=wn, start=max(s0, px.index[0]))
            z = lambda a, b: simple(a, b, o['start'], EDATE)
            o['etf_cagr'] = z(tr, q15)['C']['cagr']; o['etf_mdd'] = z(tr, q15)['C']['mdd']; o['H20915_cagr'] = z(tr, q15)['B']['cagr']; o['gap_vs_H20915'] = o['etf_cagr'] - o['H20915_cagr']
            if ix: w = simple(nt, ser(E['csi_' + ix]), o['start'], EDATE); o['nav_track_diff'] = w['d_cagr']; pi = simple(ser(E['csi_' + ix]), ser(E['csi_' + {'h20915': '930915', 'h20840': '930840'}[ix]]), o['start'], EDATE); o['index_div_part'] = pi['d_cagr']; o['implied_tax_rate'] = (-w['d_cagr'] - {'159302': .002, '159691': .0052}.get(code, .006)) / pi['d_cagr']
            h = simple(tr, hs[1], o['start'], EDATE); o['hs_etf_159920_cagr'] = h['B']['cagr']; o['hs_etf_159920_mdd'] = h['B']['mdd']
            idxex = simple(q15, Hc, o['start'], EDATE)['d_cagr']; o['excess_kept'] = (h['d_cagr'] / idxex) if idxex > .01 else None
            k = px.index.intersection(nv.index); pr = px[k] / nv[k] - 1; o['premium_mean'] = float(pr.mean()); o['premium_p95'] = float(pr.quantile(.95)); rows.append(o)
    # 境内能买到的：513530（跟踪 H20915，人民币）对 恒生 ETF 159920；场内收盘 + 分红，买入计 0.10%
    tr = etf('513530')[1]; d, s, b = pair(tr, hs[1], '2022-04-25', EDATE); dd = np.diff(d.values).astype('timedelta64[D]').astype(int); c = 1.015 ** (dd / 365.25) - 1; s[0] = (1 + s[0]) * .999 - 1; b[0] = (1 + b[0]) * .999 - 1; s2 = s.copy(); s2[0] = (1 + s2[0]) * .999 - 1
    q_ = simple(q15, Hc, '2022-04-25', EDATE)
    items.append(report('L-098/CN-513530', '境内能买到的：港股通红利 ETF 513530 代替恒生 ETF', d, s, b, c, '恒生 ETF 159920（价格 + 分红）', cost2x=s2, turnover=0.0,
        notes='人民币；513530 于 2022-04-25 上市，只有 4.6 年，没有 2008 年也没有 2018 年；同期指数 H20915 对恒指含息（人民币）见 extra。', extra=dict(index_same_window=q_)))
    # 按境内实际折扣每年扣 2.9 / 3.3 / 4.5（代替 0.60%）；境内 ETF 对官方恒指全收益（× 人民币中间价）
    hc = {}
    for fe in (.029, .033, .045):
        for wn, a_, z_ in (('全段', '2014-11-14', EDATE), ('回填段', '2014-11-14', '2016-11-25'), ('发布后', '2016-11-25', EDATE)):
            d_, x_, y_ = pair(H914, Hx, a_, z_, fe); z0 = np.zeros(len(x_)); hc[f'{fe:.1%}·{wn}'] = dict(C=stats(d_, x_, z0), **judge(stats(d_, x_, z0), stats(d_, y_, z0)))
    FX = json.load(gzip.open(RES + 'hk-dividend-etf-cn-2026-11-30/inputs-fx.json.gz')); fxl = next(v for v in FX.values() if isinstance(v, list)); mid = ser([r[:2] for r in fxl])
    HO = (HS2 * mid.reindex(sorted(set(mid.index) | set(HS2.index))).ffill().reindex(HS2.index)).dropna(); on = {}
    for code in ('513530', '513820', '159331', '159302'):
        tr_ = etf(code)[1]; on[code] = {k: simple(tr_, HO, max(a_, tr_.index[0]), EDATE) for k, a_ in (('上市以来', '2000'), ('2024-09起', '2024-09-02'))}
    items[0]['extra'].update(onshore_drag=hc, onshore_vs_official_hsi_tr_rmb=on)
    print({k: (round(100 * v['C']['cagr'], 2), round(100 * v['d_cagr'], 2), round(100 * v['d_mdd'], 2), v['pass']) for k, v in hc.items()}); print({c_: {k: (round(100 * v['C']['cagr'], 2), round(100 * v['d_cagr'], 2), round(100 * v['d_mdd'], 2), v['pass']) for k, v in o_.items()} for c_, o_ in on.items()})
    df = pd.DataFrame(rows); print(df.round(4).to_string()); items[0]['extra']['onshore_etf'] = rows
    save('s2', items)
    for k in ('spec_monthly', 'pre_launch', 'post_launch', 'crisis2008_price_HSHDYI_vs_HSI', 'HSHDYI_price_backfill_2007_2012', 'HSHDYI_price_live_2012_2026', 'hsi_tr_vs_official_HSIGTRI', 'rmb', 'dividend_yield_part'): print(k, json.dumps(ex[k], default=float)[:420])
    print({k: (round(v['d_cagr'], 4), round(v['only_C_taxed']['d_cagr'], 4)) for k, v in taxed.items()}); print(ex2)
