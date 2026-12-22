"""现组合按 L-142 同一套方法重算。用法：
  python3 scripts/rescore.py scripts/config-current.json inputs/daily_adjclose.csv outputs/rescore.json
  python3 scripts/rescore.py scripts/config-l142-check.json ../objective-rescore-2026-12-06/inputs/daily_adjclose.csv outputs/l142-check.json

算法逐条照抄 L-142 的 dd.py（真实价格回测）、stress.py（危机回放、同时最深）、purebeta.py（纯 β）、build_site.py（判定与读数表），
只把持仓、现金、指数对应关系和日期改成从配置读入；第二条命令用旧组合配置，应逐位复现 L-142 的数字。
"""
import csv, json, sys, statistics, datetime as dt

CFG = json.load(open(sys.argv[1], encoding='utf-8'))
D = dt.date.fromisoformat
ASOF, END = D(CFG['asOf']), D(CFG['end'])
P = {}
with open(sys.argv[2], encoding='utf-8') as fh:
    rd = csv.reader(fh)
    hdr = next(rd)[1:]
    P = {h: {} for h in hdr}
    for row in rd:
        d = D(row[0])
        if d <= ASOF:
            for h, v in zip(hdr, row[1:]):
                if v:
                    P[h][d] = float(v)
H, CASH = CFG['holdings'], CFG['cash']
PROXY, PURE, NO_QQQ = CFG['replayProxy'], CFG['pureProxy'], set(CFG.get('noQqqFallback', []))
days = sorted(P['SPY'])


def rets(t):
    """对齐到 SPY 交易日的日收益；BTC 周末有价，取 5 天内最近一根；缺价日不产生收益，下一根自然包含整段涨跌。"""
    s, out, prev = P[t], {}, None
    for d in days:
        p, k = s.get(d), d
        if p is None and t == 'BTC-USD':
            while p is None and (d - k).days < 5:
                k -= dt.timedelta(days=1)
                p = s.get(k)
        if p is not None and prev is not None:
            out[d] = p / prev - 1
        if p is not None:
            prev = p
    return out


R = {t: rets(t) for t in P}
val = {t: H[t] * P[t][max(P[t])] for t in H}
TOT = sum(val.values()) + CASH
W = {t: v / TOT for t, v in val.items()}
WC = CASH / TOT


def beta(t, b):
    """上市满 40 个交易日后的全部共同日收益，普通最小二乘斜率。"""
    ds = sorted(set(R[t]) & set(R[b]))[40:]
    x, y = [R[b][d] for d in ds], [R[t][d] for d in ds]
    mx, my = statistics.mean(x), statistics.mean(y)
    return sum((a - mx) * (c - my) for a, c in zip(x, y)) / sum((a - mx) ** 2 for a in x), len(ds)


B = {(t, b): beta(t, b) for m in (PROXY, PURE) for t, b in m.items()}


def curve(start, end, weights, cash, ret, monthly=True):
    """按月调回（monthly）或买入不动；ret(标的, 日) 给日收益。返回年化、最大回撤、谷底、累计。"""
    ds = [d for d in days if start <= d <= end]
    hold, c, v, peak, mdd, trough, last = dict(weights), cash, 1.0, 1.0, 0.0, None, None
    for d in ds[1:]:
        m = (d.year, d.month)
        if monthly and last is not None and m != last:
            hold, c = {t: v * w for t, w in weights.items()}, v * cash
        last = m
        for t in hold:
            hold[t] *= 1 + ret(t, d)
        v = sum(hold.values()) + c
        peak = max(peak, v)
        if v / peak - 1 < mdd:
            mdd, trough = v / peak - 1, d
    yrs = (ds[-1] - ds[0]).days / 365.25
    return {'cagr': round((v ** (1 / yrs) - 1) * 100, 2), 'mdd': round(mdd * 100, 2), 'total': round((v - 1) * 100, 2), 'trough': str(trough)}


def one(t, s, e):
    return curve(s, e, {t: 1.0}, 0.0, lambda k, d: R[k].get(d, 0.0))


def real_ret(t, d):
    r = R[t].get(d)
    return r if r is not None else R[CFG['realProxy'][t]].get(d, 0.0) if t in CFG['realProxy'] else 0.0


def replay_ret(cap=None):
    def f(t, d):
        if d in R[t]:
            return R[t][d]
        b = PROXY.get(t)
        if b is None:
            return 0.0
        k = B[t, b][0] if cap is None else min(B[t, b][0], cap)
        if d in R[b]:
            return k * R[b][d]
        return 0.0 if t in NO_QQQ else k * R['QQQ'].get(d, 0.0)
    return f


def own_worst(t):
    pk = m = 0
    for d in sorted(P[t]):
        pk = max(pk, P[t][d])
        m = min(m, P[t][d] / pk - 1)
    return m


r1 = lambda x: round(x, 1)
def judge(p, b):
    dR, dD = r1(p['cagr']) - r1(b['cagr']), abs(r1(p['mdd'])) - abs(r1(b['mdd']))
    return {'dR': r1(dR), 'dD': r1(dD), 'status': 'pass' if dR > dD and dR >= -1 else 'guard' if dR > dD else 'fail'}


def block(start, ret):
    s = D(start)
    p, spy, qqq = curve(s, END, W, WC, ret), one('SPY', s, END), one('QQQ', s, END)
    short = lambda x: {k: r1(x[k]) for k in ('cagr', 'mdd')}
    return {'window': [start[:7], str(END)], 'portfolio': short(p), 'spy': short(spy), 'qqq': short(qqq), **judge(p, spy)}


CRISES = [('gfc2008', '2008 金融危机', '2007-10-01', '2009-06-30'), ('dotcom', '2000-02 科网泡沫', '2000-03-01', '2002-12-31'),
          ('covid2020', '2020 疫情', '2020-02-01', '2020-06-30'), ('hike2022', '2022 加息熊市', '2021-11-01', '2022-12-30')]
def crises(cap=None):
    out = []
    for i, label, s, e in CRISES:
        x = curve(D(s), D(e), W, WC, replay_ret(cap), monthly=False)
        out.append({'id': i, 'label': label, 'start': s, 'end': e, 'mdd': r1(x['mdd']), 'spy': r1(one('SPY', D(s), D(e))['mdd']),
                    'qqq': r1(one('QQQ', D(s), D(e))['mdd']), 'trough': x['trough'], 'raw': x['mdd'],
                    'proxied': [t for t in H if not any(D(s) < d <= D(e) for d in R[t])]})
    return out


cr = crises()
by = {c['id']: c['mdd'] for c in cr}  # 与 build_site.py 一致：先取一位小数再缩放
risky = round(1 - WC, 4)
out = {
    'asOf': CFG['asOf'], 'pricesAsOf': str(END), 'holdings': H, 'cashUsd': CASH, 'valueUsd': round(TOT, 2),
    'riskyShare': risky, 'cashWeight': round(WC, 4),
    'weights': {t: round(W[t], 4) for t in sorted(W, key=lambda k: -W[k])},
    'real': block(CFG['realStart'], real_ret),
    'pureBeta': block('2001-08-01', lambda t, d: B[t, PURE[t]][0] * R[PURE[t]].get(d, 0.0)),
    'crises': cr,
    'crisesCap15': [{'id': c['id'], 'mdd': c['mdd']} for c in crises(1.5)],
    'simultaneousWorst': r1(sum(W[t] * own_worst(t) for t in W) * 100),
    'ownWorst': {t: {'mdd': r1(own_worst(t) * 100), 'since': str(min(P[t]))} for t in sorted(W, key=lambda k: -W[k])},
    'sizing': [{'share': s, 'dd2008': r1(by['gfc2008'] * s / risky), 'dd2000': r1(by['dotcom'] * s / risky)} for s in (1.0, .9, .8, .7, .6, .5, .4, .3)],
    'betas': {f'{t}->{b}': {'beta': round(v, 3), 'days': n} for (t, b), (v, n) in B.items()},
}
if CFG.get('commonStart'):
    # 全部真实价格都齐的共同窗口：太短，只给累计，不年化、不判定
    s = D(CFG['commonStart'])
    x, y = curve(s, END, W, WC, real_ret), one('SPY', s, END)
    out['common'] = {'start': str(s), 'end': str(END), 'days': sum(s <= d <= END for d in days),
                     'portfolio': {k: x[k] for k in ('total', 'mdd')}, 'spy': {k: y[k] for k in ('total', 'mdd')}, 'status': 'insufficient'}
json.dump(out, open(sys.argv[3], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False))
