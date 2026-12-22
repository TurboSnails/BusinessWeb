"""F4：L-078 R2 / L-077 K2 用标普日收盘（含股息均摊）按日记账：
 A 月末收盘成交；B 次月第 1 个交易日收盘；C 次月第 3 个交易日收盘（v2.2 的真实执行日）。
 管理期货只有月度数据：月内按交易日几何均摊（会低估日内回撤）。只读，不落盘（AQR）。"""
import importlib.util, json, sys
from pathlib import Path
import numpy as np
sys.dont_write_bytecode = True
R = Path(__file__).resolve().parents[3]
P = R / 'strategy-optimize-r2-2026-11-30'
sys.path.insert(0, str(P)); sys.argv = ['x']
import r2common as C
M = C.M; D, X = C.load()
MAIN = M.months('1987-01', M.MF_END); MF = D.sleeves['MF']; RF = D.RF
LONG = M.months('1973-02', M.END)
win = C.window_set(X['S'], 1, 6); refill = {t for t in LONG if t in win and X['T'][M.add_month(t, -1)]}
def tgt(kind):
    def f(t):
        w = D.w(t, 1)
        if kind == 'v22': return w, 0.0
        if kind == 'H': return 1.0, 0.0
        e = 1.0 if t in refill else w
        return e, min(0.15, 1 - e)
    return f
inp = json.loads((R / 'macro-significance-2026-11-25/inputs.json').read_text())
ret = {d: s for d, s, c in inp['returns']}; px = dict(inp['price'])
daily = json.loads((R.parents[1] / 'data-raw/macro-posture-daily/spx-daily.json').read_text())['rows']
by = {}
for i, (d, c) in enumerate(daily): by.setdefault(d[:7], []).append(i)
def day_rets(m):
    ix = by[m]; p = np.array([daily[i][1] / daily[i - 1][1] - 1 for i in ix])
    dv = (ret[m] - (px[m] / px[M.add_month(m, -1)] - 1)) if m in ret and M.add_month(m, -1) in px else 0.0013
    n = len(ix)
    return p + dv / n, (1 + RF[m]) ** (1 / n) - 1, (1 + MF.get(m, 0.0)) ** (1 / n) - 1
def sim(kind, k, ms, cost=0.0005):
    f = tgt(kind); h = None; v = 1.0; path = [1.0]; mv = []
    for m in ms:
        pr, rf, mf = day_rets(m)
        for j in range(len(pr)):
            if j == k or h is None:   # k=0：上月末收盘已成交；k=1：第 1 个交易日收盘后…
                e, s = f(m) if j >= k else f(M.add_month(m, -1))
                new = np.array([e, s, 1 - e - s])
                if h is not None: v *= 1 - cost * np.abs(new - h).sum()
                h = new
            g = h * (1 + np.array([pr[j], mf, rf])); v *= g.sum(); h = g / g.sum(); path.append(v)
        mv.append(v)
    a = np.array(path); b = np.r_[1.0, mv]
    dd = lambda x: float((x / np.maximum.accumulate(x) - 1).min() * 100)
    return round((v ** (12 / len(ms)) - 1) * 100, 2), round(dd(a), 2), round(dd(b), 2)
if __name__ == '__main__':
    for kind in ('H', 'v22', 'R2'):
        for k, n in ((0, '月末收盘'), (1, '次月首日收盘'), (3, '次月第3日收盘')):
            print(kind, n, '年化/按日回撤/按月回撤', sim(kind, k, MAIN))
