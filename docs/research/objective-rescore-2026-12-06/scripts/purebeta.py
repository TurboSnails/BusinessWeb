import csv, json, sys, datetime as dt, statistics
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
IDX = ['SPY','QQQ','SMH','XLF','IWM','IGV']
P = {t: load(t) for t in list(H) + IDX}
days = sorted(P['SPY'])
def rets(t):
    s = P[t]; out = {}; prev = None
    for d in days:
        p = s.get(d); k = d
        if p is None and t == 'BTC-USD':
            while p is None and (d - k).days < 5: k -= dt.timedelta(days=1); p = s.get(k)
        if p is not None and prev is not None: out[d] = p / prev - 1
        if p is not None: prev = p
    return out
R = {t: rets(t) for t in P}
last = {t: P[t][max(P[t])] for t in H}
val = {t: H[t]*last[t] for t in H}; tot = sum(val.values()) + CASH
W = {t: val[t]/tot for t in H}; WC = CASH/tot
PX = {'AVGO':'SMH','CBRS':'SMH','BTC-USD':'QQQ','RKLB':'IWM','META':'QQQ','PANW':'IGV','PLTR':'IGV','SOFI':'XLF','JBHT':'SPY','CB':'XLF','AXP':'XLF','INTC':'SMH','LEN':'IWM'}
def beta(t, b):
    ds = sorted(set(R[t]) & set(R[b]))[40:]
    x = [R[b][d] for d in ds]; y = [R[t][d] for d in ds]
    mx, my = statistics.mean(x), statistics.mean(y)
    return sum((a-mx)*(c-my) for a, c in zip(x, y)) / sum((a-mx)**2 for a in x)
B = {t: beta(t, b) for t, b in PX.items()}
def run(start, end, fn):
    ds = [d for d in days if start <= d <= end]
    v = 1; pk = 1; mdd = 0; hold = None; lastm = None
    for d in ds[1:]:
        m = (d.year, d.month)
        if hold is None or m != lastm:
            hold = {k: v*w for k, w in fn('w').items()}
        lastm = m
        for k in hold: hold[k] *= 1 + fn(('r', k, d))
        v = sum(hold.values()); pk = max(pk, v); mdd = min(mdd, v/pk - 1)
    yrs = (ds[-1]-ds[0]).days/365.25
    return v**(1/yrs)-1, mdd
def portfolio(q):
    if q == 'w': return {**W, 'CASH': WC}
    _, k, d = q
    if k == 'CASH': return 0.0
    b = PX[k]; return B[k] * R[b].get(d, 0.0)
def index(name):
    def f(q):
        if q == 'w': return {name: 1.0}
        return R[name].get(q[2], 0.0)
    return f
D = dt.date
OUT = []
for lab, s, e in [('2001-08 至 2026-12（含科网后段、2008、2020、2022）', D(2001,8,1), D(2026,12,4)), ('2007-10 至 2026-12（从 2008 前高点起）', D(2007,10,1), D(2026,12,4))]:
    pc, pm = run(s, e, portfolio); sc, sm = run(s, e, index('SPY')); qc, qm = run(s, e, index('QQQ'))
    OUT.append({'label': lab, 'start': str(s), 'end': str(e), 'portfolio': {'cagr': round(pc*100, 2), 'mdd': round(pm*100, 2)}, 'spy': {'cagr': round(sc*100, 2), 'mdd': round(sm*100, 2)}, 'qqq': {'cagr': round(qc*100, 2), 'mdd': round(qm*100, 2)}})
    print(f'\n{lab}')
    print(f'  纯β组合 CAGR {pc*100:5.1f}%  MDD {pm*100:6.1f}%')
    print(f'  SPY     CAGR {sc*100:5.1f}%  MDD {sm*100:6.1f}%')
    print(f'  QQQ     CAGR {qc*100:5.1f}%  MDD {qm*100:6.1f}%')
    print(f'  组合 vs SPY: Δ年化 {(pc-sc)*100:+.1f}  Δ回撤 {(sm-pm)*100:+.1f}  -> {"过线" if (pc-sc) > (sm-pm) and (pc-sc) >= -0.01 else "不过线"}')
    print(f'  QQQ vs SPY: Δ年化 {(qc-sc)*100:+.1f}  Δ回撤 {(sm-qm)*100:+.1f}  -> {"过线" if (qc-sc) > (sm-qm) and (qc-sc) >= -0.01 else "不过线"}')
print('\nbetas:', {k: round(v,2) for k, v in B.items()})
json.dump({'proxies': PX, 'betas': {k: round(v, 3) for k, v in B.items()}, 'windows': OUT}, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
