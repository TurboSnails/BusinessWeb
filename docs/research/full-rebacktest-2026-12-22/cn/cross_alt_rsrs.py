"""质询 alt 第 5 项（RSRS）：自己重写 L-135 C1，两种成交时点，并做截断检验。输出 cross-alt-rsrs.json。"""
import json, os
from datetime import date
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); I = os.path.dirname(os.path.dirname(H)) + '/cn-timing-frontier-2026-12-06/inputs/'
K = [r for r in json.load(open(I + 'sina-000300.json')) if '2005-01-04' <= r['day'] <= '2026-11-30']; D = [r['day'] for r in K]; o, h, l, c = (np.array([float(r[k]) for r in K]) for k in ('open', 'high', 'low', 'close'))
tr = {r[0]: r[1] for r in json.load(open(I + 'csindex-H00300.json'))['rows']}; TR = np.array([tr.get(d, np.nan) for d in D]); assert np.isfinite(TR).all(); dep = json.load(open(I + 'cash-rates.json'))['oneYearDeposit']
def state(n):
    """只用前 n 天数据算状态序列。用滑动窗口的闭式回归，和 alt 的逐日循环写法不同。"""
    X = np.lib.stride_tricks.sliding_window_view(l[:n], 18); Y = np.lib.stride_tricks.sliding_window_view(h[:n], 18); x = X - X.mean(1, keepdims=True); y = Y - Y.mean(1, keepdims=True); sxy = (x * y).sum(1); b = sxy / (x * x).sum(1); r2 = sxy ** 2 / ((x * x).sum(1) * (y * y).sum(1))
    W = np.lib.stride_tricks.sliding_window_view(b, 600); z = (b[599:] - W.mean(1)) / W.std(1, ddof=1) * r2[599:]; s = np.zeros(n); cur = 0.0
    for k, v in enumerate(z): cur = 1.0 if v > .7 else 0.0 if v < -.7 else cur; s[617 - 1 + k + 0] = cur
    return s, z
s, z = state(len(D)); first = next(i for i, d in enumerate(D) if d == '2008-01-02')
gap = np.array([0] + [(date.fromisoformat(b) - date.fromisoformat(a)).days for a, b in zip(D, D[1:])]); dr = np.array([[v for a, v in dep if a <= d][-1] for d in D])
def run(mode, cash, cost=.001):
    v = 1.0; nav = [1.0]; w = s[first - 2] if mode == 'open' else s[first - 3]
    for i in range(first, len(D)):
        rc = 1.015 ** (gap[i] / 365.25) - 1 if cash == '1.5%' else dr[i - 1] / 100 * gap[i] / 365; R = TR[i] / TR[i - 1]; day = c[i] / o[i]; nt = R / day
        if mode == 'open': n = s[i - 1]; v *= (w * nt + (1 - w) * (1 + rc)) * (1 - cost * abs(n - w)); w = n; v *= w * day + 1 - w
        elif mode == 'close': n = s[i - 2]; v *= 1 - cost * abs(n - w); w = n; v *= w * R + (1 - w) * (1 + rc)      # 前一日收盘按再前一日信号调好
        nav.append(v)
    nav = np.array(nav); y = (date.fromisoformat(D[-1]) - date.fromisoformat(D[first - 1])).days / 365.25; return [round(100 * (nav[-1] ** (1 / y) - 1), 2), round(100 * float((nav / np.maximum.accumulate(nav) - 1).min()), 2)]
R = {'次日开盘·现金1.5%（alt 主口径）': run('open', '1.5%'), '次日收盘·一年定存（规则原文）': run('close', 'dep'), '次日收盘·现金1.5%': run('close', '1.5%'), '次日开盘·一年定存': run('open', 'dep')}
b = TR[first - 1:] / TR[first - 1]; y = (date.fromisoformat(D[-1]) - date.fromisoformat(D[first - 1])).days / 365.25; R['沪深300全收益'] = [round(100 * (b[-1] ** (1 / y) - 1), 2), round(100 * float((b / np.maximum.accumulate(b) - 1).min()), 2)]
rng = np.random.default_rng(3); T = sorted(rng.integers(900, len(D), 40)); R['截断检验_40天不同数'] = int(sum(state(t + 1)[0][t] != s[t] for t in T))
A = json.load(open('/private/tmp/bwrb/alt/out/rsrs.json')); R['和alt状态不同的天数'] = int(sum(A[d][1] != s[i] for i, d in enumerate(D) if d in A)); R['次日开盘与前一收盘之差_沪深300切换日'] = [[D[i], round(100 * (o[i] / c[i - 1] - 1), 2)] for i in range(first, len(D)) if s[i - 1] != s[i - 2] and abs(o[i] / c[i - 1] - 1) > .02]
for k, v in R.items(): print(k, v)
json.dump(R, open(H + '/cross-alt-rsrs.json', 'w'), ensure_ascii=False, indent=1)
