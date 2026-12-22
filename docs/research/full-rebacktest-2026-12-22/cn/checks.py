"""专项核查：复权口径、打新收益、L-152 换标的、旧卖出假设逐只、QDII 溢价。输出 checks.json。"""
import sys, os, itertools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
out = {}; FOUR = B.FOUR; w18 = window(B.CAL, '2018-01-02', '2026-11-27'); w20 = window(B.CAL, '2020-01-02', '2026-11-27')
RAW = jload('etf-adjust-audit-2026-11-30/inputs-raw.json.gz')['kline']
def variant(code, how):
    d = etf(code)
    if how == 'none': on = (d.O / d.C.shift(1)).fillna(1)                                        # 完全不复权
    elif how == 'miss_20220829':
        on = d.on.copy(); t = pd.Timestamp('2022-08-29')
        if code == '510500': on[t] = d.O[t] / d.C.shift(1)[t]                                     # 漏掉这一次 1:1.1454 折算
    elif how == 'qfq_additive':
        q = pd.DataFrame({'O': ser(RAW[f'{code}_fqt1'], 1), 'C': ser(RAW[f'{code}_fqt1'], 2)}); on = (q.O / q.C.shift(1)).fillna(1); d['id'] = q.C / q.O   # 东财前复权（减现金）
    d['on'] = on; f = d.on * d.id; f.iloc[0] = 1; d['P'] = f.cumprod(); return d
base = {c: etf(c) for c in FOUR}; r = {}
for how in ('ours', 'none', 'miss_20220829', 'qfq_additive'):
    for c in FOUR: B._e[c] = base[c] if how == 'ours' else variant(c, how)
    for nm, (d, p) in (('2018', w18), ('2020', w20)):
        r[f'{how}/{nm}'] = {'规则④': {k: v for k, v in cmp2(B.blend(B.subs(FOUR, d, p)[0])[0], B.h300(d, p), d, p).items() if k in ('cagr', 'mdd')}, '一直持有': {k: v for k, v in cmp2(B.blend(B.subs(FOUR, d, p, mode='hold')[0])[0], B.h300(d, p), d, p).items() if k in ('cagr', 'mdd')},
                            '510500 规则': {k: v for k, v in cmp2(B.subs(['510500'], d, p)[0][0], B.h300(d, p), d, p).items() if k in ('cagr', 'mdd')}}
B._e.clear(); out['adjustment'] = r
# 打新收益：512890 换成 H20269 扣 0.81%/年（2022 年起实际跟踪差）
d, p = w20; fb = B.h300(d, p); fT, sh = B.blend(B.subs(FOUR, d, p, rate=0)[0]); ps = B.subs(FOUR, d, p, rate=0)[1]; held = sum(a * b for a, b in zip(sh, ps))
fT15, sh15 = B.blend(B.subs(FOUR, d, p)[0]); held15 = sum(a * b for a, b in zip(sh15, ps)); lv = idx('H20269'); fl = (lv / lv.shift(1)).reindex(d).values - .0081 / ANN; fl = fl.copy(); fl[0] *= .999
fe = sub_open(np.ones(len(d)), *B.legs('512890', d), np.zeros(len(d)), .001)
out['ipo_gain'] = {'512890 实际': cmp2(fe, fb, d, p), 'H20269 − 0.81%/年': cmp2(fl, fb, d, p), 'L-152 原方案，红利腿用 H20269 − 0.81%': cmp2(B.combo(fl, fT, held, d, .5, False, .001)[0][0], fb, d, p), 'L-152 每年恢复，红利腿用 H20269 − 0.81%': cmp2(B.combo(fl, fT15, held15, d, .5, True, .001)[0][0], fb, d, p)}
# 四只宽基腿也换成指数（扣 0.6% / 年，持仓期间）
codes = ['H00300', 'H00905', 'H00852', '399606']; cs = cash_leg(d, p, CASH); fi = []; pi = []
for c in codes:
    s = idx(c); q = hold_state(s, B.BULL); fi.append(sub_close(q.reindex(d).ffill().values.astype(float), (s / s.shift(1)).reindex(d).fillna(1).values - 1 - .006 / ANN, cs, .001, float(q[p]))); pi.append(q.reindex(d).ffill().values)
g, s2 = B.blend(fi); out['ipo_gain']['L-152 每年恢复，五条腿都用指数扣费'] = cmp2(B.combo(fl, g, sum(a * b for a, b in zip(s2, pi)), d, .5, True, .001)[0][0], fb, d, p); out['ipo_gain']['规则④ 2020 起，四条腿都用指数扣 0.6%'] = cmp2(g, fb, d, p)
# L-152 换四只宽基：9 选 4
nm = ['510050', '510180', '159901', '159902', '510300', '510500', '512100', '159915', '159949']; S = {x: B.subs([x], d, p) for x in nm}; res = []
for c in itertools.combinations(nm, 4):
    t, h = B.blend([S[x][0][0] for x in c]); m = cmp2(B.combo(fe, t, sum(a * S[x][1][0] for a, x in zip(h, c)), d, .5, True, .001)[0][0], fb, d, p); res.append((m['cagr'], m['mdd'], m['pass'], set(c) == set(FOUR)))
a = np.array(res, float); out['l152_swap'] = {'n': len(res), 'pass_share': float(a[:, 2].mean()), 'cagr_min_med_max': [float(a[:, 0].min()), float(np.median(a[:, 0])), float(a[:, 0].max())], 'mdd_worst_med_best': [float(a[:, 1].min()), float(np.median(a[:, 1])), float(a[:, 1].max())], 'chosen_cagr_rank': int((a[:, 0] > a[a[:, 3] == 1, 0]).sum() + 1)}
# 两腿相关、只看低仓位：512890 + 现金的静态组合
k = .5 + .5 * held15.mean(); st = 1 + k * (fe - 1) + (1 - k) * cs; out['static_512890_same_total_exposure'] = {'exposure': float(k), **cmp2(B.combo(fe, fT15, held15, d, .5, True, .001)[0][0], st, d, p)}
# 旧卖出假设：逐个 15 指数，两种成交差多少（2011 起）
d, p = window(B.CAL, '2011-01-04', '2026-11-27'); cs = cash_leg(d, p, 0.0); o = {}
for c in IDX15:
    s = idx(c); R = (s / s.shift(1)).reindex(d).fillna(1).values - 1; q = hold_state(s, B.BULL); u = hold_state(s, B.BULL, mode='old').pos
    a, b = (stats(sub_close(z.reindex(d).ffill().values.astype(float), R, cs, .001, float(z[p])), d, p) for z in (q, u)); o[c] = {'次日收盘卖': [a['cagr'], a['mdd']], '当日收盘卖': [b['cagr'], b['mdd']], '年化差': b['cagr'] - a['cagr']}
out['old_sell_by_index_2011'] = o; out['old_sell_median_gain'] = float(np.median([v['年化差'] for v in o.values()]))
json.dump(out, open(f'{HERE}/checks.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
for k, v in out.items():
    if k != 'old_sell_by_index_2011': print(k, json.dumps(v, ensure_ascii=False, default=lambda o: o.item())[:3000])
