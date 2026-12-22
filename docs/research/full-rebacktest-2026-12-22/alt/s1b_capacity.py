import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""转债三条规则：100 万 / 1000 万资金的冲击、停牌、最低佣金；以及「名单拖几天才成交」和「分几天买完」。成交量来自新浪日线（张）。"""
from cb import *
import os
D = CBData(); P = json.load(open(OUT + 's1_picks.json')); V = '/private/tmp/bwrb/alt/raw/sina/'
di = {d: i for i, d in enumerate(D.dates)}; ci = {c: j for j, c in enumerate(D.codes)}
vol = np.full(D.raw.shape, np.nan); bad = []; chk = []
for c in sorted({c for v in P.values() for r in v for c in r[2]}):
    f = V + c + '.json'
    x = json.load(open(f)) if os.path.exists(f) else {}
    if not x: bad.append(c); continue
    j = ci[c]
    for d, (o, cl, v) in x.items():
        if d in di: vol[di[d], j] = v * cl; chk.append(abs(cl / D.raw[di[d], j] - 1) if D.raw[di[d], j] > 0 else np.nan)
chk = np.array(chk); print('无成交量数据', len(bad), bad[:10], '收盘差>0.5%占比', np.nanmean(chk > .005), len(chk))
amt = vol.copy(); have = np.isfinite(vol).any(0)
lr = np.zeros_like(D.px); lr[1:] = np.abs(D.ret[1:])
def sim(rule, cap, Y=1.0, spread=.001, comm=.0001, mincomm=5.0, part=.10, lag=1):
    """逐日账本。返回日收益、成本拆分。"""
    tr = {}; 
    for t, e, nm in rule: tr[di[t] + lag] = [ci[c] for c in nm]
    es = sorted(tr); e0 = es[0]; T = len(D.dates); pos = {}; cash = cap; nav = np.empty(T - e0); fee = imp = sprd = 0.0; blocked = 0; short = 0; nord = 0; traded = 0; minfee = 0
    for d in range(e0, T):
        if d > e0:
            for j in list(pos):
                if d <= D.last[j] + 1 or D.alive[j]: pos[j] *= 1 + D.ret[d, j]
                if d > D.last[j] and not D.alive[j]: cash += pos.pop(j)          # 摘牌 / 终值转现金
            cash *= 1 + D.cash_d[d]
        if d in tr:
            tot = cash + sum(pos.values()); tgt = {j: tot / len(tr[d]) for j in tr[d]}
            for side in (-1, 1):
                for j in set(pos) | set(tgt):
                    q = tgt.get(j, 0) - pos.get(j, 0)
                    if q * side <= 0 or abs(q) < 1000 : continue
                    today = amt[d, j] if have[j] else np.nan
                    if have[j] and not today > 0: blocked += 1; continue          # 当天无成交 = 停牌，不成交
                    a = amt[max(0, d - 20):d, j]; adv = np.nanmean(a) if np.isfinite(a).any() else today
                    if not have[j]: adv = 3e7
                    q0 = q; lim = part * (today if today > 0 else 3e7)
                    if abs(q) > lim: q = side * lim; short += 1
                    lot = D.raw[d, j] * 10 if D.raw[d, j] > 0 else 1000; q = side * math.floor(abs(q) / lot) * lot
                    if q == 0: continue
                    if side > 0: q = min(q, max(0, math.floor((cash * .998) / lot)) * lot)
                    if q == 0: continue
                    sg = np.std(D.ret[max(0, d - 20):d + 1, j]); Q = abs(q); f = max(mincomm, comm * Q); m = Y * sg * math.sqrt(Q / adv) * Q; h = spread * Q
                    fee += f; imp += m; sprd += h; nord += 1; traded += Q; minfee += f == mincomm; pos[j] = pos.get(j, 0) + q; cash -= q + f + m + h
                    if abs(pos[j]) < 1: pos.pop(j)
        nav[d - e0] = cash + sum(pos.values())
    r = nav[1:] / nav[:-1] - 1; r[0] = nav[1] / cap - 1; ds = D.dates[e0:]; c = D.cash_d[e0 + 1:]; s = stats(ds, r, c); b = D.idx[e0:]; H = stats(ds, b[1:] / b[:-1] - 1, c)
    return dict(cagr=s['cagr'], mdd=s['mdd'], sharpe=s['sharpe'], end=float(nav[-1]), avg_cost=float((fee + imp + sprd) / traded), impact_share=float(imp / traded), orders=nord, min_comm_orders=minfee, suspended_orders=blocked, capped_orders=short, **judge(s, H))
def split(rule, days, kappa=.0015):
    """分几天买完：第 k 个成交日把上期旧仓的 1/(剩余天数) 换成新名单，每天收盘成交，按漂移后的实际交易额收 kappa。"""
    n = len(days); ev = {}
    for t, _, nm in rule:
        for k, L in enumerate(days):
            d = di[t] + L
            if d < len(D.dates) - 1: ev[d] = (k, [ci[c] for c in nm])
    e0 = min(ev); pos = {}; cash = 1.0; nav = np.empty(len(D.dates) - e0)
    for d in range(e0, len(D.dates)):
        if d > e0:
            for j in list(pos):
                if d > D.last[j] + 1 and not D.alive[j]: cash += pos.pop(j); continue
                pos[j] *= 1 + D.ret[d, j]
            cash *= 1 + D.cash_d[d]
        if d in ev:
            k, nm = ev[d]
            ok = [j for j in nm if D.last[j] > d or D.alive[j]]; tot = cash + sum(pos.values()); f = 1 / (n - k)     # 剩余差额的 1/(剩余天数)
            tg = {j: tot / len(ok) for j in ok}; q = {j: (tg.get(j, 0) - pos.get(j, 0)) * f for j in set(tg) | set(pos)}
            for j, x in q.items(): pos[j] = pos.get(j, 0) + x; cash -= x + kappa * abs(x)
            pos = {j: v for j, v in pos.items() if v > 1e-12}
        nav[d - e0] = cash + sum(pos.values())
    r = nav[1:] / nav[:-1] - 1; r[0] = nav[1] - 1; ds = D.dates[e0:]; c = D.cash_d[e0 + 1:]; b = D.idx[e0:]
    s = stats(ds, r, c); return dict(cagr=s['cagr'], mdd=s['mdd'], **judge(s, stats(ds, b[1:] / b[:-1] - 1, c)))
if __name__ == '__main__':
    out = {}
    for id, rule in P.items():
        out[id] = {}
        for nm, cap in (('100万', 1e6), ('1000万', 1e7)):
            for Y in (1.0, 2.0): out[id][f'{nm}·冲击系数{Y:g}'] = z = sim(rule, cap, Y); print(id, nm, Y, {k: (round(v, 5) if isinstance(v, float) else v) for k, v in z.items()})
        dec = {}
        for L in (0, 1, 2, 3, 5, 10, 15, 20):
            pk = [(di[t] + L, np.array([j for j in (ci[c] for c in nm) if D.last[j] > di[t] + L or D.alive[j]])) for t, _, nm in rule if di[t] + L < len(D.dates) - 1]; e, r, _, _ = simulate(D, pk); r = r[1:]; c = D.cash_d[e + 1:]; b = D.idx[e:]
            s = stats(D.dates[e:], r, c); H = stats(D.dates[e:], b[1:] / b[:-1] - 1, c); dec[f'T+{L}'] = dict(cagr=s['cagr'], mdd=s['mdd'], **judge(s, H))
        out[id]['成交晚几天'] = dec; print({k: (round(v['cagr'], 4), round(v['mdd'], 3), round(v['d_cagr'], 4)) for k, v in dec.items()})
        out[id]['分几天买完'] = sp = {k: split(rule, L) for k, L in (('第1日一次', (1,)), ('第1、2日各半', (1, 2)), ('第1至3日', (1, 2, 3)), ('第2、3日各半', (2, 3)))}; print({k: (round(v['cagr'], 4), round(v['mdd'], 4), v['pass']) for k, v in sp.items()})
    json.dump(out, open(OUT + "s1b.json", "w"), ensure_ascii=False, indent=1, default=float)
