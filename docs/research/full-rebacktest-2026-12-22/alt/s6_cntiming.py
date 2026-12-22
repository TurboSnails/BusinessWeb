import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-135 C1 RSRS、C2 52 周高点。主口径：C1 收盘信号次日开盘成交；C2 月末信号次日收盘成交；人民币现金 1.5%。"""
from lib import *
I = RES + 'cn-timing-frontier-2026-12-06/inputs/'
q = pd.DataFrame(json.load(open(I + 'sina-000300.json'))).set_index('day').astype(float)
q = q[(q.index >= '2005-01-04') & (q.index <= END)]; days = q.index
H3 = pd.Series({r[0]: r[1] for r in json.load(open(I + 'csindex-H00300.json'))['rows']}); miss = int(H3.reindex(days).isna().sum()); tr = H3.reindex(days).ffill()
R = tr.pct_change().fillna(0).values; intr = (q.close / q.open - 1).values; over = (1 + R) / (1 + intr) - 1
ndays = np.r_[0, np.diff(pd.DatetimeIndex(days).values).astype('timedelta64[D]').astype(int)]
cr = json.load(open(I + 'cash-rates.json'))['oneYearDeposit']; dep = pd.Series({a: b for a, b in cr}); dep = dep.reindex(sorted(set(dep.index) | set(days))).ffill().reindex(days).values
c15 = 1.015 ** (ndays / 365.25) - 1; crule = np.r_[0, dep[:-1]] / 100 * ndays / 365
def rsrs(N=18, M=600, th=.7):
    h, l = q.high.values, q.low.values; T = len(h); be = np.full(T, np.nan); r2 = be.copy()
    for t in range(N - 1, T):
        x, y = l[t - N + 1:t + 1], h[t - N + 1:t + 1]; dx, dy = x - x.mean(), y - y.mean(); sxx, sxy, syy = dx @ dx, dx @ dy, dy @ dy
        be[t] = sxy / sxx; r2[t] = sxy ** 2 / (sxx * syy) if syy > 0 else 0
    s = np.zeros(T); st = 0.0; score = np.full(T, np.nan)
    for t in range(T):
        w = be[max(0, t - M + 1):t + 1]
        if np.isfinite(w).sum() >= M:
            z = (be[t] - w.mean()) / w.std(ddof=1) * r2[t]; score[t] = z; st = 1.0 if z > th else 0.0 if z < -th else st
        s[t] = st
    return s, score
def liyu(c):
    cl = q.close.values; mon = pd.DatetimeIndex(days).to_period('M'); e = np.flatnonzero(np.r_[mon[1:] != mon[:-1], days[-1] == END]); e = e[e >= 249]
    e = np.array([i for i in e]); x = np.array([[1, cl[i] / cl[i - 249:i + 1].max(), cl[i] / cl[:i + 1].max()] for i in e])
    cum = np.cumprod(1 + c); y = np.array([tr.iloc[b] / tr.iloc[a] - 1 - (cum[b] / cum[a] - 1) for a, b in zip(e[:-1], e[1:])]); sig = {}
    for m in range(len(e)):
        if days[e[m]] < '2007-12-01': continue
        X, Y = x[:m], y[:m]; b = np.linalg.lstsq(X, Y, rcond=None)[0]; p = x[m] @ b
        b1bad, b2bad = b[1] < 0, b[2] > 0
        if b1bad and b2bad: p = Y.mean()
        elif b1bad:
            g = np.linalg.lstsq(X[:, [0, 2]], Y, rcond=None)[0]; p = x[m, [0, 2]] @ g if g[1] <= 0 else Y.mean()
        elif b2bad:
            g = np.linalg.lstsq(X[:, [0, 1]], Y, rcond=None)[0]; p = x[m, [0, 1]] @ g if g[1] >= 0 else Y.mean()
        sig[e[m]] = float(p > 0)
    return sig
i0 = list(days).index('2008-01-02')
def close_exec(s, lag, cost, c, fill=0.0):
    """s[t] 为 t 日收盘信号；第 d 日收益用 s[d-1-lag]（lag=1 = 次日收盘成交）。返回 [i0..] 净收益、换手、权重。"""
    w = np.array([s[d - 1 - lag] for d in range(i0, len(days))]); prev = s[i0 - 2 - lag]; o, t = timing_path(w, R[i0:], c[i0:], cost, w_prev=prev); return o, t, w
def open_exec(s, lag, cost, c):
    """t 日收盘信号，t+1+lag 日开盘成交：隔夜用旧仓、日内用新仓；现金利息按整日计在隔夜段。"""
    out = []; tt = []; w = []
    for d in range(i0, len(days)):
        a, b = s[d - 2 - lag], s[d - 1 - lag]; k = abs(b - a)
        out.append((1 + a * over[d] + (1 - a) * c[d]) * (1 - cost * k) * (1 + b * intr[d]) - 1); tt.append(k); w.append(b)
    return np.array(out), np.array(tt), np.array(w)
def make(id, nm, s, ex_fn, delay_s, delay_lag, extra, note):
    c = c15; D = list(days[i0 - 1:]); b = R[i0:]; o, t, w = ex_fn(s, 0 if ex_fn is open_exec else 1, .001, c); o2 = ex_fn(s, 0 if ex_fn is open_exec else 1, .002, c)[0]
    dl = ex_fn(delay_s, delay_lag, .001, c)[0]; yrs = years(D[0], D[-1]); H = stats(D, b, c[i0:]); f = lambda z: (lambda j: j['d_cagr'] - j['d_mdd'])(judge(z, H)); s0 = f(stats(D, o, c[i0:])); n = len(w)
    # 平移每日持仓（收盘成交近似，两边同法比较）
    b0 = f(stats(D, timing_path(w, b, c[i0:], .001, w[0])[0], c[i0:])); ks = np.random.default_rng(20261222).choice(np.arange(1, n), 2000, replace=False)
    p = (1 + sum(f(stats(D, timing_path(np.roll(w, int(k)), b, c[i0:], .001, 0)[0], c[i0:])) >= b0 - 1e-12 for k in ks)) / 2001
    z0 = np.zeros(len(b)); lag = 1; ru = close_exec(s, 1, .001, crule); zc = ex_fn(s, 0 if ex_fn is open_exec else 1, .001, np.zeros(len(days)))[0]
    aw = w.mean(); K = aw * b + (1 - aw) * crule[i0:]
    ex = dict(rule_close_exec_deposit_cash=stats(D, ru[0], crule[i0:]), rule_H=stats(D, b, crule[i0:]), rule_K=stats(D, K, crule[i0:]), zero_cash=stats(D, zc, z0), switches=int((t > 0).sum()), missing_H00300=miss,
              rule_halves=[seg(D, ru[0], b, crule[i0:], None, '2017-06-30'), seg(D, ru[0], b, crule[i0:], '2017-06-30', None)], **extra)
    r = report(id, nm, D, o, b, c[i0:], '沪深300全收益 H00300', weight=w, cost2x=o2, delay=dl, placebo=p, turnover=float(t.sum() / yrs), extra=ex, half='2017-06-30', notes=note)
    print({k: v for k, v in ex.items() if k in ('rule_close_exec_deposit_cash', 'rule_K', 'zero_cash', 'switches', 'missing_H00300')}); return r
if __name__ == '__main__':
    s, sc = rsrs(); assert days[-1] == END, days[-1]
    a = make('L-135/C1', '沪深300 RSRS（18 / 600 / ±0.7）', s, open_exec, s, 1, dict(first_score=str(days[np.flatnonzero(np.isfinite(sc))[0]])), '收盘信号次日开盘成交（隔夜段用旧仓、日内段用新仓，开盘价取新浪沪深300 价格指数）；ETF 单边 0.10%；现金 1.5%/年；extra 有规则原文口径（次日收盘、一年定存）。')
    sig = liyu(crule); m = np.zeros(len(days)); ml = np.zeros(len(days)); cur = prev = 0.0
    for t in range(len(days)):
        if t in sig: prev = cur; cur = sig[t]
        m[t] = cur; ml[t] = prev
    d = make('L-135/C2', '沪深300 52 周高点锚定（Li-Yu 递归预测）', m, close_exec, ml, 1, dict(signals={days[k]: v for k, v in sig.items()}), '月末信号、次月首个交易日收盘成交；单边 0.10%；现金 1.5%/年；秩不足时最小范数解（CLARIFY-1）。delay_1 = 晚一个月。')
    save('s6', [a, d]); json.dump({days[i]: [sc[i] if sc[i] == sc[i] else None, s[i]] for i in range(len(days))}, open(OUT + 'rsrs.json', 'w'))
