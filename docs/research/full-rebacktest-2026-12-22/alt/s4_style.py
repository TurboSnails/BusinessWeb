import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-042 R1/R2 风格轮动，三个市场，月频，只到 2023-10（锁箱段不碰）。"""
from lib import *
L = ['V+', 'V-', 'M+', 'M-', 'P+', 'P-', 'I+', 'I-', 'S+', 'S-']
def load(f):
    d = pd.read_csv(RES + f'style-rotation-2026-11-28/inputs/legs_{f}.csv'); d.columns = [c.strip() for c in d.columns]; d = d.set_index(d.columns[0]); d.index = pd.PeriodIndex(d.index.astype(str), freq='M'); return d
def weights(X, kind):
    """X: T x 10 收益；返回 W[t] = 用 t-12..t-1 的收益决定的 t 月权重。"""
    T = len(X); W = np.full((T, 10), np.nan)
    for t in range(12, T):
        w = X[t - 12:t]
        if not np.isfinite(w).all(): continue
        if kind == 'R1': k = np.argsort(-np.round(np.prod(1 + w, 0), 12), kind='stable')[:3]; W[t] = 0; W[t, k] = 1 / 3
        else:
            W[t] = 0
            for f in range(5):
                s = round(float((w[:, 2 * f] - w[:, 2 * f + 1]).sum()), 12); W[t, 2 * f:2 * f + 2] = (.2, 0) if s > 0 else (0, .2) if s < 0 else (.1, .1)
    return W
def run(W, X, cost=.001):
    cur = np.zeros(10); out = []; to = []
    for w, x in zip(W, X):
        t = np.abs(w - cur).sum(); g = (w * (1 + x)).sum(); out.append((1 - cost * t) * g - 1); to.append(t); cur = w * (1 + x) / g
    return np.array(out), np.array(to)
CONF = {'dxus': ('1991-11', '除美国外发达市场（主）'), 'em': ('1993-07', '新兴市场'), 'us': ('1964-07', '美国')}
if __name__ == '__main__':
    items = []
    for mk, (st, nm) in CONF.items():
        d = load(mk); i0 = list(d.index).index(pd.Period(st)); X = d[L].values.astype(float); rf = d['RF'].values[i0:]; mkt = d['MKT'].values[i0:]; assert str(d.index[-1]) == '2023-10'
        dates = [(d.index[i0] - 1).to_timestamp('M').normalize()] + [p.to_timestamp('M').normalize() for p in d.index[i0:]]
        b, tb = run(np.full((len(X) - i0, 10), .1), X[i0:]); b2 = run(np.full((len(X) - i0, 10), .1), X[i0:], .002)[0]
        pos = np.zeros(10); pos[::2] = .2; hp = run(np.tile(pos, (len(X) - i0, 1)), X[i0:])[0]
        for kind in ('R1', 'R2'):
            W = weights(X, kind); w = W[i0:]; s, t = run(w, X[i0:]); s2 = run(w, X[i0:], .002)[0]; lag = np.vstack([w[:1], w[:-1]]); sl = run(lag, X[i0:])[0]
            H = stats(dates, b, rf); f = lambda z: (lambda j: j['d_cagr'] - j['d_mdd'])(judge(z, H)); S = stats(dates, s, rf); s0 = f(S); n = len(w)
            sh = [stats(dates, run(np.roll(w, k, 0), X[i0:])[0], rf) for k in range(1, n)]; p = (1 + sum(f(z) >= s0 - 1e-12 for z in sh)) / n
            pS = (1 + sum(z['sharpe'] >= S['sharpe'] for z in sh)) / n; pC = (1 + sum(z['cagr'] >= S['cagr'] for z in sh)) / n
            J2 = judge(stats(dates, s2, rf), stats(dates, b2, rf))
            ex = dict(delta_sharpe_vs_ew=S['sharpe'] - H['sharpe'], placebo_p_sharpe=pS, placebo_p_cagr=pC, cost2x_both=J2, mean_leg_weight={a: float(x) for a, x in zip(L, w.mean(0))},
                      static_mean_weight=(lambda q: dict(q, **{'vs_' + k: v for k, v in judge(S, q).items()}))(stats(dates, run(np.tile(w.mean(0), (n, 1)), X[i0:])[0], rf)))
            items.append(report(f'L-042/{kind}-{mk}', f'风格轮动 {kind}（{"前 3 条腿" if kind=="R1" else "每对选边"}）· {nm}', dates, s, b, rf, '10 条风格腿等权（同成本）', freq='M', alts={'同地区市值加权市场': mkt, '一直持有五条正向腿': hp}, cost2x=s2, delay=sl, placebo=p, turnover=float(t[1:].sum() / 2 / (n / 12)), block=6, extra=ex,
                        notes='Ken French 组合月收益，回撤只有月末口径；月末信号、按组合口径同月末成交（原规则），单边 0.10%%；平移 %d 种。组合本身含微小盘、不可直接买。2023-11 起锁箱未读。' % (n - 1)))
            print({k: (v if not isinstance(v, dict) else {a: (round(x, 3) if isinstance(x, float) else x) for a, x in v.items()}) for k, v in ex.items()}); a = items[-1]['alt_benchmarks']; print([(q['name'], round(q['cagr'], 4), round(q['mdd'], 3), q['vs_pass']) for q in a], items[-1]['crisis'])
    save('s4', items)
