"""L-037 S1/S2、L-026 P2、L-077 K2（L-141）：月末信号不变，成交由「同一月末收盘」改为「次月首个交易日收盘」。
Ken French 日收益（L-040 入库文件）；K2 的管理期货只有 AQR 月度，月内几何均摊（日内回撤会低估）。只读、不落盘。"""
import importlib.util, json, sys
from pathlib import Path
import numpy as np, pandas as pd
sys.dont_write_bytecode = True
R = Path(__file__).resolve().parents[3]
def imp(n, p, *a):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); sys.modules[n] = m; s.loader.exec_module(m); return m
Q = imp('l040', R / 'daily-recheck-2026-11-28/run.py')
d12 = Q.read_kf_daily('12_Industry_Portfolios_daily_CSV.zip'); d49 = Q.read_kf_daily('49_Industry_Portfolios_daily_CSV.zip'); ff = Q.read_kf_daily('F-F_Research_Data_Factors_daily_CSV.zip')
def st(x, dates, rf):
    nav = np.r_[1.0, np.cumprod(1 + x)]; yrs = ((dates[-1] - dates[0]).days + 1) / 365.25
    mk = Q.month_key(dates); me = np.r_[1.0, nav[1:][np.r_[mk[1:] != mk[:-1], True]]]
    dd = lambda v: 100 * (v / np.maximum.accumulate(v) - 1).min()
    return 100 * (nav[-1] ** (1 / yrs) - 1), dd(nav), dd(me), Q.sharpe(x, rf)
f = lambda s: f'{s[0]:.2f}/{s[1]:.2f}（月末 {s[2]:.2f}）夏普 {s[3]:.3f}'
def verdict(c, h):
    a, d = c[0] - h[0], h[1] - c[1]; d = abs(c[1]) - abs(h[1])
    return f'Δ {a:+.2f}/{d:+.2f} ' + ('过线' if a > d and a >= -1 else '护栏挡' if a > d else '不过')
# ---- L-037
kf = pd.read_csv(Q.KF12_M, dtype={'month': str}).set_index('month') / 100; picks = Q.r1_monthly_picks(kf)
days = d12.loc['1927-07-01':'2026-09-30']; dates = days.index; mk = Q.month_key(dates); months = list(dict.fromkeys(mk))
seg0 = np.searchsorted(np.array(months), mk); seg1 = np.r_[0, seg0[:-1]]
X = np.nan_to_num(days[Q.SECTORS].to_numpy()); rf = ff.loc[dates, 'RF'].to_numpy(); mkt = (ff.loc[dates, 'Mkt-RF'] + ff.loc[dates, 'RF']).to_numpy()
fee = lambda s, to: 1 - .001 * to - .001 / 12
S1 = {}
for nm, seg in (('月末收盘', seg0), ('次月首日', seg1)):
    ew, _ = Q.run_segments(X, seg, [{i: 1 / 11 for i in range(11)}] * len(months), fee)
    for k in ('S1', 'S2'):
        net, _ = Q.run_segments(X, seg, [{i: 1 / 3 for i in picks[k][Q.month_after(m, -1)]} for m in months], fee)
        if k == 'S1': S1[nm] = net
        for lab, lo in (('1927-07 起', '1927'), ('2000 起', '2000'), ('2015 起', '2015')):
            q = mk >= lo; a, e, h = (st(z[q], dates[q], rf[q]) for z in (net, ew, mkt))
            print(f'L-037 {k} {nm} {lab}: {f(a)} | 等权 {f(e)} ΔS {a[3]-e[3]:+.3f} | 大盘 {f(h)} ΔS {a[3]-h[3]:+.3f} {verdict(a, h)}')
# ---- L-026 P2
def shift(dt):
    k = Q.month_key(dt); m = np.array(list(dict.fromkeys(k))); s = np.searchsorted(m, k); return np.r_[0, s[:-1]]
for nm, fn in (('月末收盘', None), ('次月首日', shift)):
    r = Q.r2_run(d49, ff, 'P2', seg_dates_fn=fn); e = Q.r2_eval(r, *Q.R2_MAIN); a, h = st(r['S'], r['dates'], r['rf']), st(r['M'], r['dates'], r['rf'])
    hv = [Q.r2_eval(r, *w) for w in Q.R2_HALVES]
    print(f"L-026 P2 {nm} 1934–1972: {f(a)} | 市场 {f(h)} ΔS {a[3]-h[3]:+.3f} L {e['L']:.3f} 两半ΔS {[round(x['S']['sharpe']-x['M']['sharpe'],3) for x in hv]} {verdict(a, h)}")
# ---- L-077 K2
sys.path.insert(0, str(R / 'strategy-optimize-r2-2026-11-30')); sys.argv = ['x']
import r2common as C
M = C.M; D, _ = C.load(); MF = D.sleeves['MF']; ms = M.months('1987-01', M.MF_END); q = (mk >= ms[0]) & (mk <= ms[-1]); dd_ = dates[q]; mq = mk[q]; n = pd.Series(mq).value_counts()
def k2(sec, k, use_mf=True, cost=.0005):
    h, out, v, first = None, [], 1.0, {}
    for i, m in enumerate(mq):
        j = first.setdefault(m, i); g0 = 1.0
        if i - j == k or h is None:
            mm = m if (i - j >= k) else M.add_month(m, -1); w = D.w(mm, 1); s = min(.15, 1 - w) if use_mf else 0.0; new = np.array([w, s, 1 - w - s])
            if h is not None: g0 = 1 - cost * np.abs(new - h).sum()
            h = new
        g = h * (1 + np.array([sec[i], (1 + MF[m]) ** (1 / n[m]) - 1, (1 + D.RF[m]) ** (1 / n[m]) - 1])); out.append(g0 * g.sum() - 1); h = g / g.sum()
    return np.array(out)
H = st(mkt[q], dd_, rf[q]); print('大盘', f(H))
for nm, k in (('月末收盘', 0), ('次月首日', 1)):
    B = st(k2(mkt[q], k, False), dd_, rf[q])
    for lab, mf in (('K1', False), ('K2', True)):
        a = st(k2(S1[nm][q], k, mf), dd_, rf[q]); print(f'L-077 {lab} {nm}: {f(a)} | 对大盘 {verdict(a, H)} | 现行 {f(B)} {verdict(a, B)}')
