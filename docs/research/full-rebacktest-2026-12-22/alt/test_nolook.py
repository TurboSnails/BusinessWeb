import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0]); sys.dont_write_bytecode = True
"""前视测试：把信号日之后的行情全部换成乱数，信号 / 名单必须一字不变。因子部分由 verify_factor.py 按公告日另行核对。"""
from lib import *
rng = np.random.default_rng(3); n = 0
def noise(a): return a * np.exp(rng.normal(0, .3, a.shape))
import s6_cntiming as A
s0, _ = A.rsrs(); g0 = A.liyu(A.crule); q0, t0 = A.q.copy(), A.tr.copy()
for d in ('2010-06-30', '2015-08-31', '2020-12-31'):
    k = list(A.days).index(d); z = q0.copy(); z.iloc[k + 1:] = noise(z.iloc[k + 1:].values); A.q = z; w = t0.copy(); w.iloc[k + 1:] = noise(w.iloc[k + 1:].values); A.tr = w
    s, _ = A.rsrs(); g = A.liyu(A.crule); assert (s[:k + 1] == s0[:k + 1]).all() and any((s[k + 1:] != s0[k + 1:])), d; assert all(g[i] == v for i, v in g0.items() if i <= k) and k in g0, d; n += 2
A.q, A.tr = q0, t0
import s3_crypto as C
for px in (C.b.c, C.eth()):
    G, raw = C.ghm(px)
    for m in [x for x in G if x[:7] in ('2019-06', '2022-01', '2025-02')]:
        k = list(px.index).index(m); z = px.copy(); z.iloc[k + 1:] = noise(z.iloc[k + 1:].values); g, r = C.ghm(z); assert g[m] == G[m] and r[m] == raw[m], m; n += 1
import s4_style as Y
X = Y.load('dxus')[Y.L].values.astype(float)
for kind in ('R1', 'R2'):
    W = Y.weights(X, kind)
    for t in (150, 300): z = X.copy(); z[t:] = rng.normal(0, .1, z[t:].shape); assert np.array_equal(Y.weights(z, kind)[t], W[t]); n += 1      # W[t] 只能用 t-12..t-1
import s1_cbond as S
D = S.D; keep = {k: getattr(D, k).copy() for k in ('raw', 'prem', 'cv', 'px', 'stk', 'stkf', 'cp')}
for i in (S.me[20], S.me[60], S.me[100]):
    f = lambda: (S.doublelow(D, i, D.elig_pit(i)).tolist(), S.doublelow(D, i, D.elig_pit(i), filt=True).tolist(), S.mix_pick(i, D.elig_pit(i)).tolist()); a = f()
    for k, v in keep.items(): z = v.copy(); z[i + 1:] = noise(z[i + 1:]); setattr(D, k, z)
    b = f(); [setattr(D, k, v) for k, v in keep.items()]; assert a == b, D.dates[i]; n += 3
b = C.b; on = lambda c: (c >= c.rolling(200).mean())
k = 3000; z = b.c.copy(); z.iloc[k + 1:] = noise(z.iloc[k + 1:].values); assert (on(z)[:k + 1] == on(b.c)[:k + 1]).all(); n += 1
print('无前视 OK', n, '处')
