"""质询 alt 第 1 项的影响：把到期赎回价换成 cross_alt_terms.py 的解析，在 alt 自己的 X4 引擎上重跑（这里故意复用 alt 的代码，只换一个输入，好量出单项影响）。只读 alt，不写它的目录。"""
import json, os, sys
sys.dont_write_bytecode = True; H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(H) + '/alt')
import s1_cbond as S
from lib import stats
D = S.D; me = S.me; TJ = {x['code']: x for x in json.load(open('/private/tmp/bwrb/cn/xalt/js_terms.json'))}
MY = json.load(open(H + '/cross-alt-terms.json'))['2018 年起存在过的全部']['不同']; FIX = {x['代码']: x['我'] for x in MY}; ALT = {c: (t or {}).get('R') for c, t in S.T_.items()}
wrong = {c: (ALT[c], r) for c, r in FIX.items() if ALT.get(c) is not None and abs(ALT[c] - r) > 1e-9}; print('alt 也没读对的', len(wrong), wrong)
EL = {i: D.elig_pit(i) for i in me}
def run(R):
    for c, t in S.T_.items():
        if t: t['R'] = R.get(c, ALT[c])
    pk = {}; rk = {}
    for i in me: p = S.bs_pool(i, EL[i]); pk[i] = S.mix_pick(i, EL[i], pool=p)
    s, _, _ = S.net([(i + 1, pk[i]) for i in me]); d = D.dates[me[0] + 1:]; z = stats(d, s, D.cash_d[me[0] + 2:]); return pk, z
JSR = {c: x['R'] for c, x in TJ.items()}; out = {}; base = None
for nm, R in (('alt 现值', {}), ('全部改对', FIX), ('前推脚本原函数', JSR)):
    pk, z = run(R); base = base or pk; diff = sum(len(set(pk[i]) - set(base[i])) for i in me); mon = sum(set(pk[i]) != set(base[i]) for i in me)
    out[nm] = dict(cagr=round(100 * z['cagr'], 2), mdd=round(100 * z['mdd'], 2), 与alt名单不同券次=diff, 不同月数=mon); print(nm, out[nm]); out.setdefault('_pk', {})[nm] = pk
A, B = out['_pk']['全部改对'], out['_pk']['前推脚本原函数']; ch = [(D.dates[i], [D.codes[j] for j in set(A[i]) - set(B[i])], [D.codes[j] for j in set(B[i]) - set(A[i])]) for i in me if set(A[i]) != set(B[i])]; out['脚本对改对_不同月'] = ch; print('脚本 vs 改对：', len(ch), '个月；最近', ch[-6:]); del out['_pk']
# 三只券在最近两个月末的位置
import numpy as np
from scipy.stats import rankdata
for i in [me[-2], me[-1], len(D.dates) - 1]:
    for tag, R in (('脚本', JSR), ('改对', {**FIX})):
        for c, t in S.T_.items():
            if t: t['R'] = R.get(c, ALT[c])
        el = D.elig_pit(i); p = S.bs_pool(i, el); k = np.array(sorted(p)); sc = (rankdata([p[int(j)] for j in k]) + rankdata(np.round(D.raw[i, k] + D.prem[i, k], 6))) / 2; o = rankdata(sc)
        r = {D.codes[j]: [round(100 * p[int(j)], 1), int(o[q])] for q, j in enumerate(k) if D.codes[j] in ('123173', '123211', '127096')}; out[f'{D.dates[i]}·{tag}·偏离%与名次'] = dict(r, 池=len(k)); print(D.dates[i], tag, r, len(k))
json.dump(out, open(H + '/cross-alt-x4.json', 'w'), ensure_ascii=False, indent=1)
