"""L-096：日历仓位。原写法在月末最后一个交易日收盘换仓（日历事先已知，不算前视）；这里推迟 1 日（次月首个交易日收盘）与 3 日。按日回撤。"""
import sys
from pathlib import Path
sys.dont_write_bytecode = True
import numpy as np
F = Path(__file__).resolve().parents[3] / 'calendar-cn-2026-11-30/run.py'
src = F.read_text(); cut = src.index('def crisis_segments'); g = {'__file__': str(F), '__name__': 'x'}; exec(compile(src[:cut], str(F), 'exec'), g)
P = lambda W: g['periods'](g['run'](W)); H = g['P_H']; C1 = g['W_single'](0, g['months_frac'](range(5, 11))); C2 = g['W_switch'](g['window_days'](3, 3), 2)
def lag(W, k): return W if k == 0 else np.vstack([np.repeat(W[:1], k, 0), W[:-k]])
for nm, W in (('C1 五月卖出', C1), ('C2 春节换中证1000', C2)):
    for k in (0, 1, 3):
        r = P(lag(W, k))
        for w in ('main', 'r6'):
            a, h = r[w], H[w]; print(nm, f'晚 {k} 日', w, f"{100*a['cagr']:.2f}/{100*a['mdd']:.2f} 夏普 {a['sharpe']:.3f} | 持有 {100*h['cagr']:.2f}/{100*h['mdd']:.2f} | Δ {100*(a['cagr']-h['cagr']):+.2f}/{100*(h['mdd']-a['mdd']):+.2f}")
