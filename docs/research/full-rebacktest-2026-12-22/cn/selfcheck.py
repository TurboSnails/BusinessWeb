"""自查：1) 截断数据后历史仓位不变（没有用到未来数据）；2) 用股数记账的逐笔写法独立复算净值；3) 每条策略两个换仓日的明细。"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, broad as B, daily as D, sizing as S, liq as L
from lib import *
def refresh(cut):
    lib.CUT[0] = cut; B._e.clear(); B.CAL = idx('H00300').index; B.CAL = B.CAL[B.CAL <= pd.Timestamp('2026-11-27')]; B.BULL, B.RATIO, B.MA = bull(); D.CAL, D.BULL = B.CAL, B.BULL
def positions():
    o = {}; cal = B.CAL
    for c in B.FOUR:
        if lib.CUT[0] > '2017-06' or c in ('510300', '159915') and lib.CUT[0] > '2013': o[f'L-004 {c}'] = B.pos_etf(c, cal)
    for c in ('H00300', 'H00990'): o[f'L-004 idx {c}'] = hold_state(idx(c), B.BULL)
    o['L-110 C1'] = D.l110_targets('z'); o['L-110 C2'] = D.l110_targets('fixed')
    P = D.l092_prices(); o['L-092 C1'] = D.sig_C1(P)[0].shift(1); o['L-092 C2'] = D.sig_C2(P).shift(1); o['L-117 C1'] = S.fracs('C1').to_timestamp(); o['L-117 C2'] = S.fracs('C2').to_timestamp()
    a = L.aggregate(); a = a[a.index <= pd.Timestamp(lib.CUT[0])]; o['L-047 C1'] = L.state(a.LD)
    o['L-096 C1'] = pd.DataFrame(D.cal_weights('C1', cal), cal); return o
refresh(CUTOFF); full = positions(); bad = 0
for cut in ('2009-03-17', '2015-07-08', '2019-05-14', '2022-08-29', '2024-10-08', '2026-06-30'):
    refresh(cut); p = positions(); lim = pd.Timestamp(cut)
    for k, v in p.items():
        if 'L-117' in k: v = v[v.index < lim.to_period('M').start_time]      # 只比已走完的信号月
        w = full[k].reindex(v.index); n = int((~np.isclose(v.values.astype(float), w.values.astype(float), equal_nan=True)).sum()); bad += n
        if n: print('DIFF', cut, k, n)
print('截断检查：6 个截止日 ×', len(full), '条序列，不一致 =', bad)
refresh(CUTOFF)

# ---- 独立复算：股数记账，直接用原始 JSON 的不复权价，逐日循环 ----
RAW = jload('etf-adjust-audit-2026-11-30/inputs-raw.json.gz')
def naive_sub(code, start, end, rate, c, cash0=1.0, always=False):
    """现金 + 股数；除息日开盘把分红按开盘价买回；返回 {date: 净值} 与成交记录。"""
    bars = {r[0]: r for r in RAW['kline'][f'{code}_fqt0']}; days = [r[0] for r in RAW['kline'][f'{code}_fqt0']]
    div = {d['ex']: d['per10'] / 10 for d in RAW['fhsp'][code]['dividends']}; e = B.E(code); spl = {str(i.date()): m for i, m in e.m.items() if m != 1}
    r0 = {r[0]: r[1] for r in jload('etf-rotation-cn-2026-11-30/inputs.json.gz')['csi_000300']}; r2 = {r[0]: r[1] for r in jload('etf-rotation-cn-2026-11-30/inputs.json.gz')['csi_000922']}
    ds = [d for d in sorted(r0) if d in r2 and d != '2018-06-18']; q = [r0[d] / r2[d] for d in ds]; bl = {d: (q[i] > sum(q[i - 19:i + 1]) / 20) for i, d in enumerate(ds) if i >= 19}
    a = b = P = None; dea = 0.0; prev = None; pend = None; h = 0; sh = 0.0; cash = cash0; nav = {}; log = []; pc = None; pd_ = None; last = False; state = 0
    for i, d in enumerate(days):
        O, C = bars[d][1], bars[d][2]; m = spl.get(d, 1.0); dv = div.get(d, 0.0) if i else 0.0
        P = 1.0 if i == 0 else P * ((O * m + dv) / pc) * (C / O)
        if d >= start and d <= end:
            if cash > 0: cash *= (1 + rate) ** (((pd.Timestamp(d) - pd_).days) / 365.25)
            if sh: sh = sh * m; sh += sh / m * dv / O if m == 1 else 0
            tgt = 1 if always else (pend if pend is not None else state)
            if tgt == 1 and sh == 0: sh = cash * (1 - c) / O; log.append((d, 'buy', O, cash * c)); cash = 0.0
            elif tgt == 0 and sh > 0: cash = sh * O * (1 - c); log.append((d, 'sell', O, sh * O * c)); sh = 0.0
            nav[d] = cash + sh * C
        if pend is not None: state = pend; pend = None
        x = P
        if a is None: a = b = x
        else: a += (x - a) * 2 / 13; b += (x - b) * 2 / 27
        dif = a - b; dea2 = dea + .2 * (dif - dea)
        if prev is not None and i >= 120:
            g = prev[0] <= prev[1] and dif > dea2; k = prev[0] >= prev[1] and dif < dea2
            if state == 0 and g and bl.get(d, last): pend = 1
            elif state == 1 and k: pend = 0
        last = bl.get(d, last); prev = (dif, dea2); dea = dea2; pc = C; pd_ = pd.Timestamp(d)
    return nav, log
def ff(nav, dates): return pd.Series(nav).rename(index=pd.Timestamp).reindex(dates).ffill().values
dates, prev = window(B.CAL, '2018-01-02', '2026-11-27'); tot = sum(ff(naive_sub(c, '2018-01-02', '2026-11-27', CASH, .001)[0], dates) for c in B.FOUR) / 4
s = pd.read_csv(f'{HERE}/series/L-004_etf4.csv').strategy.values[1:]; print('L-004/etf4  股数记账复算 最大相对差 %.2e  终值 %.6f / %.6f' % (np.abs(tot / s - 1).max(), tot[-1], s[-1]))
dates, prev = window(B.CAL, '2020-01-02', '2026-11-27'); st = '2020-01-02'
t = sum(ff(naive_sub(c, st, '2026-11-27', 0.0, .001)[0], dates) for c in B.FOUR) / 4; lv = ff(naive_sub('512890', st, '2026-11-27', 0.0, .001, always=True)[0], dates); tot = (t + lv) / 2
s = pd.read_csv(f'{HERE}/series/L-152_base.csv').strategy.values[1:]; print('L-152/base  股数记账复算 最大相对差 %.2e  终值 %.6f / %.6f' % (np.abs(tot / s - 1).max(), tot[-1], s[-1]))
# L-092 C1 纯标准库复算
P = D.l092_prices(); dates, prev = window(B.CAL, '2006-02-01', '2026-11-27'); V = P.values.tolist(); ix = list(P.index); import math as M_
def score(y):
    n = len(y); xb = (n - 1) / 2; yb = sum(y) / n; sxy = sum((i - xb) * (v - yb) for i, v in enumerate(y)); sxx = sum((i - xb) ** 2 for i in range(n)); syy = sum((v - yb) ** 2 for v in y)
    return (M_.exp(250 * sxy / sxx) - 1) * (sxy ** 2 / sxx / syy if syy > 0 else 0)
def tgt1(t): s = [score([M_.log(V[i][j]) for i in range(t - 24, t + 1)]) for j in range(4)]; b = max(range(4), key=lambda j: (s[j], -j)); return b if s[b] > 0 else 4
def run_oh(tg, fee=(.005, .005, .008, .006, .003)):
    i0 = ix.index(prev); h = tg(i0 - 1); nav = 1 - .001; out = []
    for t in range(i0 + 1, len(ix)):
        nav *= V[t][h] / V[t - 1][h] - fee[h] / 244; n = tg(t - 1)
        if n != h: nav *= 1 - .002; h = n
        out.append(nav)
    return np.array(out)
s = pd.read_csv(f'{HERE}/series/L-092_C1.csv').strategy.values[1:]; z = run_oh(tgt1); print('L-092/C1    标准库复算 最大相对差 %.2e  终值 %.6f / %.6f' % (np.abs(z / s - 1).max(), z[-1], s[-1]))
me_ = [i for i in range(len(ix) - 1) if ix[i].month != ix[i + 1].month]
def tgt2(t):
    k = [q for q, i in enumerate(me_) if i <= t][-1]; r = [V[me_[k - 1]][j] / V[me_[k - 12]][j] - 1 for j in range(5)]; b = max(range(4), key=lambda j: (r[j], -j)); return b if r[b] > r[4] else 4
s = pd.read_csv(f'{HERE}/series/L-092_C2.csv').strategy.values[1:]; z = run_oh(tgt2); print('L-092/C2    标准库复算 最大相对差 %.2e  终值 %.6f / %.6f' % (np.abs(z / s - 1).max(), z[-1], s[-1]))

# ---- 换仓明细 ----
print('\n== 换仓明细 ==')
for c in B.FOUR:
    e = B.E(c); g, k, dif, dea = macd(e.P.values); lg = [x for x in naive_sub(c, '2018-01-02', '2026-11-27', CASH, .001)[1]]
    for d, side, px, fee in (lg[10], lg[11]):
        t = e.index.get_loc(pd.Timestamp(d)); sd = e.index[t - 1]
        print(f'L-004 {c} 信号 {sd.date()} 比值 {B.RATIO[sd]:.5f} 均线 {B.MA[sd]:.5f} DIF {dif[t-2]:.5f}->{dif[t-1]:.5f} DEA {dea[t-2]:.5f}->{dea[t-1]:.5f} | 成交 {d} {side} 开盘 {px} 费用 {fee:.6f}（成交额×0.1%，子账户起点 1）')
a = pd.read_csv(f'{HERE}/series/L-152_yearly.csv'); F = B.L152('x', 'x', '2020-01-02', True, CASH, save=False)
dates, prev = window(B.CAL, '2020-01-02', '2026-11-27'); fs, ps = B.subs(B.FOUR, dates, prev); f, sh = blend_ = B.blend(fs); held = sum(s * p for s, p in zip(sh, ps)); fl = sub_open(np.ones(len(dates)), *B.legs('512890', dates), np.zeros(len(dates)), .001)
FF, SS, TT = B.combo(fl, f, held, dates, .5, True, .001)
for t in np.flatnonzero(TT[0] > 0)[:3]:
    ap, bp = SS[0][t - 1] * fl[t], (1 - SS[0][t - 1]) * f[t]; w = ap / (ap + bp); to = abs(w - .5) * (1 + held[t]); print(f'L-152 每年恢复 {dates[t].date()} 调前红利低波占 {w:.4f}，择时块持仓 {held[t]:.3f}，成交额 {to:.5f}（引擎 {TT[0][t]:.5f}），费用 {to*.001:.7f}')
W = D.l110_targets('z'); z = D.erp_z()
for d in W.index[(W.index > '2014-01-01') & (W.hs.diff().abs() > .2)][[4, 5]]:
    i = W.index.get_loc(d); s_ = W.index[i - 1]; print(f'L-110 信号 {s_.date()} z={z[z.index <= s_].iloc[-1]:.3f} 比值>{B.RATIO[s_] > B.MA[s_]} | {d.date()} 收盘 目标 {W.iloc[i-1].tolist()} -> {W.iloc[i].tolist()}，H00300 {idx("H00300")[d]}')
w, rows = D.cny_windows(B.CAL); print('L-096 春节窗口', rows[-2:], '窗口日', [str(x.date()) for x in B.CAL[w][-6:]])
e = pd.Series(D.cal_weights('C1', B.CAL)[:, 0], B.CAL); print('L-096 C1 换仓收益日', [(str(x.date()), e[x]) for x in e.index[e.diff().abs() > 0][-2:]])
for nm, sg in (('C1', D.sig_C1), ('C2', D.sig_C2)):
    q = sg(P); q = q[0] if isinstance(q, tuple) else q; ch = q.index[q.diff().abs() > 0][[40, 41]] if nm == 'C1' else q.index[q.diff().abs() > 0][[4, 5]]
    for d in ch:
        i = P.index.get_loc(d)
        if nm == 'C1': y = [round(score(np.log(P.values[i - 24:i + 1, j]).tolist()), 4) for j in range(4)]
        else: kk = [x for x, u in enumerate(me_) if u <= i][-1]; y = [round(V[me_[kk - 1]][j] / V[me_[kk - 12]][j] - 1, 4) for j in range(5)]
        print(f'L-092 {nm} 信号 {d.date()} 得分 {y} -> 持有 {P.columns[int(q[d])]}（原 {P.columns[int(q.shift(1)[d])]}），{P.index[i+1].date()} 收盘成交，换手 2×0.1%')
A, H = S.votes(); _, first, _ = S.daily(); fr = S.fracs()
for m in ('2008-03', '2021-02'): m = pd.Period(m, 'M'); d = first[first >= (m + 1).start_time][0]; print(f'L-117 信号月 {m} A票 {A.loc[m].to_dict()} 港票 {H.loc[m].to_dict()} f={fr.loc[m].tolist()} -> {d.date()} 收盘 目标 43% / {36*fr.loc[m,"A"]:.1f}% / {21*fr.loc[m,"H"]:.1f}%')
g = L.aggregate(); s = L.state(g.LD); x = s.index[s.diff().abs() > 0]
for d in x[[4, 5]]: i = s.index.get_loc(d); print(f'L-047 {d.date()} 收盘 仓位 {s.iloc[i-1]} -> {s.iloc[i]}；前一日跌停占比 {g.LD.iloc[i-1]:.4f}，此前 20 日最近一次 ≥5% = {str(g.index[:i][g.LD.iloc[:i] >= .05][-1].date())}')
