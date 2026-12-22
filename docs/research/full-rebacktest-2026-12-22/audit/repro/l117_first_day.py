"""L-117：月末收盘算信号、同一月末收盘成交。改成次月第 1 / 第 3 个交易日收盘成交（各市场自己的日历），资产收益区间相应后移；信号不变。不写盘。"""
from pathlib import Path
import sys
F = Path(__file__).resolve().parents[3] / 'three-market-sizing-2026-12-01/run.py'
src = F.read_text().split('# ---------------- 主计算 ----------------')[0]
full = F.read_text().splitlines()
defs = '\n'.join(l for l in full if l.startswith(('RULES = {', 'F = {c')))
g = {'__file__': str(F), '__name__': 'x'}; exec(compile(src + '\n' + defs, str(F), 'exec'), g)
import pandas as pd
me0 = g['me']
def late(k):
    def f(s):  # 月 m 的「月末价」= m+1 月第 k 个交易日收盘
        x = s.groupby(s.index.to_period('M')).nth(k - 1); x.index = x.index.to_period('M') - 1; return x
    return f
def rets(me):
    d = g['daily']; A, N, O, E = g['A_'], g['N_'], g['O_'], g['E_']
    X = me(d(A['fred_dexchus'])); Z = X / me(d(N['fred_dexhkus'])); S = me(d(A['yh_sp500tr'])); H = me(d(A['csi_h00300']))
    hs = me(d(O['yahoo_hsi_daily'])); B = me(d(E['em_000012'])); p = g['BASE']
    rh = hs / hs.shift(1) - 1 + g['dH'].reindex(hs.index)
    return {'US': S * X / (S.shift(1) * X.shift(1)) - 1 - p['fU'] / 12, 'A': H / H.shift(1) - 1 - p['fA'] / 12,
            'H': (1 + rh) * (Z / Z.shift(1)) - 1 - p['fH'] / 12, 'CASH': g['CASH'], 'BOND': B / B.shift(1) - 1}
M = g['MAIN']; fA, fH = g['F']['C1']['A'], g['F']['C1']['H']
kA, kH = (sum(f[t - 1] for t in M) / len(M) for f in (fA, fH))
for n, m, ms in (('月末收盘', me0, M), *((f'次月第{k}日', late(k), M if k == 1 else M[:-1]) for k in (1, 2, 3, 5, 8))):
    R = rets(m); s = lambda a, b: g['stats'](g['port'](ms, a, b, rets=R))
    c, b, k = s(fA, fH), s(1.0, 1.0), s(float(kA), float(kH))
    print(n, *(f"{l} {100*x['cagr']:.2f}/{100*x['mdd']:.2f}" for l, x in (('C1', c), ('B', b), ('K', k))),
          f"| D1 {100*(c['mdd']-b['mdd']):+.2f} D2 {100*(c['cagr']-b['cagr']):+.2f} D3(对同平均仓位) {100*(c['cagr']-k['cagr']):+.2f}")
