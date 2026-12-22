"""交叉质询：用自己的净值核对审计 N1、N2、N10、N11、V3、V4 的数字。不 import 审计代码；V3/V4 的候选序列读旧研究结果文件。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
PR = Path('/private/tmp/bwrb/series'); M = Mkt(); RS = HERE.parents[1]
rd = lambda p: pd.read_csv(p, parse_dates=['date']).set_index('date'); f = lambda s: f"{s['cagr']*100:.2f}/{s['mdd']*100:.2f}（月末 {s['mdd_monthly']*100:.2f}）"
def show(nm, a, b, d):
    A, B = stats(a, d), stats(b, d); j = judge(A, B); print(f"{nm}: {f(A)} | 对照 {f(B)} | 按日 {j['d_cagr']*100:+.2f}/{j['d_mdd']*100:+.2f} {j['pass']} | 月末回撤差 {(abs(A['mdd_monthly'])-abs(B['mdd_monthly']))*100:+.2f} {'过' if j['d_cagr'] > abs(A['mdd_monthly'])-abs(B['mdd_monthly']) else '不过'}")
v = rd(HERE / 'series/L-007_v2.2.csv')
for e in ('2026-11-30', '2026-10-05', '2026-09-03'):
    x = v.loc[:e]; show(f'N1 v2.2 到 {x.index[-1].date()}', x.strategy.to_numpy(), x.benchmark.to_numpy() / x.benchmark.iloc[0], x.index)
r2 = rd(PR / 'L-078_R2.csv'); show('N2 R2', r2.strategy.to_numpy(), r2.benchmark.to_numpy(), r2.index)
k2, B = rd(PR / 'L-077_K2.csv'), rd(HERE / 'series/L-078_B.csv'); assert (k2.index == B.index).all(); show('N11 K2 对 v2.2（首日、0.05%）', k2.strategy.to_numpy(), B.strategy.to_numpy(), k2.index)
i = v.index.intersection(k2.index); show('N11 K2 对 v2.2（第 3 日、0.10%）', *(z.strategy.loc[i].to_numpy() / z.strategy.loc[i[0]] for z in (k2, v)), i)
show('    R2 对 v2.2（首日、0.05%）', r2.strategy.to_numpy(), B.strategy.to_numpy(), r2.index)
# V3 / V4：1978-01…2025-12 的美国市场与标普全收益
F = kf('F-F_Research_Data_Factors', True); mk = (F['Mkt-RF'] + F['RF']).loc['1978-01-01':'2025-12-31']; q = np.cumprod(np.r_[1, 1 + mk]); dd = pd.DatetimeIndex(np.r_[[pd.Timestamp('1977-12-30')], mk.index]); us = stats(q, dd); print('KF 市场 1978-2025', f(us))
a, e = M.end('1977-12-31'), M.end('2025-12-31'); sp = stats(np.cumprod(np.r_[1, 1 + M.eq[a + 1:e + 1, 0]]), M.d[a:e + 1]); print('标普全收益 1978-2025', f(sp))
for nm, p, k in (('V3 L-034 C1', 'country-momentum-2026-11-26', 'C1'), ('V4 L-036 T2', 'trend-momentum-2026-11-26', 'T2'), ('V4 L-036 T1', 'trend-momentum-2026-11-26', 'T1')):
    c = json.load(open(RS / p / 'results.json'))['main'][k]['full']['cand']
    for n, b in (('KF 市场', us), ('标普', sp)): dc, dm = c['cagr'] - b['cagr'], -c['maxDd'] - abs(b['mdd_monthly']) if c['maxDd'] < 0 else c['maxDd'] - abs(b['mdd_monthly']); print(f"{nm} 对{n}（月末口径）: {c['cagr']*100:.2f}/{c['maxDd']*100:.2f} → {dc*100:+.2f}/{dm*100:+.2f} {'过' if dc > dm and dc >= -.01 else '不过'}")
