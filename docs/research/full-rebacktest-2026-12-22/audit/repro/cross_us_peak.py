"""质询：中立的删法。周期从一个历史前高到收复它之后的下一个前高（跌幅 ≥ 20% 才算一次），整段删，熊市和随后的收复、牛市一起拿掉。另复核 v2.2 首日成交与成本翻倍。"""
import sys; from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent)); from cross_us_core import *
from cross_cn_segments import test
U = A.parent / 'us/series'; V = Path('/private/tmp/bwrb/series')
F = [('R2', V / 'L-078_R2'), ('R2去续持', V / 'L-078_R2-nosustain'), ('只加管期', V / 'L-078_E1'), ('R1 1973', U / 'L-078_R1-1973'), ('v2.2 1973', U / 'L-007_v2.2'), ('MA10 85/70', U / 'L-027_MA10'), ('MA10 100/70', U / 'L-027_MA10-100-70'), ('K2 KF', V / 'L-077_K2'), ('K2 SPDR', V / 'L-077_K2-ETF'), ('S1 SPDR', U / 'L-037_S1-ETF'), ('S2 SPDR', U / 'L-037_S2-ETF'), ('S1 1928', U / 'L-037_S1'), ('S2 1928', U / 'L-037_S2'), ('恒定80', U / 'CONST_80')]
for n, f in F:
    x = pd.read_csv(str(f) + '.csv', parse_dates=['date']); d = pd.DatetimeIndex(x.date); s, b = x.strategy.values, x.benchmark.values; rs, rb = s[1:] / s[:-1] - 1, b[1:] / b[:-1] - 1; N = len(rs); h = np.maximum.accumulate(b); pk = []; i = 0
    while i < len(b):
        if b[i] / h[i] - 1 <= -.2:
            a = np.flatnonzero(b[:i + 1] == h[i])[0]; r = np.flatnonzero(b[i:] >= h[i]); pk.append(a); i = i + r[0] if len(r) else len(b)
        else: i += 1
    o = []; E_ = pk + [N]
    for a, e in zip(E_, E_[1:]): k = np.ones(N, bool); k[a:e] = False; t = test(rs, rb, d, k) if k.sum() > 250 else (0, 0, 0); o.append((f'{d[a]:%Y-%m}~{d[e]:%Y-%m}', f'{t[0]:+.2f}/{t[1]:+.2f}', '过' if t[2] else '不过'))
    print(n, f'过 {sum(z[2]=="过" for z in o)}/{len(o)}', o if n != 'S1 1928' and n != 'S2 1928' else [z for z in o if z[2] != '过'])
    k = np.ones(N, bool); i2 = [j for j in range(len(pk)) if d[pk[j]].year in (2000, 2007)]; [k.__setitem__(slice(pk[j], E_[j + 1]), False) for j in i2]; t = test(rs, rb, d, k); print(f'     2000-09~2020-02 两个完整周期都删 {t[0]:+.2f}/{t[1]:+.2f} {"过" if t[2] else "不过"}')
for n, a in (('v2.2 首日成交', (.001, 1)), ('v2.2 成本翻倍', (.002, 3)), ('v2.2 5bp', (.0005, 3))):
    s = run('1973-02', '2026-11-30', lambda t: [eq(t)], [SP], [a[0]], 0, a[1]); p, q = st(s), st(bench(s)); print(n, f'{p[0]:.2f}/{p[1]:.2f} {p[0]-q[0]:+.3f}/{abs(p[1])-abs(q[1]):+.2f}')
