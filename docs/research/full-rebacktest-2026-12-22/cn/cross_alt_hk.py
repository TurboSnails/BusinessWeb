"""质询 alt 第 4 项：L-098 回填段、境内 ETF 的实际折扣、对恒指含息过不过。自己写，不 import alt。
恒指含息：2019-08 起用官方 HSIGTRI；更早用恒指价格 + 盈富分红（Yahoo 分红表，和 alt 的东财后复权倒推不同源）。输出 cross-alt-hk.json。"""
import gzip, json, os, bisect
from datetime import date
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); RES = os.path.dirname(os.path.dirname(H)); ld = lambda p: json.load(gzip.open(f'{RES}/{p}'))
A = ld('hk-dividend-2026-11-30/inputs.json.gz'); T = ld('hk-timing-2026-11-30/inputs.json.gz'); E = ld('hk-dividend-etf-cn-2026-11-30/inputs.json.gz'); FX = ld('hk-dividend-etf-cn-2026-11-30/inputs-fx.json.gz')
END = '2026-11-27'; mp = lambda x, k=1: {r[0]: float(r[k]) for r in x if r[0] <= END and r[k] not in (None, '')}
def asof(m, d, ks={}): k = ks.setdefault(id(m), sorted(m)); i = bisect.bisect_right(k, d) - 1; return m[k[i]] if i >= 0 else None
def st(m, a, z, drag=0.0):
    k = [d for d in sorted(m) if a <= d <= z]; y0 = date.fromisoformat(k[0]); v = np.array([m[d] / m[k[0]] * (1 - drag) ** ((date.fromisoformat(d) - y0).days / 365.25) for d in k]); y = (date.fromisoformat(k[-1]) - y0).days / 365.25
    return 100 * (v[-1] ** (1 / y) - 1), 100 * float((v / np.maximum.accumulate(v) - 1).min())
def cmp(a, b): dc, dm = a[0] - b[0], abs(a[1]) - abs(b[1]); return dict(策略=[round(x, 2) for x in a], 对照=[round(x, 2) for x in b], 差=[round(dc, 2), round(dm, 2)], 判定='过' if dc > dm and dc >= -1 else '不过')
hsi = mp(T['yahoo_hsi_daily']); p28 = mp(A['yahoo_2800_daily']); dv = [(d, float(v)) for d, v in A['yahoo_2800_divs']]; off = mp(T['em_hsigtri_daily'])
tr = {}; ks = sorted(d for d in hsi if d >= '2013-01-02'); v = 1.0; prev = ks[0]; tr[prev] = v
for d in ks[1:]:
    g = hsi[d] / hsi[prev]
    for x, c in dv:
        if prev < x <= d: q = [e for e in p28 if e < x]; g += c / p28[max(q)]
    v *= g; tr[d] = v; prev = d
fxk = [k for k in FX if isinstance(FX[k], list)]; fx = mp(FX[fxk[0]])
def etf(c, nav=False):
    m = mp(E[f'nav_{c}']) if nav else mp(E[f'tx_{c}_daily'], 2); o = {}; k = sorted(m); v = 1.0; o[k[0]] = v; dd = {x['ex']: x['per10'] / 10 for x in E[f'fhsp_{c}']['dividends']}
    for a, b in zip(k, k[1:]):
        v *= (m[b] + sum(x for e, x in dd.items() if a < e <= b)) / m[a]; o[b] = v
    return o
def align(*ms, a, z=END): k = sorted(set.intersection(*[set(m) for m in ms])); k = [d for d in k if a <= d <= z]; return [{d: m[d] for d in k} for m in ms]
if __name__ == '__main__':
    R = {}; print('汇率序列', fxk, len(fx), min(fx), max(fx))
    chk = align(tr, off, a='2019-08-12'); R['恒指含息_拼接对官方_2019起'] = cmp(st(chk[0], '2019', '2027'), st(chk[1], '2019', '2027')); print(R)
    h14, h15 = mp(A['csi_h20914']), mp(A['csi_h20915'])
    for nm, a, z in (('全段', '2014-11-14', END), ('回填段 2014-11–2016-11', '2014-11-14', '2016-11-25'), ('发布后', '2016-11-25', END), ('2018 起', '2017-12-29', END), ('2020 起', '2019-12-31', END), ('2018–2021', '2017-12-29', '2021-12-31'), ('2022 起', '2021-12-31', END)):
        x, y = align(h14, tr, a=a, z=z)
        for dr in (.006, .029, .033, .045, .05): R[f'指数每年扣{dr:.1%}·{nm}'] = cmp(st(x, a, z, dr), st(y, a, z))
        print(nm, *[(f'{dr:.1%}', R[f'指数每年扣{dr:.1%}·{nm}']['策略'], R[f'指数每年扣{dr:.1%}·{nm}']['差'], R[f'指数每年扣{dr:.1%}·{nm}']['判定']) for dr in (.006, .029, .033, .045, .05)], '恒指', R[f'指数每年扣0.6%·{nm}']['对照'])
    offr = {d: x * asof(fx, d) for d, x in off.items() if asof(fx, d)}; h14r = {d: x * asof(fx, d) for d, x in h14.items() if asof(fx, d)}
    hs = etf('159920')
    for c in ('513530', '513820', '159331', '159302', '513630', '159545', '513920', '513690', '159691'):
        e = etf(c); s0 = min(e); o = {}
        for wn, a in (('上市以来', s0), ('共同窗口 2024-09 起', '2024-09-02')):
            if wn[0] == '共' and s0 > a: continue
            p, i, q = align(e, h15, h14r, a=a); idx = [st(p, a, END)[0] - st(i, a, END)[0], st(p, a, END)[0] - st(q, a, END)[0]]
            p, b = align(e, offr, a=a); p2, b2 = align(e, hs, a=a)
            o[wn] = dict(起=max(a, s0), 年化回撤=[round(x, 2) for x in st(e, a, END)], 比H20915=round(idx[0], 2), 比H20914乘中间价=round(idx[1], 2), 对恒指含息人民币=cmp(st(p, a, END), st(b, a, END)), 对恒生ETF159920=cmp(st(p2, a, END), st(b2, a, END)))
        R[c] = o; print(c, json.dumps(o, ensure_ascii=False))
    # 513530 分年：对恒指含息（人民币）
    e, b = align(etf('513530'), offr, a='2022-04-25'); yy = {}
    for y in range(2022, 2027):
        k = [d for d in sorted(e) if (f'{y-1}-12-31' if y > 2022 else '2022-04-25') >= d] or [min(e)]; z = [d for d in sorted(e) if d <= f'{y}-12-31'][-1]; yy[y] = [round(100 * (e[z] / e[k[-1]] - 1), 2), round(100 * (b[z] / b[k[-1]] - 1), 2)]
    R['513530分年_ETF_恒指含息'] = yy; print(yy)
    # 3110（能开港股账户时）
    p31 = mp(A['em_3110_fqt0']); y31 = [(d, float(v)) for d, v in A['yahoo_3110_divs']]; k = sorted(p31); v = 1.0; g31 = {k[0]: 1.0}
    for a, b_ in zip(k, k[1:]): v *= (p31[b_] + sum(x for d, x in y31 if a < d <= b_)) / p31[a]; g31[b_] = v
    x, y = align(g31, tr, a='2014-04-11'); R['3110对恒指含息_港元'] = cmp(st(x, '2014', END), st(y, '2014', END)); print('3110', R['3110对恒指含息_港元'])
    json.dump(R, open(H + '/cross-alt-hk.json', 'w'), ensure_ascii=False, indent=1)
