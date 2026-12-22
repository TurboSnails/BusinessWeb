"""交叉核对 N8（L-093 可转债双低：资格用了事后才知道的最后交易日）。
只读行情快照 inputs.json.gz 与公告日 alt/inputs/cb-redemption-notices.json；取数、资格、净值引擎都是自己写的，不 import 旧实现、审计脚本或 alt 的代码。输出 cross-n8.json。"""
import gzip, json, os, re, sys, bisect
from datetime import date
import numpy as np
H = os.path.dirname(os.path.abspath(__file__)); RES = os.path.dirname(os.path.dirname(H))
S = json.load(gzip.open(f'{RES}/cbond-double-low-2026-11-30/inputs.json.gz', 'rt'))
NT = json.load(open(f'{os.path.dirname(H)}/alt/inputs/cb-redemption-notices.json'))['data']
END = '2026-11-27'; DATES = S['dates']; idx = dict(S['em_000832']); idx.update({d: v for d, v in S['cs_000832'] if v})
raw = {}; seen = set()
def dec(xs, k):
    o, s = [], 0
    for x in xs:
        if x is None: o.append(None)
        else: s += x; o.append(s / k)
    return o
for c, v in S['cb_daily_cols'].items():
    s, ds = 0, []
    for x in v['d']: s += x; ds.append(DATES[s])
    raw[c] = list(zip(ds, dec(v['c'], 1000), dec(v['r'], 100))); seen.update(ds)
CAL = [d for d in sorted(set(idx) & seen) if '2017-06-01' <= d <= END]; POS = {d: i for i, d in enumerate(CAL)}; T = len(CAL)
INFO = {x['SECURITY_CODE']: x for x in S['cb_list']}; sh = sorted((d, v) for d, v in S['shibor_3m'] if v is not None); sd = [d for d, _ in sh]
def shib(d): i = bisect.bisect_right(sd, d) - 1; return sh[max(i, 0)][1] / 100
CASHF = [1.0] + [1 + shib(CAL[i - 1]) / 252 for i in range(1, T)]
SUC = {'128100': '404002', '123015': '404001', '128085': '404003', '110072': '404004', '123099': '404005'}
B = {}
for c, rows in raw.items():
    x = INFO.get(c)
    if c.startswith('404') or not x or not x.get('LISTING_DATE'): continue
    ld = x['LISTING_DATE'][:10]; rows = [r for r in rows if r[0] >= ld and r[1] is not None]
    if not rows: continue
    last = rows[0][0]
    for a, b in zip(rows, rows[1:]):
        if b[1] != a[1]: last = b[0]
    px = [None] * T; pr = [None] * T; live = {}
    for d, p, r in rows:
        if d in POS and d <= last: live[POS[d]] = (p, r)
    if not live: continue
    f = min(live); L = max(i for i in live); cur = None
    for i in range(f, L + 1):
        if i in live: cur = live[i][0]; pr[i] = live[i][1]
        px[i] = cur
    rates = [float(a) for a in re.findall(r'(\d+(?:\.\d+)?)\s*%', x.get('INTEREST_RATE_EXPLAIN') or '')]; vd = x.get('VALUE_DATE'); cp = {}; mat = None
    if vd and rates:
        y, m, dd = map(int, vd[:10].split('-')); n = round((date.fromisoformat(x['EXPIRE_DATE'][:10]) - date(y, m, dd)).days / 365.25) if x.get('EXPIRE_DATE') else len(rates)
        mat = f'{y + len(rates)}-{m:02d}-{min(dd, 28):02d}'
        if len(rates) >= n > 0:
            for k in range(1, n):
                j = bisect.bisect_left(CAL, f'{y + k}-{m:02d}-{28 if (m, dd) == (2, 29) else dd:02d}')
                if f < j <= L: cp[j] = cp.get(j, 0) + rates[k - 1]
    end = 1.0
    if c in SUC:
        q = [r for r in raw.get(SUC[c], []) if r[1] is not None and r[0] >= (INFO.get(SUC[c], {}).get('LISTING_DATE') or '')[:10]]
        if q: end = q[0][1] / px[L]
    nt = NT.get(c) or [None, None, None]
    B[c] = dict(px=px, pr=pr, f=f, L=L, alive=L >= T - 6, cp=cp, end=end, notice=nt[0], record=nt[1], reason=nt[2], mat=mat, name=x['SECURITY_NAME_ABBR'], delist=(x.get('DELIST_DATE') or '')[:10] or None, reg=bisect.bisect_left(CAL, ld))
def fac(b, i):          # 第 i−1 日收盘到第 i 日收盘
    if i <= b['L']: return (b['px'][i] + b['cp'].get(i, 0)) / b['px'][i - 1]
    if b['alive']: return 1.0
    return CASHF[i] * (b['end'] if i == b['L'] + 1 else 1.0)
ME = [i for i in range(T - 1) if CAL[i][:7] != CAL[i + 1][:7] and '2017-12' <= CAL[i][:7] <= '2026-10']
def tdays(i, d): return bisect.bisect_right(CAL, d) - 1 - i if d <= END else 10 ** 6   # 从 T 日到日期 d 还有几个交易日
def known_last(b, i):
    """第 i 日收盘后已经公开的最后交易日：已公告的赎回（2022-08 起登记日前 3 个交易日停止交易）与发行时就知道的到期日。返回还剩的交易日数。"""
    o = 10 ** 6; t = CAL[i]
    if b['notice'] and b['notice'] <= t and b['record']: o = min(o, tdays(i, b['record']) - (3 if b['record'] >= '2022-08-01' else 0))
    if b['mat'] and b['mat'] <= '2026-12-31': o = min(o, tdays(i, b['mat']) - 3)
    return o
def ok(b, i, mode):
    if not (b['reg'] <= i and b['f'] <= i <= b['L']) or b['pr'][i] is None: return False
    if i - b['f'] >= 5 and len({b['px'][k] for k in range(i - 5, i + 1)}) == 1: return False
    if mode.startswith('post'): return b['alive'] or b['L'] - i >= int(mode[4:])
    if not b['alive'] and b['L'] < i + 1: return False                                   # 成交日已停止交易，买不到
    if mode == 'known': return known_last(b, i) >= 10
    if mode == 'announced': return known_last(b, i) >= 10 and not (b['notice'] and b['notice'] <= CAL[i] and b['reason'] == '4')
    if mode == 'none': return True
def pick(i, mode, n=20):
    return [c for _, c in sorted((round(b['px'][i] + b['pr'][i], 9), c) for c, b in B.items() if ok(b, i, mode))[:n]]
def run(P, k=.0015):
    w = {}; nav = 1.0; out = [(CAL[ME[0] + 1], 1.0)]; e0 = ME[0] + 1; J = {i + 1: p for i, p in zip(ME, P)}; cash = 0.0
    for i in range(e0, T):
        if i > e0:
            w = {c: v * fac(B[c], i) for c, v in w.items()}; cash *= CASHF[i]
        V = sum(w.values()) + cash if i > e0 else 1.0
        if i in J:
            live = {c: v for c, v in w.items() if B[c]['alive'] or i <= B[c]['L']}; new = {c: V / len(J[i]) for c in J[i]}
            to = sum(abs(new.get(c, 0) - live.get(c, 0)) for c in set(new) | set(live)); V2 = V - k * to; w = {c: v * V2 / V for c, v in new.items()}; cash = 0.0; V = V2
        out.append((CAL[i], V)) if i > e0 else out.__setitem__(0, (CAL[i], V))
    return out
def st(o, base1=True):
    v = np.array([1.0] + [x for _, x in o]) if base1 else np.array([x for _, x in o]); y = (date.fromisoformat(o[-1][0]) - date.fromisoformat(o[0][0])).days / 365.25
    return 100 * (v[-1] ** (1 / y) - 1), 100 * float((v / np.maximum.accumulate(v) - 1).min())
if __name__ == '__main__':
    e0 = ME[0] + 1; h = [(CAL[i], idx[CAL[i]] / idx[CAL[e0]]) for i in range(e0, T)]; hb = st(h); R = {'指数 000832': hb}; print('指数 %.2f / %.2f' % hb)
    PK = {m: [pick(i, m) for i in ME] for m in ('post10', 'post5', 'post1', 'none', 'known', 'announced')}
    for m, nm in (('post10', '旧规则：事后最后交易日 ≥ 10 天'), ('post5', '事后 ≥ 5 天'), ('post1', '事后 ≥ 1 天（审计的上限）'), ('none', '完全不设限，只要次日还在交易'), ('known', '只用当时已公告的最后交易日 ≥ 10 天'), ('announced', '同上，并剔除所有已公告强赎的')):
        a = st(run(PK[m])); b = st(run(PK[m], .003)); new = [(CAL[i], B[c]['name'], round(B[c]['px'][i], 1), B[c]['L'] - i, B[c]['notice'], B[c]['record'], B[c]['reason']) for i, p, o in zip(ME, PK[m], PK['post10']) for c in p if c not in o]
        far = [x for x in new if x[3] < 10]; R[nm] = {'cagr': a[0], 'mdd': a[1], 'd_cagr': a[0] - hb[0], 'd_mdd': abs(a[1]) - abs(hb[1]), 'cost2x': b, 'new_vs_old': len(new), 'short_dated': far}
        print(f"{nm}: {a[0]:.2f} / {a[1]:.2f}，对指数 {a[0]-hb[0]:+.2f} / {abs(a[1])-abs(hb[1]):+.2f}；成本翻倍 {b[0]:.2f} / {b[1]:.2f}；比旧名单多 {len(new)}，其中剩余不足 10 天 {len(far)}"); print('   ', far[:14])
    # 剩余不足 10 天的券：公告得早还是晚
    lag = [(CAL[i], c, B[c]['reason'], B[c]['L'] - i) for i in ME for c in B if ok(B[c], i, 'none') and not B[c]['alive'] and B[c]['L'] - i < 10]; kn = sum(known_last(B[c], i) < 10 for i in ME for c in B if ok(B[c], i, 'none') and not B[c]['alive'] and B[c]['L'] - i < 10)
    print('月末仍可买、剩余不足 10 天的券次', len(lag), '其中当时已公告', kn); R['剩余不足10天的券次'] = [len(lag), kn]
    unk = [(CAL[i], B[c]['name'], B[c]['reason'], B[c]['L'] - i, B[c]['notice'], B[c]['record'], CAL[B[c]['L']]) for i in ME for c in B if ok(B[c], i, 'none') and not B[c]['alive'] and B[c]['L'] - i < 10 and known_last(B[c], i) >= 10]; print('当时未公告：', len(unk)); [print('   ', u) for u in unk[:40]]; R['当时未公告明细'] = unk
    json.dump(R, open(f'{H}/cross-n8.json', 'w'), ensure_ascii=False, indent=1)
