"""质询：安慰剂 p 的平移单位与多重检验。① L-096 C1 按日平移会每隔约 244 天回到同一日历，改为只看一年内的相位；② cn 各策略 p 合并 Holm。只读。"""
import json, sys, warnings; warnings.filterwarnings("ignore")
from pathlib import Path
import numpy as np, pandas as pd
sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent)); import cross_cn_rule4 as X
s = X.sh; d = s.index[(s.index >= '2005-01-04') & (s.index <= X.END)]; r = (s / s.shift(1)).reindex(d).values - 1; y = (d[-1] - pd.Timestamp('2004-12-31')).days / 365.25; N = len(d)
def f(w): v = w * r + (1 - w) * .015 / 244 - .001 * np.abs(np.diff(np.r_[w[0], w])); n = np.cumprod(1 + v); return 100 * (n[-1] ** (1 / y) - 1), 100 * X.mdd(n)
def cal(k): m = (d - pd.Timedelta(days=int(k))).month; return np.where((m >= 5) & (m <= 10), .5, 1.)
b = f(cal(0)); print('L-096 C1 半仓 5–10 月 %.2f/%.2f' % b); ph = np.arange(7, 359, 7); z = np.array([f(cal(k)) for k in ph]); g = lambda a, c: (1 + (a >= c - 1e-12).sum()) / (1 + len(a))
print(f'  日历相位平移（7 天一步，{len(ph)} 个）p：得分 {g(z.sum(1), sum(b)):.3f} 年化 {g(z[:,0], b[0]):.3f} 回撤 {g(z[:,1], b[1]):.3f}；相位 ±60 天以外 {g(z[(ph>=60)&(ph<=305)].sum(1), sum(b)):.3f}')
w = cal(0); K = np.arange(21, N - 21, 5); q = np.array([sum(f(np.roll(w, k))) for k in K]); near = np.minimum(K % 243, 243 - K % 243) <= 15; print(f'  按日循环平移 p {g(q, sum(b)):.3f}；其中与原日历错开 ≤ 15 天的占 {near.mean():.0%}，它们在「不输原信号」里占 {near[q >= sum(b)].mean():.0%}' if (q >= sum(b)).any() else '')
R = {e['id']: e['placebo_p'] for e in json.load(open(Path(__file__).resolve().parents[2] / 'cn/results.json')) if e['placebo_p'] is not None}
def holm(D):
    o = sorted(D.items(), key=lambda x: x[1]); m = len(o); c = 0; return {k: (p, c := max(c, min(1, (m - i) * p))) for i, (k, p) in enumerate(o)}
main = ['L-004/etf4', 'L-152/yearly', 'L-110/C1', 'L-096/C1', 'L-096/C2', 'L-047/C1', 'L-117/C1', 'L-092/C1', 'L-092/C2']
print('每条策略取一个主口径 m =', len(main)); [print('  ', k, '%.4f → %.3f' % v) for k, v in holm({k: R[k] for k in main}).items()]
two = main + ['L-004/etf4-510880', 'L-152/yearly-510880', 'L-152/base', 'L-152/base-510880']; print('再计入两种分母与两种 L-152 写法 m =', len(two)); [print('  ', k, '%.4f → %.3f' % v) for k, v in holm({k: R[k] for k in two}).items()]
