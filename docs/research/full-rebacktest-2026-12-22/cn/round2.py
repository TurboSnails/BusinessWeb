"""第二轮（交叉质询）补做：1) 补 4 个净值文件；2) 510880 分母下 9 选 4 换标的；3) L-152 510880 版红利腿换指数扣费；4) 单日与基准差 > 8 个百分点的日期逐个核对。输出 round2.json。不改冻结脚本。"""
import sys, os, itertools, json, warnings; warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B, daily as D
from lib import *
O = {}; OLD = {e['id']: e for e in json.load(open(f'{HERE}/results.json'))}; stage = sys.argv[1]
def same(e):
    o = OLD[e['id']]; r = lambda x: round(x, 6); return all(r(e[a][b]) == o[a][b] for a in ('strategy', 'benchmark') for b in ('cagr', 'mdd'))
if stage == 'series':
    L = [B.L152('L-152/base-2019', '原方案，512890 上市后最早起步', '2019-01-21', False, 0.0), B.L152('L-152/yearly-2019', '每年恢复 + 1.5%，最早起步', '2019-01-21', True, CASH),
         D.L092('L-092/C1-zz500', 'C1，创业板位全程用中证 500', D.sig_C1, zz=True), D.L092('L-092/C2-zz500', 'C2，创业板位全程用中证 500', D.sig_C2, zz=True)]
    print('与 results.json 相同：', {e['id']: same(e) for e in L}); O['补净值文件_与已有条目相同'] = {e['id']: same(e) for e in L}
if stage == 'swap':
    r = (B.E('510300').P / B.E('510880').P).dropna(); m = r.rolling(20).mean(); B510 = (r > m)[m.notna()]; B922 = B.BULL; NM = ['510050', '510180', '159901', '159902', '510300', '510500', '512100', '159915', '159949']; q = lambda a: [float(np.quantile(a, z)) for z in (0, .1, .5, .9, 1)]
    for tag, bl in (('510880', B510), ('000922', B922)):
        B.BULL = bl; Z = {}
        for st in ('2018-01-02', '2020-01-02'):
            d, p = window(B.CAL, st, '2026-11-27'); fb = B.h300(d, p); S = {x: B.subs([x], d, p) for x in NM}; S0 = {x: B.subs([x], d, p, rate=0) for x in NM}; H = {x: B.subs([x], d, p, mode='hold')[0][0] for x in NM}; rows = []; T = {x: B.tr(x, d) for x in NM}; cs = cash_leg(d, p, CASH)
            fl = sub_open(np.ones(len(d)), *B.legs('512890', d), np.zeros(len(d)), .001) if st[:4] == '2020' else None
            for c in itertools.combinations(NM, 4):
                f, sh = B.blend([S[x][0][0] for x in c]); ps = [S[x][1][0] for x in c]; W = B.exposures(sh, ps); se, _ = same_exposure(W, np.stack([T[x] for x in c], 1), cs, d, p)
                a, b, e = cmp2(f, fb, d, p), cmp2(f, B.blend([H[x] for x in c])[0], d, p), cmp2(f, se, d, p); v = [a['cagr'], a['mdd'], a['pass'], b['pass'], e['pass'], e['d_cagr'], e['d_mdd']]
                if fl is not None:
                    y = cmp2(B.combo(fl, f, sum(i * j for i, j in zip(sh, ps)), d, .5, True, .001)[0][0], fb, d, p); f0, s0 = B.blend([S0[x][0][0] for x in c]); z = cmp2(B.combo(fl, f0, sum(i * j for i, j in zip(s0, ps)), d, .5, False, .001)[0][0], fb, d, p); v += [y['cagr'], y['mdd'], y['pass'], z['cagr'], z['mdd'], z['pass']]
                rows.append((c, v))
            A = np.array([v for _, v in rows], float); i0 = [set(c) for c, _ in rows].index(set(B.FOUR)); rk = lambda j: int((A[:, j] > A[i0, j]).sum() + 1)
            k = {'n': len(rows), '规则④': {'cagr_min10_50_90max': q(A[:, 0]), 'mdd': q(A[:, 1]), '过沪深300': float(A[:, 2].mean()), '过自己长持': float(A[:, 3].mean()), '过同仓位': float(A[:, 4].mean()), '现用四只': A[i0, :2].tolist(), '现用年化排名': rk(0), '最差组合': rows[int(A[:, 0].argmin())][0]}}
            if fl is not None:
                for nm_, j in (('L-152 每年恢复', 7), ('L-152 原方案', 10)): k[nm_] = {'cagr_min10_50_90max': q(A[:, j]), 'mdd': q(A[:, j + 1]), '过沪深300': float(A[:, j + 2].mean()), '现用四只': A[i0, j:j + 2].tolist(), '现用年化排名': rk(j)}
            Z[st[:4]] = k; print(tag, st[:4], json.dumps(k, ensure_ascii=False, default=lambda o: round(float(o), 4)))
        O[f'换标的_{tag}'] = Z
    # 红利腿换指数
    d, p = window(B.CAL, '2020-01-02', '2026-11-27'); fb = B.h300(d, p); lv = idx('H20269'); fi = ((lv / lv.shift(1)).reindex(d).values - .0081 / ANN).copy(); fi[0] *= .999; fe = sub_open(np.ones(len(d)), *B.legs('512890', d), np.zeros(len(d)), .001); cs = cash_leg(d, p, CASH)
    for tag, bl in (('510880', B510), ('000922', B922)):
        B.BULL = bl; R = {}
        for nm, rate, yr in (('原方案', 0.0, False), ('每年恢复', CASH, True)):
            fs, ps = B.subs(B.FOUR, d, p, rate=rate); f, sh = B.blend(fs); held = sum(a * b for a, b in zip(sh, ps))
            for leg, x in (('512890 实际', fe), ('H20269 − 0.81%/年', fi)):
                g, Sh, _ = B.combo(x, f, held, d, .5, yr, .001); g = g[0]; kk = float((Sh[0] + (1 - Sh[0]) * held).mean()); static = 1 + kk * (x - 1) + (1 - kk) * cs * (rate > 0)
                R[f'{nm} / {leg}'] = {**cmp2(g, fb, d, p), '同总仓位红利+现金': {'k': kk, **cmp2(g, static, d, p)}, '单持红利腿': cmp2(g, x, d, p)}
        codes = ['H00300', 'H00905', 'H00852', '399606']; a, b = [], []
        for c in codes: s = idx(c); z = hold_state(s, B.BULL); a.append(sub_close(z.reindex(d).ffill().values.astype(float), (s / s.shift(1)).reindex(d).fillna(1).values - 1 - .006 / ANN, cs, .001, float(z[p]))); b.append(z.reindex(d).ffill().values)
        g, s2 = B.blend(a); R['每年恢复 / 五条腿都用指数扣费'] = cmp2(B.combo(fi, g, sum(i * j for i, j in zip(s2, b)), d, .5, True, .001)[0][0], fb, d, p); R['规则④ / 四条腿都用指数扣 0.6%'] = cmp2(g, fb, d, p); O[f'红利腿换指数_{tag}'] = R
        for k, v in R.items(): print(tag, k, f"{100*v['cagr']:.2f}/{100*v['mdd']:.2f} 对300 {'过' if v['pass'] else '不过'}", *(f"{n} {100*v[n]['b_cagr']:.2f}/{100*v[n]['b_mdd']:.2f} 差 {100*v[n]['d_cagr']:+.2f}/{100*v[n]['d_mdd']:+.2f} {'过' if v[n]['pass'] else '不过'}" for n in ('同总仓位红利+现金', '单持红利腿') if n in v))
json.dump(O, open(f'/private/tmp/bwrb/cn/round2_{stage}.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
