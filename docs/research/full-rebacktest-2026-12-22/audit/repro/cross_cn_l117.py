"""质询：L-117 我的 −0.13/−12.85 与 cn 的 −0.38/−13.42 差在哪。用原研究的票，自己按日记账；逐项切换现金利率、回撤口径、成交日历、利率发布滞后。不写盘。"""
from pathlib import Path
import sys, numpy as np, pandas as pd
F = Path(__file__).resolve().parents[3] / 'three-market-sizing-2026-12-01/run.py'; full = F.read_text()
g = {'__file__': str(F), '__name__': 'x'}; exec(compile(full.split('# ---------------- 主计算 ----------------')[0] + '\n' + '\n'.join(l for l in full.splitlines() if l.startswith(('RULES = {', 'F = {c'))), str(F), 'exec'), g)
D = g['daily']; us, a, hs, fx, hk = D(g['A_']['yh_sp500tr']), D(g['A_']['csi_h00300']), D(g['O_']['yahoo_hsi_daily']), D(g['A_']['fred_dexchus']), D(g['N_']['fred_dexhkus'])
cal = us.index.union(a.index).union(hs.index); cal = cal[(cal >= '2007-03-01') & (cal <= '2026-10-31')]; al = lambda s: s.reindex(s.index.union(cal)).ffill().reindex(cal)
dv = (g['d2800'] / D(g['O_']['em_2800_fqt0']).shift(1)).reindex(cal).fillna(0) if hasattr(g['d2800'], 'reindex') else 0
U = al(us) * al(fx); Z = al(fx) / al(hk); H = al(hs); R = pd.DataFrame({'U': U / U.shift(1) - 1, 'A': al(a) / al(a).shift(1) - 1, 'H': (H / H.shift(1) + dv) * Z / Z.shift(1) - 1})
both = cal[cal.isin(a.index) & cal.isin(hs.index)]; first = both[np.r_[True, both.month[1:] != both.month[:-1]]]; first = first[first >= '2007-04-01']
T = np.array([.43, .36, .21]); fee = np.array([.01, .002, .006]); IR = g['CASH'] * 12
def run(fA, fH, cash):
    i0 = cal.get_loc(first[0]); w = None; v = 1.0; out = []; fs = set(first)
    for i in range(i0, len(cal)):
        t = cal[i]
        if i > i0:
            n = (t - cal[i - 1]).days; c = 1.015 ** (n / 365.25) - 1 if cash == '1.5%' else float(IR[t.to_period('M')]) * n / 365.25
            x = w * (1 + R.values[i] - fee * n / 365.25); gr = x.sum() + (1 - w.sum()) * (1 + c); v *= gr; w = x / gr
        if t in fs:
            m = t.to_period('M') - 1; q = T * [1, fA if np.isscalar(fA) else fA[m], fH if np.isscalar(fH) else fH[m]]
            if w is not None: v *= 1 - .0015 * np.abs(q - w).sum()
            w = q
        out.append(v)
    return pd.Series(out, cal[i0:])
def st(s, monthly=False):
    y = (s.index[-1] - s.index[0]).days / 365.25; z = s.groupby(s.index.to_period('M')).last() if monthly else s; z = np.r_[1, z.values]; return 100 * (s.iloc[-1] ** (1 / y) - 1), 100 * (z / np.maximum.accumulate(z) - 1).min()
fA, fH = g['F']['C1']['A'], g['F']['C1']['H']; ms = [t.to_period('M') - 1 for t in first]
def line(n, fA, fH, cash):
    kA, kH = np.mean([fA[m] for m in ms]), np.mean([fH[m] for m in ms]); s, b, k = run(fA, fH, cash), run(1., 1., cash), run(kA, kH, cash)
    x, y, z = st(s), st(b), st(k); p, q = st(s, 1), st(b, 1); print(f'{n}: C1 {x[0]:.2f}/{x[1]:.2f}（月末 {p[1]:.2f}） 固定 {y[0]:.2f}/{y[1]:.2f}（{q[1]:.2f}） | 对固定 年化 {x[0]-y[0]:+.2f} 按日回撤 {abs(x[1])-abs(y[1]):+.2f} 月末回撤 {abs(p[1])-abs(q[1]):+.2f} | 对同仓位 {x[0]-z[0]:+.2f}')
line('按日 空仓=银行间利率', fA, fH, 'IR'); line('按日 空仓=1.5%', fA, fH, '1.5%')
def fr(ir, k):     # 只把利率票换来源 / 滞后
    vs = {x: dict(y) for x, y in g['VOTES'].items()}; r = ir.copy(); r.index = r.index + k; vs['A']['L'] = g['liq_vote'](r); return g['frac'](vs['A'], 'prop'), g['frac'](vs['H'], 'prop')
import json; sb = json.load(open(F.parents[1] / 'money-credit-cn-2026-11-30/inputs.json'))['series']['shibor_3m']['rows']; sb = D(sb); mm = sb.groupby(sb.index.to_period('M')).mean(); me = sb.groupby(sb.index.to_period('M')).last()
for n, ir, k in (('FRED 晚 1 月', g['IR'], 1), ('FRED 晚 2 月', g['IR'], 2), ('SHIBOR 月均（当月可得）', mm.combine_first(g['IR']), 0), ('SHIBOR 月末（当月可得）', me.combine_first(g['IR']), 0)):
    a1, h1 = fr(ir, k)
    for c in ('IR', '1.5%'): line(f'{n} 空仓={c}', a1, h1, c)
