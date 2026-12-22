"""质询 alt 第 3 项：L-093 双低晚几天成交、分几天买完。用 cross_n8.py 里我自己的行情层与资格（当时已公告口径），引擎支持分批调仓。输出 cross-alt-cb.json。"""
import json, os, sys, glob
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); sys.dont_write_bytecode = True
from cross_n8 import *
PK = {i: pick(i, 'known') for i in ME}
SINA = '/private/tmp/bwrb/alt/raw/sina/'; OPEN = {}
for c in {c for p in PK.values() for c in p}:
    f = SINA + c + '.json'
    if os.path.exists(f): OPEN[c] = {POS[d]: v[0] for d, v in json.load(open(f)).items() if d in POS and v[0] > 0}
def sim(days, k=.0015, names=PK, end=None, start=None):
    """days: 相对排序日 T 的成交日列表（等量分批）。第 j 批把当前持仓与目标之差的 1/(剩余批数) 做掉；到成交日已停止交易的新券跳过，其余等分。"""
    m = len(days); J = {}
    for i in ME:
        for q, d in enumerate(days):
            if i + d < T: J[i + d] = (i, m - q)
    e0 = min(J) if start is None else start; w = {}; cash = 1.0; out = []; to_all = 0
    for i in range(e0, T):
        if out:
            w = {c: v * fac(B[c], i) for c, v in w.items()}; cash *= CASHF[i]
        if i in J:
            s, left = J[i]
            for c in [c for c in w if not (B[c]['alive'] or i <= B[c]['L'])]: cash += w.pop(c)          # 已摘牌的券变现金
            nm = [c for c in names[s] if B[c]['alive'] or i <= B[c]['L']]; V = cash + sum(w.values()); tg = {c: V / len(nm) for c in nm}
            tr = {c: (tg.get(c, 0) - w.get(c, 0)) / left for c in set(tg) | set(w)}; fee = k * sum(map(abs, tr.values())); to_all += sum(map(abs, tr.values())) / V
            for c, x in tr.items(): w[c] = w.get(c, 0) + x
            w = {c: v for c, v in w.items() if v > 1e-12}; cash = V - fee - sum(w.values())
            if left == 1 and abs(cash) < .01 * V: z = (V - fee) / sum(w.values()); w = {c: v * z for c, v in w.items()}; cash = 0.0
        out.append((CAL[i], cash + sum(w.values())))
    return out, to_all / ((T - e0) / 242) / 2
def openrun(k=.0015):
    """T+1 开盘成交：当日收益 = 旧仓隔夜 + 新仓日内。缺开盘价的券用收盘代替。"""
    J = {i + 1: PK[i] for i in ME}; e0 = min(J); w = {}; V = 1.0; out = []; miss = n = 0
    for i in range(e0, T):
        if i in J:
            op = {c: OPEN.get(c, {}).get(i) for c in set(w) | set(J[i])}; n += len(op); miss += sum(v is None for v in op.values())
            g = lambda c: 1.0 if not out else (fac(B[c], i) if op[c] is None or i > B[c]['L'] else (op[c] + B[c]['cp'].get(i, 0)) / B[c]['px'][i - 1])
            w = {c: v * g(c) for c, v in w.items()}; V = sum(w.values()) if out else 1.0; new = {c: V / len(J[i]) for c in J[i]}
            live = {c: v for c, v in w.items() if B[c]['alive'] or i <= B[c]['L']}; V -= k * sum(abs(new.get(c, 0) - live.get(c, 0)) for c in set(new) | set(live))
            w = {c: V / len(J[i]) * (B[c]['px'][i] / op[c] if op[c] else 1.0) for c in J[i]}
        else: w = {c: v * fac(B[c], i) for c, v in w.items()}
        out.append((CAL[i], sum(w.values())))
    return out, miss, n
if __name__ == '__main__':
    R = {}; ref = max(ME[0] + 20, 0)
    def show(nm, days, **kw):
        o, tn = sim(days, **kw); a = st(o); dd = dict(o); s = o[0][0]; h = st([(d, idx[d] / idx[s]) for d, _ in o]); c2 = st(sim(days, .003)[0])
        yr = {}
        for y0, y1 in (('2018', '2021'), ('2022', '2026')):
            z = [(d, v) for d, v in o if y0 <= d[:4] <= y1]; q = st([(d, v / z[0][1]) for d, v in z]); u = st([(d, idx[d] / idx[z[0][0]]) for d, _ in z]); yr[f'{y0}-{y1}'] = [round(q[0], 2), round(u[0], 2)]
        R[nm] = dict(cagr=round(a[0], 2), mdd=round(a[1], 2), d_cagr=round(a[0] - h[0], 2), d_mdd=round(abs(a[1]) - abs(h[1]), 2), cost2x=round(c2[0], 2), turnover=round(tn, 1), 分段_策略_指数=yr); print(nm, R[nm], flush=True)
    for d in (0, 1, 2, 3, 4, 5, 7, 10, 15, 20): show(f'T+{d} 收盘一次买完', [d])
    for nm, ds in (('T+1、T+2 各一半', [1, 2]), ('T+1 至 T+3 各三分之一', [1, 2, 3]), ('T+2、T+3 各一半', [2, 3]), ('T+1 至 T+5 各五分之一', [1, 2, 3, 4, 5])): show(nm, ds)
    o, ms, n = openrun(); a = st(o); R['T+1 开盘一次买完'] = dict(cagr=round(a[0], 2), mdd=round(a[1], 2), 缺开盘价=[ms, n]); print('T+1 开盘', R['T+1 开盘一次买完'])
    # 差异来自哪：换入券减换出券在第 k 日的平均涨跌（只看真正换手的部分）
    ex = {}
    for k in range(1, 11):
        x = []; prev = None
        for i in ME:
            if prev is not None and i + k < T:
                a_ = [fac(B[c], i + k) - 1 for c in PK[i] if c not in prev and i + k <= B[c]['L']]; b_ = [fac(B[c], i + k) - 1 for c in prev if c not in PK[i] and i + k <= B[c]['L']]
                if a_ and b_: x.append((np.mean(a_) - np.mean(b_)) * len(a_) / 20)
            prev = PK[i]
        x = np.array(x) * 100; ex[f'第{k}日'] = dict(月均=round(x.mean(), 3), t=round(x.mean() / x.std(ddof=1) * len(x) ** .5, 2), 去掉最大3个月=round(np.sort(x)[:-3].mean(), 3), 年化约=round(12 * x.mean(), 2)); print(k, ex[f'第{k}日'])
    R['换入减换出_对组合的贡献_百分点'] = ex; json.dump(R, open(H + '/cross-alt-cb.json', 'w'), ensure_ascii=False, indent=1)
