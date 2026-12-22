"""L-117 C1 三地四票定仓位。月末读数，次月首个 A 股与港股都开市的交易日收盘调仓；按日净值。"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
CU = 'cn-us-allocation-2026-11-30/inputs.json.gz'; HK = 'hk-timing-2026-11-30/inputs.json.gz'
TGT = np.array([.43, .36, .21]); FEE_Y = np.array([.01, .002, .006]); K = .0015
def me(s): s = s.dropna(); return s.groupby(s.index.to_period('M')).last()
def data():
    c, h = jload(CU), jload(HK); fx = ser(c['fred_dexchus']); hk = ser(jload('cross-market-combo-2026-11-30/inputs.json.gz')['fred_dexhkus'])
    us, a, hs = ser(c['yh_sp500tr']), clean(ser(c['csi_h00300'])), ser(h['yahoo_hsi_daily'])
    p0, p2 = ser(h['em_2800_fqt0']), ser(h['em_2800_fqt2']); g = (p2 - p0).round(4); D = g.diff().fillna(0); D = D.where(D > .004, 0)
    return us, a, hs, fx, hk, p0, D
def votes(ir_mode='fred', lag_ir=0):
    """各市场各票 True = 不利；无读数 = NaN。索引为信号月。"""
    c, h = jload(CU), jload(HK); M = pd.period_range('1995-01', '2026-11', freq='M')
    def val(pe):
        pe = me(pe).reindex(M); o = pd.Series(np.nan, M); v = pe.values
        for i in range(len(M)):
            w = v[max(0, i - 119):i + 1]; w = w[~np.isnan(w)]
            if not np.isnan(v[i]) and len(w) >= 24: o.iloc[i] = float(((w < v[i]).sum() + .5 * (w == v[i]).sum()) / len(w) >= .8)
        return o
    def trend(p): p = me(p).reindex(M); m = p.rolling(10).mean(); return (p < m).astype(float).where(m.notna())
    def liq(r): r = r.reindex(M).ffill().shift(lag_ir); d = r - r.shift(3); return (d >= 1 - 1e-12).astype(float).where(d.notna())
    if ir_mode == 'fred': ir = me(ser(c['fred_ir3tib01cnm156n']))
    else:
        s = ser(jload('money-credit-cn-2026-11-30/inputs.json')['series']['shibor_3m']['rows']); ir = s.groupby(s.index.to_period('M')).mean() if ir_mode == 'shibor_mean' else me(s)
        f = me(ser(c['fred_ir3tib01cnm156n'])); ir = pd.concat([f[f.index < ir.index[1]], ir[ir.index >= ir.index[1]]])
    hb = pd.Series({pd.Period(r[0], 'M'): r[1] for r in h['hkma_hibor_month_end']}, dtype=float); hb = hb[hb.index <= pd.Timestamp(CUT[0]).to_period('M')]
    rt = {pd.Period(r['d'], 'M'): r['pageFinal'] for r in jload('robustness-2026-11-25/inputs.json')['realtime']}
    G = pd.Series([np.nan if m not in rt or m > pd.Timestamp(CUT[0]).to_period('M') else float(rt[m] in ('defense', 'lean-defense')) for m in M], M)
    pe_h = ser(jload('three-market-sizing-2026-12-01/inputs.json.gz')['eniu_hsi_pe'])
    A = pd.DataFrame({'V': val(ser(c['lg_pe_csi300'])), 'T': trend(ser(c['csi_000300'])), 'L': liq(ir), 'G': G}); H = pd.DataFrame({'V': val(pe_h), 'T': trend(ser(h['yahoo_hsi_daily'])), 'L': liq(hb), 'G': G}); return A, H
def fracs(kind='C1', **k):
    A, H = votes(**k); r = []
    for X in (A, H): n = 4 - X.sum(axis=1, skipna=False); r.append(n / 4 if kind == 'C1' else (n >= 2).astype(float).where(n.notna()))
    return pd.concat(r, axis=1, keys=['A', 'H'])

def daily(start='2007-04-01', end='2026-10-31'):
    us, a, hs, fx, hk, p0, D = data(); cal = us.index.union(a.index).union(hs.index); cal = cal[(cal >= '2006-12-01') & (cal <= pd.Timestamp(end))]
    al = lambda s: s.reindex(s.index.union(cal)).ffill().reindex(cal)
    U = al(us) * al(fx); A = al(a); Z = al(fx) / al(hk); dv = (D / p0.shift(1)).reindex(cal).fillna(0); h = al(hs); g = (h / h.shift(1) + dv) * (Z / Z.shift(1))
    R = np.column_stack([(U / U.shift(1)).values, (A / A.shift(1)).values, g.values]) - 1; R = pd.DataFrame(R, cal)
    both = cal[cal.isin(a.index) & cal.isin(hs.index)]; first = both[np.r_[True, both.month[1:] != both.month[:-1]]]
    return R, first, a
def run(kind='C1', start='2007-04', end='2026-10-31', c=K, rate=CASH, delay=0, f=None, shift=None, **k):
    """起点：2007-04 首个共同交易日收盘建仓，从次日起计收益。"""
    R, first, a = daily(end=end); fr = fracs(kind, **k) if f is None else f
    fd = first[first >= pd.Timestamp(f'{start}-01')]; ix = R.index; T0 = fd[0]; dates = ix[ix > T0]; prev = T0
    days = np.r_[(dates[0] - prev).days, np.diff(dates.values).astype('timedelta64[D]').astype(int)]
    sig = {ix[ix.get_loc(d) + 0]: d.to_period('M') - 1 for d in fd}
    F_ = np.array([fr.loc[sig[d]].values.astype(float) for d in fd]); 
    def wt(F_): return np.concatenate([np.full(F_.shape[:-1] + (1,), .43), F_ * TGT[1:]], -1)
    pos = [ix.get_loc(d) for d in fd]
    if delay: pos = [min(p + delay, len(ix) - 1) for p in pos]
    base = ix.get_loc(prev); tr = np.zeros(len(dates), bool); W = np.zeros((len(dates), 3)); KS = None if shift is None else len(shift)
    if shift is not None: W = np.zeros((KS, len(dates), 3))
    Fs = F_ if shift is None else np.stack([np.roll(F_, s, 0) for s in shift]); WW = wt(Fs)
    for j, p in enumerate(pos):
        i = p - base - 1
        if i >= 0 and i < len(dates): tr[i] = True; W[..., i, :] = WW[..., j, :]
    w0 = WW[..., 0, :]; r = R.reindex(dates).values; fee = FEE_Y * days[:, None] / 365.25
    return port(W, r - fee, cash_leg(dates, prev, rate), c, tr, w0) + (dates, prev, w0, r - fee, F_, [str(sig[d]) for d in fd])
def monthly_spec(kind, start='2007-04', end='2026-10', lag=1, k=K, f=None, cash_mode='ir'):
    """完全按 SPEC 第 2–3 节：月末即时调仓、月末净值、现金 = 银行间利率。用来与旧数字比。"""
    us, a, hs, fx, hk, p0, D = data(); S, X, A, H, Z = me(us), me(fx), me(a), me(hs), me((fx / hk.reindex(fx.index).ffill()))
    X = X.reindex(S.index).ffill(); d = D.groupby(D.index.to_period('M')).sum() / me(p0).shift(1); ir = me(ser(jload(CU)['fred_ir3tib01cnm156n']))
    M = pd.period_range(start, end, freq='M'); U = S * X; r = pd.DataFrame({'u': U / U.shift(1) - 1 - .01 / 12, 'a': A / A.shift(1) - 1 - .002 / 12, 'h': (H / H.shift(1) + d.reindex(H.index).fillna(0)) * (Z / Z.shift(1)) - 1 - .006 / 12}).reindex(M)
    irf = ir.reindex(pd.period_range('2004-01', end, freq='M')).ffill(); C = (irf.shift(1) / 1200).reindex(M) if cash_mode == 'ir' else pd.Series(1.015 ** (1 / 12) - 1, M)
    fr = fracs(kind) if f is None else f; W = np.column_stack([np.full(len(M), .43), (fr.shift(lag).reindex(M).values if hasattr(fr, 'shift') else np.tile(fr, (len(M), 1))) * TGT[1:]])
    v = [1.0]; w = None
    for t in range(len(M)):
        c = 0 if t == 0 else k * np.abs(W[t] - w).sum(); g = 1 + (W[t] * r.values[t]).sum() + (1 - W[t].sum()) * C.iloc[t]; v.append(v[-1] * (1 - c) * g); w = W[t] * (1 + r.values[t]) / g
    v = np.array(v); return {'cagr': float(v[-1] ** (12 / len(M)) - 1), 'mdd': mdd(v)}, W
def main():
    ones = pd.DataFrame(1.0, fracs().index, ['A', 'H']); out = []
    for kind, nm in (('C1', '按票数比例'), ('C2', '多数票全进全出')):
        F, X, TO, dates, prev, w0, r, Fm, months = run(kind); fb = run(f=ones)[0]; yrs = (dates[-1] - prev).days / 365.25; cs = cash_leg(dates, prev, CASH)
        k = Fm.mean(0); fk = run(f=ones * k)[0]; same = fk
        us, a, hs, fx, hk, p0, D = data(); f3 = (lambda z: (z / z.shift(1)).reindex(dates).fillna(1).values)(a.reindex(a.index.union(dates).union([prev])).ffill())
        sh = np.arange(1, len(Fm)); FK = run(kind, shift=sh)[0]; ne = {}
        for nme, kw in {'ir_shibor_month_mean': {'ir_mode': 'shibor_mean'}, 'ir_lag_1_month': {'lag_ir': 1}, 'ir_shibor_month_end': {'ir_mode': 'shibor_end'}}.items(): ne[nme] = cmp2(run(kind, **kw)[0], fb, dates, prev)
        A, H = votes(); fr = fracs(kind)
        only = {}
        for nme, col in (('only_A', 'H'), ('only_H', 'A')): z = fr.copy(); z[col] = 1.0; only[nme] = cmp2(run(f=z)[0], fb, dates, prev)
        cr = {}
        for t in 'VTLG':
            z = pd.concat([(4 - x.sum(axis=1, skipna=False) + x[t]) / 4 if kind == 'C1' else ((4 - x.sum(axis=1, skipna=False) + x[t]) >= 2).astype(float) for x in (A, H)], axis=1, keys=['A', 'H']); cr[f'without_vote_{t}'] = cmp2(run(f=z)[0], fb, dates, prev)
        sp, _ = monthly_spec(kind); sb, _ = monthly_spec(kind, f=np.array([1., 1.])); s15, _ = monthly_spec(kind, cash_mode='x')
        pm = pd.PeriodIndex(months, freq='M'); ex = {'variants': {**ne, 'cash0': cmp2(run(kind, rate=0)[0], run(f=ones, rate=0)[0], dates, prev), **only, **cr}, 'spec_monthly': {'strategy': sp, 'benchmark': sb, 'strategy_cash1.5': s15},
            'vote_against_share': {'A': A.reindex(pm).mean().round(3).to_dict(), 'H': H.reindex(pm).mean().round(3).to_dict()}, 'avg_f': {'A': float(Fm[:, 0].mean()), 'H': float(Fm[:, 1].mean())}, 'changes_per_year': float((np.abs(np.diff(Fm, axis=0)).sum(1) > 0).sum() / yrs)}
        e = entry(f'L-117/{kind}', f'三地 43/36/21，A 股与港股四票定仓位（{nm}）', dates, prev, F, fb, '三地固定 43/36/21（月调）', {'沪深300全收益': f3, '标普500全收益（人民币）': 1 + r[:, 0] + .01 * 0}, same, X.sum(1), TO.sum() / yrs, run(kind, c=2 * K)[0], run(kind, delay=1)[0], placebo(F, FK, fb, dates, prev),
            notes='安慰剂只有 %d 种整月平移（全部枚举）；美国档位取自 robustness-2026-11-25/inputs.json 的 realtime[].pageFinal（已入库，非本次重算）；成本沿用规则的 0.15%%' % len(sh), extra=ex); out.append(e)
    json.dump(out, open('/private/tmp/bwrb/cn/part_sizing.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
    print(out[0]['spec_monthly'], out[1]['spec_monthly'], out[0]['variants'], out[0]['vote_against_share'])
if __name__ == '__main__': main()
