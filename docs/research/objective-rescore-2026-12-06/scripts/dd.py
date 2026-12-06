import csv, json, sys, datetime as dt, math
PRICES = sys.argv[1]  # inputs/daily_adjclose.csv（Yahoo 复权日收盘，宽表）
# 价格文件到 2026-12-06（BTC 周末有报价）。权重按各自最新收盘：美股 2026-12-04、BTC 2026-12-06 UTC；
# 回放窗口都截到 2026-12-04。全部按 12-04 取价时结果差 ≤ 0.1 个百分点（见 RESULTS.md）。
ASOF = dt.date(2026, 12, 6)
_COLS = {}
with open(PRICES, encoding='utf-8') as _fh:
    _rd = csv.reader(_fh); _hdr = next(_rd)
    for _h in _hdr[1:]: _COLS[_h] = {}
    for _row in _rd:
        _d = dt.date.fromisoformat(_row[0])
        if _d > ASOF: continue
        for _h, _v in zip(_hdr[1:], _row[1:]):
            if _v: _COLS[_h][_d] = float(_v)
def load(t):
    return _COLS[t]
H = {'AVGO':43,'CBRS':141,'BTC-USD':0.2016,'RKLB':166,'JBHT':39,'CB':16,'AXP':19,'META':9,'PANW':12,'PLTR':30,'INTC':84,'SOFI':371,'LEN':36}
CASH = 1370.87
P = {t: load(t) for t in list(H) + ['SPY','QQQ','SMH']}
# current weights at latest close
last = {t: P[t][max(P[t])] for t in H}
val = {t: H[t]*last[t] for t in H}
tot = sum(val.values()) + CASH
W = {t: val[t]/tot for t in H}; Wc = CASH/tot
print('total value', round(tot,2), 'cash w', round(Wc,4))
for t in sorted(W, key=lambda k:-W[k]): print(f'  {t:8s} {W[t]*100:5.1f}%')
print('BTC weight', round(W['BTC-USD']*100,1))
# trading days = SPY dates
days = sorted(d for d in P['SPY'])
def ret_series(t, proxy=None):
    s = P[t]; out = {}
    prev = None
    for d in days:
        p = s.get(d)
        if p is None and t == 'BTC-USD':
            continue
        if prev is not None and p is not None and prev[1] is not None:
            out[d] = p/prev[1]-1
        if p is not None: prev = (d, p)
    return out
R = {t: ret_series(t) for t in P}
# BTC trades weekends: compound BTC between SPY days
def btc_on_days():
    s = P['BTC-USD']; out = {}; prevp = None
    for d in days:
        # last BTC close on or before d
        p = s.get(d)
        k = d
        while p is None and (d - k).days < 5:
            k = k - dt.timedelta(days=1); p = s.get(k)
        if prevp is not None and p is not None: out[d] = p/prevp-1
        if p is not None: prevp = p
    return out
R['BTC-USD'] = btc_on_days()
def port(start, end, proxy_cbrs='SMH', weights=W, cashw=Wc, rebalance='M'):
    d0 = [d for d in days if start <= d <= end]
    w = dict(weights); wc = cashw; v = 1.0; peak = 1.0; mdd = 0.0; curve = []
    hold = {t: w[t] for t in w}; holdc = wc; lastm = None
    for d in d0[1:]:
        m = (d.year, d.month)
        if rebalance == 'M' and m != lastm and lastm is not None:
            hold = {t: v*w[t] for t in w}; holdc = v*wc
        lastm = m
        for t in hold:
            r = R[t].get(d)
            if r is None:
                if t == 'CBRS' and proxy_cbrs: r = R[proxy_cbrs].get(d, 0.0)
                else: r = 0.0
            hold[t] *= (1+r)
        v = sum(hold.values()) + holdc
        peak = max(peak, v); dd = v/peak-1; mdd = min(mdd, dd)
        curve.append((d, v, dd))
    yrs = (d0[-1]-d0[0]).days/365.25
    return {'cagr': v**(1/yrs)-1, 'mdd': mdd, 'final': v, 'curve': curve, 'yrs': yrs}
def single(t, start, end):
    return port(start, end, weights={t:1.0}, cashw=0.0)
def show(name, start, end):
    print(f'\n== {name} {start}..{end}')
    a = port(start, end); s = single('SPY', start, end); q = single('QQQ', start, end)
    for lab, x in [('组合', a), ('SPY', s), ('QQQ', q)]:
        print(f'  {lab:4s} CAGR {x["cagr"]*100:6.1f}%  MDD {x["mdd"]*100:6.1f}%  total {(x["final"]-1)*100:7.1f}%')
    return a, s, q
D = dt.date
A = show('全窗口(RKLB/SOFI 合并后, CBRS 用 SMH 代)', D(2021,9,1), D(2026,12,4))
show('2022 熊市', D(2021,11,1), D(2022,12,30))
show('2025 关税急跌', D(2025,2,1), D(2025,5,30))
show('2024-2026', D(2024,1,2), D(2026,12,4))
# without CBRS proxy: renormalize excluding CBRS
W2 = {t: W[t] for t in W if t != 'CBRS'}; s2 = sum(W2.values()) + Wc
W2 = {t: W2[t]/s2 for t in W2}
x = port(D(2021,9,1), D(2026,12,4), weights=W2, cashw=Wc/s2)
print('\n不含 CBRS 全窗口 CAGR %.1f%% MDD %.1f%%' % (x['cagr']*100, x['mdd']*100))
# beta vs SPY / QQQ over full window
a = A[0]['curve']; import statistics
pr = []; prev = 1.0
for d, v, _ in a: pr.append((d, v/prev-1)); prev = v
def beta(b):
    xs = [R[b].get(d) for d, _ in pr]; ys = [r for _, r in pr]
    pairs = [(x_, y_) for x_, y_ in zip(xs, ys) if x_ is not None]
    mx = statistics.mean(p[0] for p in pairs); my = statistics.mean(p[1] for p in pairs)
    cov = sum((p[0]-mx)*(p[1]-my) for p in pairs); var = sum((p[0]-mx)**2 for p in pairs)
    return cov/var
vol = statistics.pstdev(r for _, r in pr)*math.sqrt(252)
print('beta SPY %.2f QQQ %.2f  ann vol %.1f%%' % (beta('SPY'), beta('QQQ'), vol*100))
sv = statistics.pstdev(R['SPY'][d] for d,_ in pr if d in R['SPY'])*math.sqrt(252)
print('SPY vol same window %.1f%%' % (sv*100))
# 2008 / 2020 / 2000 index drawdowns for reference
for nm,(s,e) in {'2000-02':(D(2000,3,1),D(2002,10,31)),'2008':(D(2007,10,1),D(2009,3,31)),'2020':(D(2020,2,1),D(2020,4,30))}.items():
    print(nm, 'SPY MDD %.1f%%' % (single('SPY',s,e)['mdd']*100), 'QQQ MDD %.1f%%' % (single('QQQ',s,e)['mdd']*100))
# per-holding 2022 drawdown
print('\n个股 2021-11..2022-12 最大回撤:')
for t in H:
    if t=='CBRS': continue
    print(f'  {t:8s} {single(t, D(2021,11,1), D(2022,12,30))["mdd"]*100:6.1f}%')
print('CBRS since IPO MDD %.1f%%' % (single('CBRS', D(2026,5,14), D(2026,12,4))['mdd']*100))
pc = lambda x: round(x * 100, 2)
json.dump({
    'weights': {t: round(W[t], 4) for t in sorted(W, key=lambda k: -W[k])},
    'cashWeight': round(Wc, 4),
    'riskyShare': round(1 - Wc, 4),
    'real': {'start': '2021-09', 'end': '2026-12-04', 'portfolio': {'cagr': pc(A[0]['cagr']), 'mdd': pc(A[0]['mdd'])},
             'spy': {'cagr': pc(A[1]['cagr']), 'mdd': pc(A[1]['mdd'])}, 'qqq': {'cagr': pc(A[2]['cagr']), 'mdd': pc(A[2]['mdd'])}},
}, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
