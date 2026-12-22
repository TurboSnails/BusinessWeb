"""质询：剔除 2021-02 至 2024-02 是否公平。更中立的做法：沪深 300 全收益按 20% 反转切成牛段 / 熊段，逐段、逐个完整周期（熊 + 相邻牛）删去，看过线比例。
规则④、L-152 用自己的净值；其余读 cn/series 的已冻结净值。判定：对沪深 300，用户标准。"""
import warnings; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
from pathlib import Path
import sys; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent))
import cross_cn_rule4 as X
SR = Path(__file__).resolve().parents[2] / 'cn/series'
def seg(p, th=.2):
    v = p.values; piv = [0]; hi = lo = 0; up = None
    for i in range(1, len(v)):
        if v[i] > v[hi]: hi = i
        if v[i] < v[lo]: lo = i
        if up is not False and v[i] <= v[hi] * (1 - th): piv.append(hi); up = False; lo = i; hi = i if 0 else hi
        elif up is not True and v[i] >= v[lo] * (1 + th): piv.append(lo); up = True; hi = i
        if up is False and v[i] < v[lo]: lo = i
        if up is True and v[i] > v[hi]: hi = i
        if up is False: hi = lo
        if up is True: lo = hi
    piv = sorted(set(piv + [len(v) - 1])); return [(a, b, v[b] / v[a] - 1) for a, b in zip(piv, piv[1:])]
def test(rs, rb, dt, keep):
    y = ((dt[-1] - dt[0]).days) / 365.25 * keep.mean(); f = lambda r: (lambda n: (100 * (n[-1] ** (1 / y) - 1), 100 * abs((n / np.maximum.accumulate(n) - 1).min())))(np.r_[1, np.cumprod(1 + r[keep])])
    s, b = f(rs), f(rb); d, m = s[0] - b[0], s[1] - b[1]; return d, m, d > m and d >= -1
def go(n, s, b, dt):
    rs, rb = s[1:] / s[:-1] - 1, b[1:] / b[:-1] - 1; G = seg(pd.Series(b, dt)); N = len(rs); full = test(rs, rb, dt, np.ones(N, bool)); one = []; cyc = []
    for a, e, x in G: k = np.ones(N, bool); k[a:e] = 0; one.append((*test(rs, rb, dt, k), a, e, x))
    for (a, m, x), (_, e, y) in zip(G, G[1:]): k = np.ones(N, bool); k[a:e] = 0; cyc.append((*test(rs, rb, dt, k), a, e, x)) if k.mean() > .2 else None
    k = ~((dt[1:] >= '2021-02-01') & (dt[1:] <= '2024-02-29')); bm = test(rs, rb, dt, k); k2 = ~((dt[1:] >= '2021-02-01') & (dt[1:] <= '2026-11-27')); h = test(rs, rb, dt, k2) if k2.mean() > .1 else None
    bear = [o for o in one if o[5] < 0]; bull = [o for o in one if o[5] > 0]; q = lambda z: f'{sum(o[2] for o in z)}/{len(z)}'
    bad = lambda z: '、'.join(f'{dt[o[3]]:%Y-%m}~{dt[o[4]]:%Y-%m}({o[5]:+.0%})' for o in z if not o[2]) or '无'
    print(f"{n:18s} 全期 {full[0]:+.2f}/{full[1]:+.2f} {'过' if full[2] else '不过'} | 删一段熊 {q(bear)} 删一段牛 {q(bull)} 删一个完整周期 {q(cyc)} | 删 2021-02~2024-02 {bm[0]:+.2f}/{bm[1]:+.2f} {'过' if bm[2] else '不过'} | 不过的熊段 {bad(bear)}；周期 {bad(cyc)}")
if __name__ == '__main__':
    for nm, bl in (('000922', X.B922), ('510880', X.B880)):
        w = X.W('2018-01-02'); n = w.r4(w.pos(bl)); dt = pd.DatetimeIndex([w.p]).append(w.d); go('规则④ ' + nm, np.r_[1, n], np.r_[1, np.cumprod(w.hs)], dt)
        w = X.W('2020-01-02'); n = w.half(w.pos(bl))[0]; dt = pd.DatetimeIndex([w.p]).append(w.d); go('L-152 恢复 ' + nm, np.r_[1, n], np.r_[1, np.cumprod(w.hs)], dt)
    b = pd.Series(np.cumprod(np.r_[1, w.hs]), dt); print('  2020 起分段', [(f'{dt[a]:%Y-%m-%d}', f'{dt[e]:%Y-%m-%d}', f'{x:+.0%}') for a, e, x in seg(b)])
    for f in ('L-004_idx15-2011', 'L-004_idx15-2005', 'L-004_proxy3-2005', 'L-152_proxy-yearly', 'L-149_post2014', 'L-110_C1', 'L-096_C1', 'L-096_C2', 'L-047_C1', 'L-117_C1', 'L-092_C1'):
        d = pd.read_csv(SR / (f + '.csv'), parse_dates=['date']); go(f, d.strategy.values, d.benchmark.values, pd.DatetimeIndex(d.date))
