"""L-110 红利低波底仓 + 影子择时；L-096 五月半仓 / 春节换中证 1000；L-092 ETF 动量轮动。指数版：收盘算信号、次日收盘成交。"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from broad import CAL, BULL, h300, E, tr

def ret(s, dates, ix=None):
    s = s.reindex(s.index.union(dates)).ffill(); return (s / s.shift(1)).reindex(dates).fillna(1).values - 1
def run_port(W, R, dates, prev, rate, c, w0, trade=None, fee=None):
    F, X, TO = port(W, R, cash_leg(dates, prev, rate) if np.isscalar(rate) else rate, c, trade, w0, fee); return F, X, TO
def lagW(X, w0): return np.vstack([w0, X[:-1]])

# ---------- L-110 ----------
def erp_z():
    o = json.load(open(f'{REPO}/public/data/equity-bond-spread.json')); s = ser(o['rows'], 1)
    return (s - s.rolling(750, 375).mean()) / s.rolling(750, 375).std(ddof=0)
def l110_targets(kind, mode='next', delay=0):
    """每日收盘后的目标权重 [红利低波, 沪深300]。b_t 用 t−1 日及以前的 z。"""
    P = idx('H00300'); P = P[P.index.isin(CAL)]
    q = hold_state(P, BULL, mode=mode, delay=delay); T = q.pos if mode == 'old' else q
    if kind == 'fixed': b = pd.Series(0.5, T.index)
    else:
        z = erp_z().reindex(T.index.union(erp_z().index)).ffill().reindex(T.index).shift(1 + delay)
        b = pd.Series(np.where(z >= 1, .7, np.where(z <= -1, .3, .5)), T.index)
    return pd.DataFrame({'lv': b, 'hs': (1 - b) * T})
def L110(id_, name, kind, start, end='2026-11-27', save=True):
    dates, prev = window(CAL, start, end); fee = np.array([.002, .002]) / 252
    R = np.column_stack([ret(idx('H20269'), dates), ret(idx('H00300'), dates)])
    fb = 1 + R[:, 1] - .002 / 252; fb[0] *= 1 - C_ETF; fl = 1 + R[:, 0] - .002 / 252; fl[0] *= 1 - C_ETF
    def run(mode='next', delay=0, rate=CASH, c=C_ETF, shift=None):
        W = l110_targets(kind, mode, delay); w0 = W.reindex([prev]).values[0]; w = W.reindex(dates).values
        if shift is not None: w = np.stack([np.roll(w, s, 0) for s in shift]); w0 = w[:, -1]
        return run_port(w, R, dates, prev, rate, c, w0, fee=fee) + (w0,)
    F, X, TO, w0 = run(); yrs = (dates[-1] - prev).days / 365.25
    WL = lagW(X, w0); same, k = same_exposure(WL, R - fee, cash_leg(dates, prev, CASH), dates, prev)
    half = 1 + .5 * (R[:, 0] - fee[0]) + .5 * cash_leg(dates, prev, CASH)
    m = ~((dates >= '2021-02-18') & (dates <= '2024-02-05')); y = m.sum() / len(m) * yrs
    def cut(z): v = nav_of(z[m]); return float(v[-1] ** (1 / y) - 1), mdd(v)
    a, b = cut(F), cut(fb); dc, dm = a[0] - b[0], abs(a[1]) - abs(b[1])
    ex = {'variants': {'cash0': cmp2(run(rate=0)[0], fb, dates, prev), 'old_sell_same_close': cmp2(run(mode='old')[0], fb, dates, prev)}, 'same_exposure_weights': {'红利低波': float(k[0]), '沪深300': float(k[1])},
          'boom_removed': {'cagr': a[0], 'mdd': a[1], 'b_cagr': b[0], 'b_mdd': b[1], 'd_cagr': dc, 'd_mdd': dm, 'pass': bool(dc > dm and dc >= -.01)}}
    # 按旧口径：成本只对目标权重变化收（不计每日再平衡）
    W = l110_targets(kind, 'old'); w = np.vstack([W.reindex([prev]).values, W.reindex(dates).values]); cs = cash_leg(dates, prev, CASH)
    f = 1 + (w[:-1] * (R - fee)).sum(1) + (1 - w[:-1].sum(1)) * cs - C_ETF * np.abs(np.diff(w, axis=0)).sum(1); f[0] -= C_ETF * w[0].sum()
    ex['variants']['spec_accounting_old_sell'] = cmp2(f, fb, dates, prev)
    return entry(id_, name, dates, prev, F, fb, '沪深300全收益（扣 0.2% 年费）', {'一直持有红利低波': fl, '50%红利低波+50%现金': half}, same, X.sum(1), TO.sum() / yrs,
                 run(c=2 * C_ETF)[0], run(delay=1)[0], placebo(F, run(shift=shifts(len(dates)))[0], fb, dates, prev), extra=ex, save=save)

# ---------- L-096 ----------
def cny_windows(ix):
    d = pd.to_datetime(jload('calendar-cn-2026-11-30/inputs.json')['cny']['dates']); W = np.zeros(len(ix), bool); rows = []
    for x in d:
        if x < ix[5] or x > ix[-1]: continue
        a = ix.searchsorted(x, side='right'); b = ix.searchsorted(x) - 1
        W[max(b - 2, 0):min(a + 3, len(ix))] = True; rows.append((str(x.date()), str(ix[b].date()), str(ix[a].date())))
    return W, rows
def cal_weights(kind, ix, months=range(5, 11)):
    """收益日归属的权重 e_s（日历事先已知，前一日收盘即可调仓）。"""
    if kind == 'C1': return np.where(np.isin(ix.month, list(months)), .5, 1.0)[:, None] * np.array([1.0, 0.0])
    W, _ = cny_windows(ix); return np.where(W[:, None], [0., 1.], [1., 0.])
def L096(id_, name, kind, start, end='2026-11-27', save=True):
    dates, prev = window(CAL, start, end); fb = h300(dates, prev); yrs = (dates[-1] - prev).days / 365.25
    R = np.column_stack([ret(idx('H00300'), dates), ret(idx('H00852'), dates)])
    ef = cal_weights(kind, CAL); ef = pd.DataFrame(ef, CAL)
    sh3 = ser(jload('money-credit-cn-2026-11-30/inputs.json')['series']['shibor_3m']['rows'])
    allp = CAL[CAL <= dates[-1]]; r3 = sh3.reindex(sh3.index.union(allp)).ffill().shift(0).reindex(allp).shift(1)
    dep = pd.Series(np.where(allp <= pd.Timestamp('2006-08-18'), 1.71, 1.80), allp); r3 = r3.where(allp >= pd.Timestamp('2006-10-10'), dep).fillna(dep)
    cspec = (r3.reindex(dates) / 100 / 252).values
    def run(rate=CASH, c=C_ETF, delay=0, shift=None, E_=None, trade_daily=False):
        e = (ef if E_ is None else E_).shift(delay).bfill(); w0 = e.reindex(dates).values[0]; w = np.vstack([e.reindex(dates).values[1:], e.reindex(dates).values[-1:]])
        chg = np.r_[np.abs(np.diff(e.reindex(dates).values, axis=0)).sum(1) > 0, False] | (np.r_[dates.month[1:] != dates.month[:-1], False] if kind == 'C1' else False)
        if shift is not None:
            ee = e.reindex(dates).values; q = np.stack([np.roll(ee, s, 0) for s in shift]); w0 = q[:, 0]; w = np.concatenate([q[:, 1:], q[:, -1:]], 1)
            chg = np.concatenate([np.abs(np.diff(q, axis=1)).sum(2) > 0, np.zeros((len(shift), 1), bool)], 1); chg |= np.r_[dates.month[1:] != dates.month[:-1], False] if kind == 'C1' else False
        return run_port(w, R, dates, prev, rate, c, w0, trade=True if trade_daily else chg) + (w0,)
    F, X, TO, w0 = run(); WL = lagW(X, w0); same, k = same_exposure(WL, R, cash_leg(dates, prev, CASH), dates, prev)
    ex = {'variants': {'cash0': cmp2(run(rate=0)[0], fb, dates, prev), 'cash_shibor_spec': cmp2(run(rate=cspec)[0], fb, dates, prev)}}
    e = ef.reindex(dates).values; f = 1 + (e * R).sum(1) + (1 - e.sum(1)) * cspec - C_ETF * np.abs(np.diff(np.vstack([[1., 0.], e]), axis=0)).sum(1)
    h = 1 + R[:, 0]; ex['variants']['spec_accounting'] = cmp2(f, h, dates, prev)
    if kind == 'C1':
        import itertools
        S = list(itertools.combinations(range(1, 13), 6)); mo = dates.month.values; res = []
        for s in S: x = np.where(np.isin(mo, s), .5, 1.); res.append(1 + x * R[:, 0] + (1 - x) * cash_leg(dates, prev, CASH))
        n = nav_of(np.array(res)); y = yrs; sc = n[:, -1] ** (1 / y) - 1 + mdd(n); i0 = S.index((5, 6, 7, 8, 9, 10)); ex['month_permutation_924'] = {'p_score': float((sc >= sc[i0]).mean()), 'p_mdd': float((mdd(n) >= mdd(n)[i0]).mean()), 'p_cagr': float((n[:, -1] >= n[i0, -1]).mean())}
    if kind == 'C2':
        g = pd.Series(np.log(1 + R[:, 1]) - np.log(1 + R[:, 0]), dates)[e[:, 1] > .5]; y_ = g.groupby(g.index.year).sum(); ex['cny_window_excess_log_by_year'] = {int(a): round(float(b), 4) for a, b in y_.items()}; ex['share_years_positive'] = float((y_ > 0).mean())
        ex['post_index_launch_2014_10'] = segments(F, fb, dates, prev)['2015+']
    alt = {'一直持有中证1000全收益': 1 + R[:, 1]}
    return entry(id_, name, dates, prev, F, fb, '沪深300全收益', alt, same, X.sum(1), TO.sum() / yrs, run(c=2 * C_ETF)[0], run(delay=1)[0], placebo(F, run(shift=shifts(len(dates)))[0], fb, dates, prev), extra=ex, save=save)

# ---------- L-092 ----------
FEE = np.array([.005, .005, .008, .006, .003]) / 244
def ndx_cny():
    o = jload('etf-rotation-cn-2026-11-30/inputs.json.gz'); n, q, d, x = ser(o['yahoo_ndx']), ser(o['yahoo_qqq_close']), ser(o['yahoo_qqq_div']), ser(o['fred_dexchus'])
    n = n[n.index >= '2003-01-01']; q = q.reindex(n.index).ffill(); D = pd.Series(0.0, n.index)
    for t, v in d.items():
        i = n.index.searchsorted(t)
        if i < len(n) and t >= n.index[0]: D.iloc[i] += v
    f = (n / n.shift(1) + D / q.shift(1)).fillna(1); TR = f.cumprod(); fx = x.reindex(x.index.union(n.index)).ffill().reindex(n.index)
    return TR * fx
def l092_prices(a2_zz500=False):
    o = jload('etf-rotation-cn-2026-11-30/inputs.json.gz'); al = lambda s: s.reindex(s.index.union(CAL)).ffill().reindex(CAL)
    a1 = al(idx('H00300')); r5 = al(idx('H00905')).pct_change(fill_method=None); cy = al(idx('399606')).pct_change(fill_method=None)
    r2 = r5 if a2_zz500 else r5.where(CAL <= pd.Timestamp('2011-06-30'), cy); a2 = (1 + r2.fillna(0)).cumprod()
    u = ndx_cny(); pos = u.index.searchsorted(CAL, side='left') - 1      # 严格早于北京日期的最后一个美国收盘
    a3 = pd.Series(np.where(pos >= 0, u.values[np.maximum(pos, 0)], np.nan), CAL)
    return pd.DataFrame({'沪深300': a1, '创业板位': a2, '纳指': a3, '黄金': al(idx('au9999')), '国债': al(idx('000012'))})
def sig_C1(P, n=25, cols=(0, 1, 2, 3)):
    """每日收盘的目标资产编号。"""
    x = np.arange(n) - (n - 1) / 2; L = np.log(P.values[:, list(cols)]); T = len(P); s = np.full((T, len(cols)), -np.inf)
    for t in range(n - 1, T):
        y = L[t - n + 1:t + 1]; yc = y - y.mean(0); b = (x[:, None] * yc).sum(0) / (x @ x); ss = (yc ** 2).sum(0)
        r2 = np.where(ss > 0, b ** 2 * (x @ x) / np.where(ss > 0, ss, 1), 0); s[t] = (np.exp(250 * b) - 1) * r2
    s = np.where(np.isnan(s), -np.inf, s); j = s.argmax(1); return pd.Series(np.where(s.max(1) > 0, np.array(cols)[j], 4), P.index), s
def sig_C2(P, cols=(0, 1, 2, 3)):
    ix = P.index; last = np.r_[(ix.month[1:] != ix.month[:-1]), False]; me = np.flatnonzero(last); V = P.values; s = pd.Series(np.nan, ix)
    for k in range(12, len(me)):
        r = V[me[k - 1]] / V[me[k - 12]] - 1; c = list(cols); b = c[int(np.argmax(np.where(np.isnan(r[c]), -np.inf, r[c])))]; s.iloc[me[k]] = b if r[b] > r[4] else 4
    return s.ffill()
def onehot(h): return np.eye(5)[h.astype(int)]
def L092(id_, name, sig, start='2006-02-01', end='2026-11-27', zz=False, save=True):
    P = l092_prices(zz); dates, prev = window(CAL, start, end); fb = h300(dates, prev, 0.0); yrs = (dates[-1] - prev).days / 365.25
    R = np.column_stack([(P[c] / P[c].shift(1)).reindex(dates).fillna(1).values - 1 for c in P]); S = sig(P) if not isinstance(sig, tuple) else sig[0](P, cols=sig[1]); S = S[0] if isinstance(S, tuple) else S
    def run(c=C_ETF, delay=0, shift=None, sel=S, fee=FEE):
        h = sel.shift(1 + delay); w0 = onehot(h.reindex([prev]).fillna(4).values)[0]; w = onehot(h.reindex(dates).fillna(4).values)
        if shift is not None: w = np.stack([np.roll(w, s, 0) for s in shift]); w0 = w[:, -1]
        return run_port(w, R, dates, prev, np.zeros(len(dates)), c, w0, fee=fee) + (w0,)
    F, X, TO, w0 = run(); m1 = np.r_[True, dates.month[1:] != dates.month[:-1]]
    ew = run_port(np.full((len(dates), 5), .2), R, dates, prev, 0.0, C_ETF, np.full(5, .2), trade=m1, fee=FEE)[0]
    WL = lagW(X, w0); same, k = same_exposure(WL, R - FEE, np.zeros(len(dates)), dates, prev)
    f0 = R - FEE; same_close = None
    h0 = onehot(S.reindex(dates).values); h_1 = onehot(S.reindex([prev]).fillna(4).values)
    ideal = run_port(h0, R, dates, prev, np.zeros(len(dates)), C_ETF, h_1[0], fee=FEE)[0]
    names = list(P.columns); drop = {}
    for j in range(4):
        cols = tuple(i for i in range(4) if i != j); s2 = (sig_C1(P, cols=cols)[0] if sig in (sig_C1,) else sig_C2(P, cols=cols)) if sig in (sig_C1, sig_C2) else None
        if s2 is not None: drop[names[j]] = cmp2(run(sel=s2)[0], fb, dates, prev)
    a = F / ew; contr = {names[i]: float(np.log1p((WL[:, i:i + 1] * (R - FEE)[:, i:i + 1]).sum(1)).sum() / yrs) for i in range(5)}
    ex = {'variants': {'signal_day_close_ideal': cmp2(ideal, fb, dates, prev), 'no_fee_drag': cmp2(run(fee=None)[0], fb, dates, prev)}, 'leave_one_out': drop, 'time_share': dict(zip(names, WL.mean(0).round(4).tolist())), 'log_contribution_per_year': contr,
          'vs_ew5': cmp2(F, ew, dates, prev), 'segments_vs_ew5': segments(F, ew, dates, prev)}
    e = entry(id_, name, dates, prev, F, fb, '沪深300全收益', {'五类等权（每月调回）': ew}, same, X[:, :4].sum(1), TO.sum() / yrs, run(c=2 * C_ETF)[0], run(delay=1)[0], placebo(F, run(shift=shifts(len(dates)))[0], fb, dates, prev), extra=ex, save=save)
    return e

ETF5 = ['510300', '159915', '513100', '518880', '511010']
def L092etf(id_, name, sig, codes=ETF5, start='2013-10-08', end='2026-11-27', own_signal=False, save=True):
    """可交易版：信号默认用代理序列（与指数版相同），成交用 ETF 次日开盘价，含分红，不另扣费。"""
    dates, prev = window(CAL, start, end); fb = h300(dates, prev); yrs = (dates[-1] - prev).days / 365.25
    if own_signal: P = pd.DataFrame({c: E(c).P.reindex(E(c).P.index.union(CAL)).ffill().reindex(CAL) for c in codes})
    else: P = l092_prices()
    S = sig(P); S = S[0] if isinstance(S, tuple) else S
    on = np.column_stack([E(c).on.reindex(dates).fillna(1).values for c in codes]); id_a = np.column_stack([E(c).id.reindex(dates).fillna(1).values for c in codes])
    I = np.arange(len(dates))
    def run(c=C_ETF, delay=0, shift=None, on=on, id_a=id_a):
        h = S.shift(1 + delay).reindex(dates).fillna(4).values.astype(int)
        def one(h):
            q = np.r_[-1, h[:-1]]; o = np.where(q < 0, 1.0, on[I, np.maximum(q, 0)]); chg = np.where(q < 0, 1.0, np.where(q != h, 2.0, 0.0)); return o * (1 - c * chg) * id_a[I, h]
        if shift is not None: return np.stack([one(np.roll(h, s)) for s in shift])
        return one(h), h
    F, h = run(); R = on * id_a - 1; Wq = np.eye(5)[h]; same, k = same_exposure(Wq, R, np.zeros(len(dates)), dates, prev)
    m1 = np.r_[True, dates.month[1:] != dates.month[:-1]]; ew = run_port(np.full((len(dates), 5), .2), R, dates, prev, 0.0, C_ETF, np.full(5, .2), trade=m1)[0]
    ex = {'vs_ew5': cmp2(F, ew, dates, prev), 'time_share': dict(zip(codes, Wq.mean(0).round(4).tolist()))}
    if codes[2] == '513100':
        nav = ser(jload('etf-rotation-cn-2026-11-30/inputs.json.gz')['em_nav_513100'], 2); nav = nav[nav.index >= '2013-05-15']   # 累计净值（含拆分调整、无分红）
        unit = ser(jload('etf-rotation-cn-2026-11-30/inputs.json.gz')['em_nav_513100'], 1); C = E('513100').C
        prem = (C / unit.reindex(C.index) - 1).dropna(); lagn = unit.reindex(unit.index.union(C.index)).ffill().shift(1).reindex(C.index); prem_lag = (C / lagn - 1).dropna(); prem_lag = prem_lag[prem_lag.index != pd.Timestamp('2022-01-14')]
        p = prem.reindex(dates).ffill(); H = h == 2; ent = np.flatnonzero(H & (np.r_[-1, h[:-1]] != 2)); exi = np.flatnonzero(~H & (np.r_[-1, h[:-1]] == 2))
        # 513100 段换成净值收益（前一日净值已公布）：溢价变化的影响
        nr = (nav / nav.shift(1)).reindex(dates).fillna(1).values; on2, id2 = on.copy(), id_a.copy(); q = np.r_[-1, h[:-1]] == 2
        on2[:, 2] = np.r_[1, nr[:-1]]; id2[:, 2] = 1.0      # 北京 d 日开盘价反映美国 d−1 日收盘，所以隔夜段用前一日净值涨跌
        ex['qdii_513100'] = {'premium_same_day_nav_by_year': {int(y): {'mean': round(float(v.mean()), 4), 'p95': round(float(v.quantile(.95)), 4), 'max': round(float(v.max()), 4)} for y, v in prem.groupby(prem.index.year)},
            'held_days': int(H.sum()), 'held_share_premium_gt5': float((p[H] > .05).mean()), 'held_share_premium_gt10': float((p[H] > .10).mean()), 'avg_premium_at_entry': float(p.iloc[ent].mean()), 'avg_premium_at_exit': float(p.iloc[exi].mean()) if len(exi) else None,
            'max_premium_at_entry': float(p.iloc[ent].max()), 'n_entries': int(len(ent)), 'with_nav_return_instead': cmp2(run(on=on2, id_a=id2)[0], fb, dates, prev), 'premium_at_end': float(p.iloc[-1])}
    return entry(id_, name, dates, prev, F, fb, '沪深300全收益', {'五只ETF等权（每月调回）': ew}, same, (h != 4).astype(float), float((np.diff(np.r_[-1, h]) != 0).sum() * 2 / yrs), run(c=2 * C_ETF)[0], run(delay=1)[0],
                 placebo(F, run(shift=shifts(len(dates))), fb, dates, prev), extra=ex, save=save)

if __name__ == '__main__':
    st = sys.argv[1]; out = []
    if st == 'cal':
        out.append(L110('L-110/C1', 'LV-F2：红利低波底仓（息差倾斜）+ 沪深300影子择时，2014 年起', 'z', '2014-01-02'))
        out.append(L110('L-110/C2', 'LV-MIX50：底仓恒为一半', 'fixed', '2014-01-02'))
        out.append(L110('L-110/C1-2007', 'LV-F2，含 2008（2014 年前红利低波是回填）', 'z', '2007-01-04'))
        out.append(L096('L-096/C1', '五月卖出半仓（5–10 月 50%）', 'C1', '2005-01-04'))
        out.append(L096('L-096/C2', '春节前后 6 天换中证 1000', 'C2', '2005-01-04'))
    if st == 'rot':
        out.append(L092('L-092/C1', '四资产 25 日斜率×R² 轮动（指数代理）', sig_C1))
        out.append(L092('L-092/C2', '四资产 12−1 月双动量（指数代理）', sig_C2))
        out.append(L092('L-092/C1-zz500', 'C1，创业板位全程用中证 500', sig_C1, zz=True, save=False)); out.append(L092('L-092/C2-zz500', 'C2，创业板位全程用中证 500', sig_C2, zz=True, save=False))
    if st == 'rotetf':
        out.append(L092etf('L-092/C1-etf', 'C1 可交易 ETF 版（次日开盘）', sig_C1)); out.append(L092etf('L-092/C2-etf', 'C2 可交易 ETF 版（次日开盘）', sig_C2))
        out.append(L092etf('L-092/C1-etf-ownsig', 'C1 ETF 版，信号也用 ETF 自己复权价', sig_C1, own_signal=True)); out.append(L092etf('L-092/C2-etf-ownsig', 'C2 ETF 版，信号也用 ETF 自己复权价', sig_C2, own_signal=True, start='2014-08-01'))
        sw = {}
        for nm, cs in {'A1→上证50': ['510050', '159915', '513100', '518880', '511010'], 'A1→上证180': ['510180', '159915', '513100', '518880', '511010'], 'A2→中小100': ['510300', '159902', '513100', '518880', '511010'], 'A2→中证500': ['510300', '510500', '513100', '518880', '511010'], 'A1→深证100': ['159901', '159915', '513100', '518880', '511010'], 'A2→上证50': ['510300', '510050', '513100', '518880', '511010']}.items():
            for k, s in (('C1', sig_C1), ('C2', sig_C2)):
                e = L092etf(f'swap-{k}-{nm}', nm, s, cs, own_signal=True, start='2014-08-01', save=False); sw[f'{k} {nm}'] = {'cagr': e['strategy']['cagr'], 'mdd': e['strategy']['mdd'], 'd_cagr': e['d_cagr'], 'd_mdd': e['d_mdd'], 'pass': e['pass'], 'd_cagr_vs_ew5': e['vs_ew5']['d_cagr'], 'd_mdd_vs_ew5': e['vs_ew5']['d_mdd'], 'pass_vs_ew5': e['vs_ew5']['pass']}
        json.dump(sw, open(f'{HERE}/swap-check-rotation.json', 'w'), ensure_ascii=False, indent=1)
    json.dump(out, open(f'/private/tmp/bwrb/cn/part_{st}.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
