"""冻结后追加：牛熊比值用哪个分母，结果差多少；并逐步拆解与旧数字的差。输出 ratio-check.json。"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
def bull_from(a, b): r = (a / b).dropna(); m = r.rolling(20).mean(); return (r > m)[m.notna()]
c15 = ser(jload('etf-timing-confirm-2005-2026-11-28/inputs-clean.json')['series']['000015'])
DEF = {'指数 000300÷000922（任务与 L-056 写法）': B.BULL, 'ETF 510300÷510880 自己复权（旧 L-152 / 影子运行写法）': bull_from(B.E('510300').P, B.E('510880').P),
       '全收益 H00300÷H00922': bull_from(idx('H00300'), idx('H00922')), '全收益 H00300÷H20269 红利低波': bull_from(idx('H00300'), idx('H20269')), 'ETF 510300÷512890': bull_from(B.E('510300').P, B.E('512890').P), '不择时（只认金叉死叉）': pd.Series(True, B.CAL)}
b0 = DEF['指数 000300÷000922（任务与 L-056 写法）']; out = {}
for nm, bl in DEF.items():
    B.BULL = bl; r = {}; j = b0.index.intersection(bl.index); j = j[j >= '2018-01-01']; r['与主口径牛熊相同的天数占比（2018 起）'] = float((b0[j] == bl[j]).mean())
    for st in ('2018-01-02', '2020-01-02', '2023-01-03'):
        d, p = window(B.CAL, st, '2026-11-27'); fb = B.h300(d, p); hold = B.blend(B.subs(B.FOUR, d, p, mode='hold')[0])[0]
        for rate, t in ((0.0, '空仓0%'), (CASH, '空仓1.5%')):
            fs, ps = B.subs(B.FOUR, d, p, rate=rate); f, sh = B.blend(fs); held = sum(a * b for a, b in zip(sh, ps)); fl = sub_open(np.ones(len(d)), *B.legs('512890', d), np.zeros(len(d)), .001)
            m = cmp2(f, fb, d, p); w = B.exposures(sh, ps); R = np.stack([B.tr(x, d) for x in B.FOUR], 1); s, _ = same_exposure(w, R, cash_leg(d, p, rate), d, p); ms = cmp2(f, s, d, p)
            r[f'规则④ {st[:4]} {t}'] = {**m, 'exposure': float(w.sum(1).mean()), 'vs_same_exposure': [ms['d_cagr'], ms['d_mdd'], ms['pass']], 'vs_hold4': cmp2(f, hold, d, p)['pass']}
            if st != '2018-01-02': r[f'L-152 {st[:4]} {"原方案" if rate == 0 else "每年恢复"} {t}'] = cmp2(B.combo(fl, f, held, d, .5, rate > 0, .001)[0][0], fb, d, p)
            if st == '2018-01-02' and rate > 0:
                FK = B.blend(B.subs(B.FOUR, d, p, shift=shifts(len(d)))[0])[0]; r['placebo_p_2018'] = placebo(f, FK, fb, d, p)[0]
    # 长历史指数代理（收盘成交）
    if nm.startswith(('指数', '全收益 H00300÷H00922', '全收益 H00300÷H20269', '不择时')):
        for codes, st, tag in ((['H00300', 'H00905', 'H00852'], '2006-02-06', '三指数代理 2006 起'), (['H00300', 'H00905', 'H00852', '399606'], '2011-01-04', '四指数代理 2011 起')):
            d, p = window(B.CAL, st, '2026-11-27'); cs = cash_leg(d, p, CASH); fs = []
            for c in codes: s = idx(c); q = hold_state(s, bl); fs.append(sub_close(q.reindex(d).ffill().values.astype(float), (s / s.shift(1)).reindex(d).fillna(1).values - 1, cs, .001, float(q[p])))
            r[tag] = cmp2(B.blend(fs)[0], B.h300(d, p), d, p)
    out[nm] = r; print('\n' + nm, '同日 %.1f%%' % (100 * r['与主口径牛熊相同的天数占比（2018 起）']), 'placebo', r.get('placebo_p_2018'))
    for k, v in r.items():
        if isinstance(v, dict): print('  %-28s %.2f%% / %.2f%%  Δ %+.2f / %+.2f %s %s' % (k, 100 * v['cagr'], 100 * v['mdd'], 100 * v['d_cagr'], 100 * v['d_mdd'], '✓' if v['pass'] else '✗', v.get('vs_same_exposure', '')))
json.dump(out, open(f'{HERE}/ratio-check.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
