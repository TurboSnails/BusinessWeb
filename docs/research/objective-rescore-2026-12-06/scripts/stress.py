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
IDX = ['SPY','QQQ','SMH','XLF','IWM','IGV','ITA']
P = {t: load(t) for t in list(H) + IDX}
days = sorted(P['SPY'])
def rets(t):
    s = P[t]; out = {}; prev = None
    for d in days:
        p = s.get(d); k = d
        if p is None and t == 'BTC-USD':
            while p is None and (d - k).days < 5:
                k -= dt.timedelta(days=1); p = s.get(k)
        if p is not None and prev is not None: out[d] = p / prev - 1
        if p is not None: prev = p
    return out
R = {t: rets(t) for t in P}
last = {t: P[t][max(P[t])] for t in H}
val = {t: H[t] * last[t] for t in H}; tot = sum(val.values()) + CASH
W = {t: val[t] / tot for t in H}; WC = CASH / tot
PROXY = {'AVGO':'SMH','CBRS':'SMH','BTC-USD':'QQQ','RKLB':'IWM','META':'QQQ','PANW':'IGV','PLTR':'IGV','SOFI':'XLF'}
def beta(t, b):
    ds = sorted(set(R[t]) & set(R[b])); ds = ds[40:]  # skip first 40 days after listing
    x = [R[b][d] for d in ds]; y = [R[t][d] for d in ds]
    mx, my = statistics.mean(x), statistics.mean(y)
    return sum((a-mx)*(c-my) for a, c in zip(x, y)) / sum((a-mx)**2 for a in x), len(ds)
B = {}
for t, b in PROXY.items():
    B[t] = beta(t, b); print(f'beta {t:8s} vs {b}: {B[t][0]:.2f} ({B[t][1]} days)')
def r_of(t, d, scale=1.0):
    """real return if available, else beta-scaled proxy (fallback QQQ if proxy missing)"""
    if d in R[t]: return R[t][d], 'real'
    b = PROXY.get(t)
    if b is None: return 0.0, 'none'
    if d in R[b]: return B[t][0] * scale * R[b][d], 'proxy'
    if d in R['QQQ']: return B[t][0] * scale * R['QQQ'][d], 'qqq'
    return 0.0, 'none'
OUT = []
def replay(start, end, scale=1.0, label=''):
    ds = [d for d in days if start <= d <= end]
    hold = dict(W); c = WC; v = 1; peak = 1; mdd = 0; trough = None; src = {}
    for d in ds[1:]:
        for t in hold:
            r, s = r_of(t, d, scale); hold[t] *= 1 + r; src.setdefault(t, set()).add(s)
        v = sum(hold.values()) + c; peak = max(peak, v)
        if v / peak - 1 < mdd: mdd = v / peak - 1; trough = d
    spy = qqq = None
    def idx_dd(b):
        vv = 1; pk = 1; m = 0
        for d in ds[1:]:
            vv *= 1 + R[b].get(d, 0); pk = max(pk, vv); m = min(m, vv / pk - 1)
        return m
    print(f'{label:24s} 组合(买入持有) MDD {mdd*100:6.1f}%  谷底 {trough}  | SPY {idx_dd("SPY")*100:6.1f}%  QQQ {idx_dd("QQQ")*100:6.1f}%')
    OUT.append({'label': label, 'start': str(start), 'end': str(end), 'mdd': round(mdd * 100, 2), 'trough': str(trough), 'spy': round(idx_dd('SPY') * 100, 2), 'qqq': round(idx_dd('QQQ') * 100, 2)})
    return mdd, {t: sorted(s) for t, s in src.items()}
D = dt.date
m08, src08 = replay(D(2007,10,1), D(2009,6,30), label='2008 金融危机')
print('   来源:', {t: s for t, s in src08.items() if s != ['real']})
m00, src00 = replay(D(2000,3,1), D(2002,12,31), label='2000-02 科网泡沫')
print('   来源:', {t: s for t, s in src00.items() if s != ['real']})
replay(D(2020,2,1), D(2020,6,30), label='2020 疫情')
replay(D(2021,11,1), D(2022,12,30), label='2022 加息熊市')
# sensitivity: proxy beta capped at 1.5 (less extreme)
def capped():
    global B
    saved = dict(B); B = {t: (min(b, 1.5), n) for t, (b, n) in saved.items()}
    replay(D(2007,10,1), D(2009,6,30), label='2008 (β 上限 1.5)')
    replay(D(2000,3,1), D(2002,12,31), label='2000-02 (β 上限 1.5)')
    B = saved
capped()
# own-worst upper bound
def own_worst(t):
    s = P[t]; pk = 0; m = 0
    for d in sorted(s): pk = max(pk, s[d]); m = min(m, s[d] / pk - 1)
    return m
print('\n每只自己历史上最深回撤（真实数据）:')
ub = 0
for t in sorted(W, key=lambda k: -W[k]):
    o = own_worst(t); ub += W[t] * o
    print(f'  {t:8s} w {W[t]*100:5.1f}%  最深 {o*100:6.1f}%')
print(f'全部同时跌到各自最深: {ub*100:.1f}%')
json.dump({
    'betas': {t: {'proxy': PROXY[t], 'beta': round(b, 3), 'days': n} for t, (b, n) in B.items()},
    'replays': OUT,
    'ownWorst': {t: {'weight': round(W[t], 4), 'mdd': round(own_worst(t) * 100, 2)} for t in sorted(W, key=lambda k: -W[k])},
    'simultaneousWorst': round(ub * 100, 2),
}, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
