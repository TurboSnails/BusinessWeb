"""转债数据层与持仓引擎（独立编写）。"""
import gzip, re
from lib import *
CB = RES + 'cbond-double-low-2026-11-30/inputs.json.gz'


def undelta(col, scale):
    out = np.full(len(col), np.nan); prev = 0
    for i, v in enumerate(col):
        if v is None: continue
        prev += v; out[i] = prev / scale
    return out


class CBData:
    def __init__(s):
        o = json.load(gzip.open(CB)); D = np.array(o['dates'], dtype=object)
        cs = {a: b for a, b in o['cs_000832']}; em = {a: b for a, b in o['em_000832']}
        rows_on = np.zeros(len(D), int)
        for v in o['cb_daily_cols'].values(): rows_on[np.cumsum(np.array(v['d'], int))] += 1
        ok = np.array([(d in cs or d in em) for d in D]) & (rows_on > 0)
        s.dates = D[ok]; pos = np.full(len(D), -1); pos[ok] = np.arange(ok.sum())
        s.idx = np.array([cs.get(d, em.get(d)) for d in s.dates], float)
        h = pd.Series({a: b for a, b in o['cs_H00300']}); s.h300 = h.reindex(s.dates).ffill().values.astype(float)
        sh = pd.Series({a: b for a, b in o['shibor_3m']}).sort_index()
        s.shibor = sh.reindex(sorted(set(sh.index) | set(s.dates))).ffill().reindex(s.dates).values.astype(float)
        s.lst = {x['SECURITY_CODE']: x for x in o['cb_list']}
        s.codes = sorted(c for c in o['cb_daily_cols']); T, B = len(s.dates), len(s.codes)
        s.raw = np.full((T, B), np.nan); s.prem = np.full((T, B), np.nan); s.cp = np.full((T, B), np.nan)
        for j, c in enumerate(s.codes):
            v = o['cb_daily_cols'][c]; i = pos[np.cumsum(np.array(v['d'], int))]; m = i >= 0
            s.raw[i[m], j] = undelta(v['c'], 1000)[m]; s.prem[i[m], j] = undelta(v['r'], 100)[m]
            s.cp[i[m], j] = undelta(v['p'], 100)[m]
        day = lambda x: x[:10] if x else None
        s.list_d = np.array([day(s.lst[c]['LISTING_DATE']) or '9999' for c in s.codes])
        s.is404 = np.array([c.startswith('404') for c in s.codes])
        for j in range(B): s.raw[s.dates < s.list_d[j], j] = np.nan
        s.fixes = []
        s.px = pd.DataFrame(s.raw).ffill().values
        s.last = np.full(B, -1); s.first = np.full(B, -1)
        for j in range(B):
            f = np.flatnonzero(np.isfinite(s.raw[:, j]))
            if not len(f): continue
            s.first[j] = f[0]; p = s.px[:, j]; ch = np.flatnonzero(p[f[0] + 1:] != p[f[0]:-1]) + f[0] + 1
            L = ch[-1] if len(ch) else f[0]
            # 异常末行：停牌多日后突然写回整 100 元且跳变 > 15%（SPEC CLARIFY-1 已指出顺丰、歌尔两例）
            if len(ch) > 1 and p[L] == 100.0 and abs(p[L] / p[L - 1] - 1) > .15:
                s.fixes.append((s.codes[j], s.dates[L], float(p[L - 1]))); s.raw[L:, j] = np.nan
                s.px[L:, j] = p[L - 1]; L = ch[-2]
            s.last[j] = L
        s.alive = s.last >= T - 5
        # 终值：信用事件券按同发行条款的 404 退债首个成交价
        s.term = np.ones(B); s.term_info = {}
        key = lambda x: (x['VALUE_DATE'], x['ACTUAL_ISSUE_SCALE'], x['CONVERT_STOCK_CODE'] and x['INTEREST_RATE_EXPLAIN'])
        q = {}
        for j, c in enumerate(s.codes):
            if s.is404[j] and s.first[j] >= 0: q[(s.lst[c]['VALUE_DATE'], s.lst[c]['ACTUAL_ISSUE_SCALE'])] = j
        for j, c in enumerate(s.codes):
            k = q.get((s.lst[c]['VALUE_DATE'], s.lst[c]['ACTUAL_ISSUE_SCALE']))
            if k is not None and not s.is404[j] and not s.alive[j]:
                p404 = s.raw[:, k]; f = np.flatnonzero(np.isfinite(p404))[0]
                s.term[j] = p404[f] / s.px[s.last[j], j]
                s.term_info[c] = (s.dates[s.last[j]], float(s.px[s.last[j], j]), s.codes[k], s.dates[f], float(p404[f]))
        s.coup = np.zeros((T, B))
        for j, c in enumerate(s.codes):
            x = s.lst[c]; rates = [float(a) for a in re.findall(r'(\d+(?:\.\d+)?)\s*[%％]', x['INTEREST_RATE_EXPLAIN'] or '')]
            if not x['VALUE_DATE']: continue
            v = pd.Timestamp(x['VALUE_DATE'])
            for k, a in enumerate(rates[:-1], 1):
                try: d = v.replace(year=v.year + k)
                except ValueError: d = v.replace(year=v.year + k, day=28)
                i = np.searchsorted(s.dates, str(d.date()))
                if i < T and s.first[j] >= 0 and s.first[j] < i <= s.last[j]: s.coup[i, j] += a
        s.ret = np.zeros((T, B))                       # 交易期内的日收益（含息）
        s.ret[1:] = np.where(np.isfinite(s.px[:-1]), (s.px[1:] + s.coup[1:]) / s.px[:-1] - 1, 0)
        s.ret = np.nan_to_num(s.ret)
        for j in range(B):
            if s.first[j] < 0: continue
            s.ret[:s.first[j] + 1, j] = 0; s.ret[s.last[j] + 1:, j] = 0
            if not s.alive[j] and s.last[j] + 1 < T: s.ret[s.last[j] + 1, j] = s.term[j] - 1
        s.coupfree = np.zeros((T, B)); s.coupfree[1:] = np.nan_to_num(s.px[1:] / s.px[:-1] - 1)
        for j in range(B):
            if s.first[j] < 0: continue
            s.coupfree[:s.first[j] + 1, j] = 0; s.coupfree[s.last[j] + 1:, j] = 0
            if not s.alive[j] and s.last[j] + 1 < T: s.coupfree[s.last[j] + 1, j] = s.term[j] - 1
        nt = json.load(open(HERE + 'inputs/cb-redemption-notices.json'))['data']
        s.notice = np.array([(nt.get(c) or [None])[0] or '9999' for c in s.codes])
        s.record = np.array([(nt.get(c) or [None, None])[1] or '9999' for c in s.codes])
        s.delist = np.array([day(s.lst[c]['DELIST_DATE']) or '9999' for c in s.codes])
        s.expire = np.array([day(s.lst[c]['EXPIRE_DATE']) or '9999' for c in s.codes])
        # EXPIRE_DATE 对已强赎券是事后摘牌日；用「起息日 + 期限」得到发行时即知的到期日
        s.mat = []
        for c in s.codes:
            x = s.lst[c]; n = len(re.findall(r'\d+(?:\.\d+)?\s*[%％]', x['INTEREST_RATE_EXPLAIN'] or ''))
            v = pd.Timestamp(x['VALUE_DATE']) if x['VALUE_DATE'] else None
            s.mat.append(str((v + pd.DateOffset(years=n)).date()) if v is not None and n >= 3 else '9999')
        s.mat = np.array(s.mat)
        # 正股不复权收盘（L-139 冻结输入），用于正股价过滤与还原转股价
        q = json.load(gzip.open(RES + 'cbond-bs-dl-forward-2026-12-06/inputs-stock-closes.json.gz'))
        assert q['dates'] == o['dates']; st = {}
        for c, (a, b) in q['stocks'].items():
            z = np.full(T, np.nan); i = pos[np.cumsum(np.array(a, int))]; v = np.cumsum(np.array(b, float)) / 100
            z[i[i >= 0]] = v[i >= 0]; st[c] = z
        s.stk = np.full((T, B), np.nan)
        for j, c in enumerate(s.codes):
            z = st.get(str(s.lst[c]['CONVERT_STOCK_CODE']))
            if z is not None: s.stk[:, j] = z
        s.stkf = pd.DataFrame(s.stk).ffill(limit=20).values
        s.cv = s.raw / (1 + s.prem / 100)
        s.cash_d = 1.015 ** (np.r_[0, np.diff(pd.DatetimeIndex(s.dates).values).astype('timedelta64[D]').astype(int)] / 365.25) - 1

    def stale(s, i, n=6):
        a = s.px[i - n + 1:i + 1]; return np.isfinite(a).all(0) & (a == a[-1]).all(0)

    def stockpx(s, i):
        a = s.stkf[i]; b = pd.DataFrame(s.cp[max(0, i - 60):i + 1]).ffill().values[-1] * s.cv[i] / 100
        return np.where(np.isfinite(a), a, b)

    def base(s, i):
        return (s.list_d <= s.dates[i]) & ~s.is404 & np.isfinite(s.raw[i]) & np.isfinite(s.prem[i]) & (s.raw[i] > 0) & ~s.stale(i)

    def elig_post(s, i):
        """原研究口径：用事后才知道的最后交易日。"""
        return s.base(i) & ((s.last - i >= 10) | s.alive)

    def elig_pit(s, i):
        """当时可得口径：只用 T 日已公告的赎回登记日、发行时即知的到期日、已在整理期的摘牌日（13 个工作日内）。"""
        T = s.dates[i]; lim = str(np.busday_offset(T, 13, roll='forward'))
        red = (s.notice <= T) & (s.record <= lim)
        return s.base(i) & ~red & ~(s.mat <= lim) & ~(s.delist <= lim)

    def month_ends(s, a='2017-12-29', z='2026-10-31'):
        m = np.array([d[:7] for d in s.dates]); e = np.flatnonzero(np.r_[m[1:] != m[:-1], False])
        return [i for i in e if a <= s.dates[i] <= z]


def doublelow(D, i, el, n=20, filt=False):
    p, r = D.raw[i], D.prem[i]; ok = el.copy()
    if filt:
        cp = D.stockpx(i); ok &= (p >= 90) & ~(cp < 2)
    k = np.flatnonzero(ok); sc = np.round(p[k] + r[k], 6)
    return k[np.lexsort((np.array(D.codes)[k], sc))][:n]


def simulate(D, picks, kappa=0.0015, ret=None, cash=None, end=None):
    """picks: [(成交日下标 e, 名单)]；等权买入，期间漂移；已到最后交易日的转现金。返回 (起点下标, 日收益, 每期单边换手, 每期费用)。"""
    ret = D.ret if ret is None else ret; cash = D.cash_d if cash is None else cash
    end = len(D.dates) - 1 if end is None else end
    e0 = picks[0][0]; out = np.zeros(end - e0 + 1); prev = {}; turn = []; nh = []
    for q, (e, name) in enumerate(picks):
        nxt = picks[q + 1][0] if q + 1 < len(picks) else end
        w = {int(j): 1 / len(name) for j in name} if len(name) else {}
        live_prev = {j: v for j, v in prev.items() if D.alive[j] or e <= D.last[j]}   # 其余已是现金
        t = sum(abs(w.get(j, 0) - live_prev.get(j, 0)) for j in set(w) | set(live_prev)); turn.append(t); nh.append(len(w))
        out[e - e0] = (1 + out[e - e0]) * (1 - kappa * t) - 1
        if not w:
            out[e - e0 + 1:nxt - e0 + 1] = cash[e + 1:nxt + 1]; prev = {}; continue
        js = np.array(list(w)); R = ret[e + 1:nxt + 1][:, js].copy()
        dead = np.arange(e + 1, nxt + 1)[:, None] > (D.last[js] + 1)[None]
        dead &= ~D.alive[js][None]; R = np.where(dead, cash[e + 1:nxt + 1, None], R)
        G = np.cumprod(1 + R, 0) * np.array([w[int(j)] for j in js]); V = np.r_[1.0, G.sum(1)]
        out[e - e0 + 1:nxt - e0 + 1] = V[1:] / V[:-1] - 1
        prev = {int(j): float(g / V[-1]) for j, g in zip(js, G[-1])} if len(G) else w
    return e0, out, np.array(turn), np.array(nh)
