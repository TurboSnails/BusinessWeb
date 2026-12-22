"""质询 A 股重写：独立复核规则④（四只 ETF、两种分母）与 L-152 每年恢复版。不 import cn 的代码，只读冻结输入，不写盘。
复权：昨收扣分红（后复权乘法）；成交：信号次日开盘；记账：逐日按份额。"""
import gzip, json, sys
from pathlib import Path
import numpy as np, pandas as pd
R = Path(__file__).resolve().parents[3]; END = pd.Timestamp('2026-11-27'); C = .001
J = lambda p: json.load(gzip.open(R / p) if p.endswith('gz') else open(R / p))
raw = J('etf-adjust-audit-2026-11-30/inputs-raw.json.gz'); ix = J('etf-rotation-cn-2026-11-30/inputs.json.gz')
FAKE = pd.to_datetime(['2004-01-01', '2008-01-01', '2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01', '2018-06-18'])
def S(rows):
    s = pd.Series({pd.Timestamp(r[0]): float(r[1]) for r in rows if r[1] is not None}).sort_index(); return s[(s.index <= END) & ~s.index.isin(FAKE)]
def etf(code):
    k = pd.DataFrame(raw['kline'][code + '_fqt0']).iloc[:, :3]; k.columns = ['d', 'O', 'C']; k.index = pd.to_datetime(k.d); k = k[k.index <= END][['O', 'C']].astype(float)
    pc = k.C.shift(1).copy(); ref = pc.copy()                       # 参考昨收
    for s in raw['fhsp'][code]['splits']:
        q = float(s['ratio'].split(':')[1]); i = k.index.searchsorted(pd.Timestamp(s['date'])); w = [j for j in range(max(i, 1), min(i + 6, len(k)))]
        if pd.Timestamp(s['date']) < k.index[0] or not w: continue
        j = min(w, key=lambda j: abs(np.log(k.C.iloc[j] / pc.iloc[j]) + np.log(q))); ref.iloc[j] = pc.iloc[j] / q
    for v in raw['fhsp'][code]['dividends']:
        t = pd.Timestamp(v['ex'])
        if k.index[0] < t <= k.index[-1]: ref.iloc[k.index.searchsorted(t)] -= v['per10'] / 10
    r = (k.C / ref).fillna(1); A = r.cumprod(); return pd.DataFrame({'O': A * k.O / k.C, 'C': A})
FOUR = ['510300', '510500', '512100', '159915']; P = {c: etf(c) for c in FOUR + ['512890', '510880']}
sh = S([(r[0], r[1]) for r in J('shibor-rotation-cn-2026-12-14/inputs.json.gz')['csi_H00300']]); CAL = sh.index
def flag(a, b): r = (a / b).dropna(); m = r.rolling(20).mean(); return (r > m)[m.notna()]
B922 = flag(S(ix['csi_000300']), S(ix['csi_000922'])); B880 = flag(P['510300'].C, P['510880'].C)
def state(px, bull):
    e = lambda n: px.ewm(span=n, adjust=False).mean(); d = e(12) - e(26); s = d.ewm(span=9, adjust=False).mean()
    up = ((d.shift(1) <= s.shift(1)) & (d > s)).values; dn = ((d.shift(1) >= s.shift(1)) & (d < s)).values; b = bull.reindex(px.index).ffill().fillna(False).values.astype(bool)
    h = 0; want = None; out = []
    for t in range(len(px)):
        if want is not None: h, want = want, None
        if t >= 120:
            if h == 0 and up[t] and b[t]: want = 1
            if h == 1 and dn[t]: want = 0
        out.append(h)
    return pd.Series(out, px.index)
def mdd(n): n = np.concatenate([np.ones(n.shape[:-1] + (1,)), n], -1); return (n / np.maximum.accumulate(n, -1) - 1).min(-1)
class W:
    def __init__(s, start):
        s.d = CAL[(CAL >= start) & (CAL <= END)]; s.p = CAL[CAL < start][-1]; s.y = (s.d[-1] - s.p).days / 365.25
        s.gap = np.diff(np.r_[np.datetime64(s.p), s.d.values]).astype('timedelta64[D]').astype(int); s.cash = 1.015 ** (s.gap / 365.25)
        s.on, s.id = {}, {}
        for c, k in P.items():
            q = k.reindex(CAL).copy(); q['C'] = q.C.ffill(); q['O'] = q.O.fillna(q.C.shift(1)).fillna(q.C); s.on[c] = (q.O / q.C.shift(1)).reindex(s.d).fillna(1).values; s.id[c] = (q.C / q.O).reindex(s.d).fillna(1).values
        s.hs = (sh / sh.shift(1)).reindex(s.d).values.copy(); s.hs[0] *= 1 - C
    def st(s, n): return float(n[-1] ** (1 / s.y) - 1) * 100, float(mdd(n)) * 100
    def pos(s, bull, codes=FOUR): return {c: state(P[c].C, bull).reindex(s.d).ffill().fillna(0).values.astype(float) for c in codes}
    def leg(s, c, p, cost=C, cash=None):       # 向量化：每个子账户净值
        q = np.concatenate([np.zeros(p.shape[:-1] + (1,)), p[..., :-1]], -1); k = s.cash if cash is None else cash
        return np.cumprod(np.where(q > 0, s.on[c], k) * (1 - cost * (p != q)) * np.where(p > 0, s.id[c], 1), -1)
    def units(s, c, p, cost=C):                # 逐日记份额，核对向量化
        cash, u, prev, v = 1.0, 0.0, 0.0, []; px = np.cumprod(s.on[c] * s.id[c]); op = px / s.id[c]
        for t in range(len(s.d)):
            cash *= s.cash[t]
            if p[t] and not prev: u = cash * (1 - cost) / op[t]; cash = 0
            if prev and not p[t]: cash = u * op[t] * (1 - cost); u = 0
            prev = p[t]; v.append(cash + u * px[t])
        return np.array(v)
    def r4(s, pos, **k): return sum(s.leg(c, pos[c], **k) for c in pos) / len(pos)
    def half(s, pos, yearly=True, w=.5):       # 512890 与规则④；年初首日收盘恢复
        L = {c: s.leg(c, pos[c]) for c in pos}; T = sum(L.values()) / len(L); one = np.ones(len(s.d)); D = s.leg('512890', one, cash=one); inv = sum(L[c] * pos[c] for c in pos) / len(L) / T
        a, b = w, 1 - w; out = np.zeros(T.shape); yr = np.r_[False, s.d.year[1:] != s.d.year[:-1]]; sa = np.zeros(T.shape)
        for t in range(len(s.d)):
            a = a * (D[t] / (D[t - 1] if t else 1)); b = b * (T[..., t] / (T[..., t - 1] if t else 1)); v = a + b
            if yearly and yr[t]: v = v - C * (abs(w * v - a) + abs((1 - w) * v - b) * inv[..., t]); a, b = w * v, (1 - w) * v
            out[..., t] = v; sa[..., t] = a / v
        return out, sa, {c: L[c] * pos[c] / len(L) / T for c in pos}
def judge(s, b): return '过' if s[0] - b[0] > abs(s[1]) - abs(b[1]) and s[0] - b[0] >= -1 else '不过'
def static(w, codes, k, rule, cost=C):
    """固定平均仓位对照。rule: free=每日免费调回；month=每月首日收盘调回并收费；drift=买入后不动。"""
    r = np.stack([w.on[c] * w.id[c] - 1 for c in codes], 1); a = k.copy(); cs = 1 - k.sum(); v = 1.0; out = []; m = np.r_[False, w.d.month[1:] != w.d.month[:-1]]
    if rule != 'free': cs -= cost * k.sum()
    for t in range(len(r)):
        a = a * (1 + r[t]); cs *= w.cash[t]; v = a.sum() + cs
        if rule == 'free' or (rule == 'month' and m[t]):
            if rule == 'month': v -= cost * np.abs(k * v - a).sum()
            a, cs = k * v, (1 - k.sum()) * v
        out.append(v)
    return np.array(out)
def fair(w, nav, codes, k, name):
    s = w.st(nav); print(f'  {name} 平均仓位 {k.sum():.1%}')
    for r, l in (('free', '每日免费调回（cn 口径）'), ('month', '每月调回、收费'), ('drift', '买入后不动')): b = w.st(static(w, codes, k, r)); print(f'    {l}: {b[0]:.2f}/{b[1]:.2f}  Δ {s[0]-b[0]:+.2f}/{abs(s[1])-abs(b[1]):+.2f} {judge(s,b)}')
    vol = lambda n: np.diff(np.log(np.r_[1, n])).std()
    for l, f in (('同波动', lambda x: vol(static(w, codes, k * x, 'month')) - vol(nav)), ('同最大回撤', lambda x: abs(w.st(static(w, codes, k * x, 'month'))[1]) - abs(s[1]))):
        lo, hi = .2, 1 / k.sum()
        if f(hi) < 0: print(f'    {l}: 满仓也达不到'); continue
        for _ in range(30): mid = (lo + hi) / 2; lo, hi = (mid, hi) if f(mid) < 0 else (lo, mid)
        b = w.st(static(w, codes, k * lo, 'month')); print(f'    {l}（仓位 {k.sum()*lo:.1%}）: {b[0]:.2f}/{b[1]:.2f}  Δ {s[0]-b[0]:+.2f}/{abs(s[1])-abs(b[1]):+.2f}')
def plac(w, f, pos, nav, lo=21):
    n = len(w.d); K = np.arange(lo, n - lo); s0 = np.array(w.st(nav)); out = []
    for i in range(0, len(K), 200):
        q = {c: np.stack([np.roll(p, k) for k in K[i:i + 200]]) for c, p in pos.items()}; N = f(q); out.append(np.stack([(N[:, -1] ** (1 / w.y) - 1) * 100, mdd(N) * 100], 1))
    o = np.concatenate(out); g = lambda x, y: (1 + (x >= y - 1e-12).sum()) / (1 + len(x)); return dict(n=len(K), 得分=g(o.sum(1), s0.sum()), 年化=g(o[:, 0], s0[0]), 回撤=g(o[:, 1], s0[1]), 间隔120=g(o[(K >= 120) & (K <= n - 120)].sum(1), s0.sum()))
if __name__ == '__main__':
    for nm, bull in (('000922', B922), ('510880', B880)):
        w = W('2018-01-02'); p = w.pos(bull); L = {c: w.leg(c, p[c]) for c in FOUR}; assert max(abs(w.units(c, p[c]) / L[c] - 1).max() for c in FOUR) < 1e-9
        n = w.r4(p); s, b = w.st(n), w.st(np.cumprod(w.hs)); print(f'规则④ {nm}: {s[0]:.2f}/{s[1]:.2f} | 沪深300 {b[0]:.2f}/{b[1]:.2f} {judge(s,b)}')
        T = sum(L.values()); k = np.array([(L[c] * p[c] / T).mean() for c in FOUR]); fair(w, n, FOUR, k, '规则④')
        print('   平移 p', {a: round(float(x), 4) for a, x in plac(w, w.r4, p, n).items()})
        rl = lambda x: [len(z) for z in ''.join(map(str, x.astype(int))).split('0') if z]; a = rl(p['510300']); c = rl(np.roll(p['510300'], 700)); print(f'   510300 持仓段 {len(a)} 段、中位 {np.median(a):.0f} 天；平移 700 天后 {len(c)} 段、中位 {np.median(c):.0f} 天')
        # 只平移牛熊开关，MACD 不动
        q = []; nb = bull[bull.index <= END]
        for j in np.linspace(21, len(nb) - 21, 300).astype(int): z = w.pos(pd.Series(np.roll(nb.values, j), nb.index)); q.append(sum(w.st(w.r4(z))))
        print(f'   只平移牛熊开关 p = {(1+(np.array(q)>=sum(s)).sum())/301:.3f}；完全不用开关 %.2f/%.2f' % w.st(w.r4(w.pos(nb * 0 + 1 > 0))))
        w = W('2020-01-02'); p = w.pos(bull); n, sa, sh4 = w.half(p); s, b = w.st(n), w.st(np.cumprod(w.hs)); print(f'L-152 每年恢复 {nm}: {s[0]:.2f}/{s[1]:.2f} | 沪深300 {b[0]:.2f}/{b[1]:.2f} {judge(s,b)}')
        cs = ['512890'] + FOUR; k = np.array([sa.mean()] + [((1 - sa) * sh4[c]).mean() for c in FOUR]); fair(w, n, cs, k, 'L-152')
        one = np.array([k.sum()]); fair(w, n, ['512890'], one, 'L-152 对「512890 + 现金」')
        print('   平移 p（只动规则④一侧）', {a: round(float(x), 4) for a, x in plac(w, lambda q: w.half(q)[0], p, n).items()})
