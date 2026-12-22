"""方案的不利假设。A 股腿每年恢复各半。真实成本：转债每年少 1.3（分 2–3 天成交），A 股腿少 0.97（红利低波不再有打新收益）。"""
import io, contextlib, runpy
from pathlib import Path
import numpy as np
with contextlib.redirect_stdout(io.StringIO()): g = runpy.run_path(str(Path(__file__).with_name('portfolio.py')))
port, st, U, A, L, LB, hold, C, CB, H3 = (g[k] for k in ('port','st','U','A','L','LB','hold','C','CB','H3'))
cut = lambda s, x: s * np.exp(-x * (s.index - s.index[0]).days.values / 365.25)
ok = lambda c, b, m, k: (c - b) > (k - m) and c - b >= -.01
U2 = {'一半R2': U['一半持有一半R2'], '全部持有': hold, '全部R2': U['R2']}
def line(n, p, w, bp, bw, a):
    b, k = st(port(bp, bw, a)); c, m = st(port(p, w, a)); print(f'  {n:30} {c*100:6.2f}/{m*100:6.1f}  {(c-b)*100:+.2f} / {(k-m)*100:+.1f}', '过' if ok(c, b, m, k) else '不过')
print('80/10/10，2019-12-31 起')
for n, u in U2.items():
    for t, p in {'原样': [u, C, A['④+红利低波']], '扣真实成本': [u, cut(C, .013), cut(A['④+红利低波'], .0097)], '转债和A股零超额': [u, CB, H3]}.items(): line(n + ' ' + t, p, [.8, .1, .1], [hold, CB, H3], [.8, .1, .1], '2019-12-31')
for a in ('2005-12-30', '2009-12-31', '2015-12-31'):
    print('80/20，', a, '起')
    for n, u in U2.items():
        for t, x in {'原样': L, '扣真实成本': cut(L, .01), 'A股零超额': LB}.items(): line(n + ' ' + t, [u, x], [.8, .2], [hold, LB], [.8, .2], a)
print('2008 段'); 
for n, u in U2.items(): print('  ', n, '%.1f / %.1f' % tuple(v * 100 for v in st(port([u, L], [.8, .2], '2007-10-31', '2009-12-31'))))
print('17 个起点过线')
for n, u in U2.items(): print('  ', n, {t: int(sum(g['passed']([u, x], [.8, .2], [hold, LB], [.8, .2], f'{y-1}-12-31') for y in range(2006, 2023))) for t, x in {'原样': L, '扣真实成本': cut(L, .01), 'A股扣3': cut(L, .03), 'A股零超额': LB}.items()})
