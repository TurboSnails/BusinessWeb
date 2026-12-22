"""终审：自己的组合引擎（cross_us_portfolio.port：首日收盘再平衡、0.1%）。① R2 占美股 0–100% ② A 股、转债零超额与真实成本 ③ 机械对照：把 R2 换成不择时的固定减仓 ④ 当前目标。只读各组净值。"""
import sys, io, contextlib; from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent))
with contextlib.redirect_stdout(io.StringIO()): import cross_us_portfolio as G; from cross_us_core import D, CASH, SP, TIER, SIG, TR, refill, P
import numpy as np, pandas as pd
H, R, X, B, C, CB, AL, H3 = G.u['持有标普'], G.u['R2'], G.PX, G.PB, G.C, G.CB, G.AL, G.H3
cs = pd.Series(np.cumprod(1 + CASH), D); Y = range(2005, 2022); F = '新'
def cut(s, x): return s * np.exp(-x * (s.index - s.index[0]).days.values / 365.25)
def nv(parts, w, a, end=None): n = G.port(parts, w, a, F, '首日', .001); return n if end is None else n.loc[:end]
def diff(p, w, b, bw, a, end=None): s, t = G.st(nv(p, w, a, end)), G.st(nv(b, bw, a, end)); d = s[0] - t[0], abs(s[1]) - abs(t[1]); return *d, d[0] > d[1] and d[0] >= -1, *s
f = lambda d: f"{d[0]:+.2f}/{d[1]:+.2f}{'过' if d[2] else '×'}"
B2, B3 = ([(H, 1), (B, 0)], [.8, .2]), ([(H, 1), (CB, 0), (H3, 0)], [.8, .1, .1])
W = [('2005-12-30', None), ('2007-10-31', '2009-12-31'), ('2009-12-31', None), ('2015-12-31', None)]
def line(n, us, a, c=C, a3=AL):      # us: [(净值, 是否美元, 占美股比例)]
    p2, w2 = [(s, u) for s, u, _ in us] + [(a, 0)], [.8 * x for *_, x in us] + [.2]; o = [f(diff(p2, w2, *B2, s, e)) for s, e in W]; q = [diff(p2, w2, *B2, f'{y}-12-31') for y in Y]
    p3, w3 = [(s, u) for s, u, _ in us] + [(c, 0), (a3, 0)], [.8 * x for *_, x in us] + [.1, .1]; z = diff(p3, w3, *B3, '2019-12-31'); print(f'{n:22} 短 {z[3]:.2f}/{z[4]:.1f} {f(z)} | 长/08段/2010/2015', ' '.join(o), f'| 起点 {sum(x[2] for x in q)}/17 其中跑赢 {sum(x[0] > 0 for x in q)} 最差 {min(x[0] for x in q):+.2f}')
mix = lambda x, r=R: [(H, 1, 1 - x), (r, 1, x)]
if __name__ == '__main__':
    print('① R2 占美股比例'); [line(f'R2 {x:.0%}', mix(x), X) for x in (0, .25, .4, .5, .6, .65, .7, .75, .85, 1)]
    print('② A 股、转债零超额'); [line(f'R2 {x:.0%} 零超额', mix(x), B, CB, H3) for x in (0, .25, .5, .75, 1)]
    line('R2 50% 真实成本', mix(.5), cut(X, .01), cut(C, .013), cut(AL, .0097)); line('R2 50% 上限成本', mix(.5), cut(X, .01), cut(C, .015), cut(AL, .012)); line('持有 真实成本', mix(0), cut(X, .01), cut(C, .013), cut(AL, .0097))
    print('③ 机械对照：美股一部分换成美元现金，不看任何信号'); [line(f'现金 {x:.0%} 零超额', mix(x, cs), B, CB, H3) for x in (.05, .1, .15, .2)]; [line(f'现金 {x:.0%}', mix(x, cs), X) for x in (.05, .1, .15, .2)]
    print('④ R2 换版本'); V = Path('/private/tmp/bwrb/series')
    for k in ('L-078_R2-nosustain', 'L-078_E1'): s = G.nav(V / f'{k}.csv'); print(k, '末日', s.index[-1].date(), '（之后按不动算，只看 2005 起与 2010 起到 2026-05-29）', [f(diff([(H, 1), (s, 1), (X, 0)], [.4, .4, .2], *B2, a, '2026-05-29')) for a in ('2005-12-30', '2009-12-31', '2015-12-31')], 'R2 同窗', [f(diff([(H, 1), (R, 1), (X, 0)], [.4, .4, .2], *B2, a, '2026-05-29')) for a in ('2005-12-30', '2009-12-31', '2015-12-31')])
    print('⑤ 目标', '2026-11 档位', TIER[P('2026-11')], '近 6 个月信号', {str(m): bool(SIG[m]) for m in pd.period_range('2026-06', '2026-11', freq='M')}, '站上均线', bool(TR[P('2026-11')]), '回补', refill(P('2026-12')), '管期', min(.15, 1 - TIER[P('2026-11')]))
    g = nv([(H, 1), (R, 1), (X, 0)], [.4, .4, .2], '2005-12-30'); h = nv([(H, 1), (B, 0)], [.8, .2], '2005-12-30')
    for a, b in (('2020-01', '2020-12'), ('2022-01', '2022-12')): print(a[:4], [round(100 * (s.loc[a:b] / s.loc[a:b].cummax() - 1).min(), 1) for s in (g, h)])
