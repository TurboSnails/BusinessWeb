"""质询 alt 第 2 项：L-039 K1（BTC 收盘 ≥ 200 日均线持有，否则现金）。自己写，不 import alt / 旧实现。
只读冻结的 Bitstamp 日线与 FRED DGS3MO。逐项拆开窗口、成本、现金利息、成交时点。输出 cross-alt-btc.json。"""
import json, os, itertools
from datetime import date
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); RES = os.path.dirname(os.path.dirname(H)); ROOT = os.path.dirname(os.path.dirname(RES))
rows = [r for r in json.load(open(f'{RES}/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'))['rows'] if r[0] <= '2026-11-26']
D = [r[0] for r in rows]; O = np.array([float(r[1]) for r in rows]); C = np.array([float(r[2]) for r in rows]); V = np.array([float(r[3]) for r in rows]); N = len(D)
cs = np.r_[0, np.cumsum(C)]; MA = np.r_[np.full(199, np.nan), (cs[200:] - cs[:-200]) / 200]; SIG = C >= MA
tb = [(a, float(b)) for a, b in (l.strip().split(',') for l in open(f'{ROOT}/data-raw/crypto-trend/raw/fred-DGS3MO.csv').readlines()[1:]) if b not in ('', '.')]
td = np.array([a for a, _ in tb]); tv = np.array([b for _, b in tb])
Y3 = np.array([tv[max(np.searchsorted(td, d, 'left') - 1, 0)] for d in D]) / 100          # 严格早于当天的最近一个值
COST = {'0': lambda d: 0.0, '0.10%': lambda d: .001, '规则': lambda d: (.005 if d < '2015-03-02' else .0025) + (.0025 if d < '2013-01-01' else .001)}
def run(a, z, cost, tbill, ex='次日开盘', mult=1, sig=SIG, bench_cost=True):
    """逐日账本。开盘口径：净值在每天开盘记；收盘口径：在收盘记。返回策略、持有的 (年化, 回撤) 与平均仓位、单边换手次数。"""
    P = O if '开盘' in ex else C; lag = {'当日收盘': 0, '次日开盘': 1, '次日收盘': 1, '晚一天开盘': 2}[ex]
    i0, i1 = D.index(a), D.index(z); cash, coin, held = 1.0, 0.0, False; nav = []; bh = []; k0 = COST[cost](D[i0]) * mult if bench_cost else 0; q = (1 - k0) / P[i0]; n = 0; e = 0
    for i in range(i0, i1 + 1):
        if i > i0 and tbill: cash *= 1 + Y3[i - 1] / 365
        want = bool(sig[i - lag]) if i - lag >= 199 else False
        if want != held and i < i1 and V[i] > 0:
            k = COST[cost](D[i]) * mult; n += 1
            if want: coin = cash * (1 - k) / P[i]; cash = 0.0
            else: cash = coin * P[i] * (1 - k); coin = 0.0
            held = want
        e += held if i < i1 else 0; nav.append(cash + coin * P[i]); bh.append(q * P[i])
    y = (date.fromisoformat(z) - date.fromisoformat(a)).days / 365.25
    def st(v): v = np.r_[1.0, v]; return 100 * (v[-1] ** (1 / y) - 1), 100 * float((v / np.maximum.accumulate(v) - 1).min())
    s, b = st(nav), st(bh); dc, dm = s[0] - b[0], abs(s[1]) - abs(b[1])
    return dict(策略=[round(x, 2) for x in s], 持有=[round(x, 2) for x in b], d_cagr=round(dc, 2), d_mdd=round(dm, 2), 判定='过' if dc > dm and dc >= -1 else ('护栏' if dc > dm else '不过'), 换手次数=n, 平均仓位=round(e / (i1 - i0), 3), dlog=round(100 * (np.log1p(s[0] / 100) - np.log1p(b[0] / 100)), 2))
WIN = {'旧史 2012-03–2017-12': ('2012-03-05', '2018-01-01'), '2018 起': ('2018-01-01', '2026-11-26'), '全段': ('2012-03-05', '2026-11-26'), '2020 起': ('2020-01-01', '2026-11-26'), '2015-03 起': ('2015-03-02', '2026-11-26')}
if __name__ == '__main__':
    R = {}
    for w, (a, z) in WIN.items():
        T = {}
        for c in COST:
            for t in (0, 1): T[f'成本{c}·现金{"国库券" if t else "0"}'] = run(a, z, c, t)
        for ex in ('当日收盘', '次日收盘', '晚一天开盘'):
            T[f'规则成本·现金0·{ex}'] = run(a, z, '规则', 0, ex); T[f'成本0.10%·国库券·{ex}'] = run(a, z, '0.10%', 1, ex)
        T['规则成本翻倍·现金0'] = run(a, z, '规则', 0, mult=2); T['规则成本·国库券'] = T['成本规则·现金国库券']; T['成本0.20%·国库券'] = run(a, z, '0.10%', 1, mult=2)
        R[w] = T; print('==', w)
        for k, v in T.items(): print('  ', k, v)
        A, B_, C_, D_ = (T[k]['d_cagr'] for k in ('成本规则·现金0', '成本0.10%·现金0', '成本规则·现金国库券', '成本0.10%·现金国库券'))
        print('   拆分 总差 %.2f：成本 %.2f，利息 %.2f（两种次序取平均）' % (D_ - A, ((B_ - A) + (D_ - C_)) / 2, ((C_ - A) + (D_ - B_)) / 2)); T['拆分'] = dict(总差=round(D_ - A, 2), 成本=round(((B_ - A) + (D_ - C_)) / 2, 2), 利息=round(((C_ - A) + (D_ - B_)) / 2, 2))
    # 平衡点：单边成本多高时年化差恰为 −1 / 0
    be = {}
    for w in ('旧史 2012-03–2017-12', '2018 起', '全段'):
        for t in (0, 1):
            for goal in (0, -1):
                lo, hi = 0.0, .03
                for _ in range(40):
                    m = (lo + hi) / 2; COST['x'] = lambda d, m=m: m; r = run(*WIN[w], 'x', t); lo, hi = (m, hi) if r['d_cagr'] > goal else (lo, m)
                be[f'{w}·现金{"国库券" if t else "0"}·年化差={goal}'] = round(100 * lo, 3)
    print(be); R['平衡点_单边成本%'] = be; json.dump(R, open(H + '/cross-alt-btc.json', 'w'), ensure_ascii=False, indent=1)
