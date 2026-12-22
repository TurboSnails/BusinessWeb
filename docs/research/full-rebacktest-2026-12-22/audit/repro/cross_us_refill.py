"""质询：R2 / R1 的回补。① 只平移信号 S 的 p；② 更严的安慰剂：只在「档位没满仓且站上均线」的月份里平移（加仓总月数不变、趋势条件都满足）；③ 去掉最大的两段；④ 不要 S、只看均线。月度复利，净值与逐日引擎一致。只读。"""
import sys; from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent)); from cross_us_core import *
def grid(a, z, mf):
    ms = pd.period_range(a, z, freq='M'); e = D.searchsorted(pd.Timestamp({'2026-05': '2026-05-29', '2026-11': '2026-11-30'}[z]), side='right') - 1; ix = [FIRST[m] for m in ms] + [e]; X = np.column_stack([SP, np.nan_to_num(MF), CASH]); C = np.vstack([np.cumsum(np.log1p(X), 0)]); G = np.exp(C[ix[1:]] - C[ix[:-1]])
    w = np.array([TIER[m - 1] for m in ms]); T = np.array([bool(TR[m - 1]) for m in ms]); r = np.array([refill(m) for m in ms]); yrs = (D[e] - D[ix[0]]).days / 365.25
    def cg(eqw):                                      # eqw: K×n 股票仓位
        q = np.atleast_2d(eqw).astype(float); s = np.minimum(.15, 1 - q) if mf else 0 * q; W = np.stack([q, s, 1 - q - s], 2); v = np.ones(len(q)); dr = None
        for i in range(len(ms)):
            if dr is not None: v *= 1 - .0005 * np.abs(W[:, i] - dr).sum(1)
            x = W[:, i] * G[i]; t = x.sum(1); v *= t; dr = x / t[:, None]
        return 100 * (v ** (1 / yrs) - 1)
    return ms, w, T, r, cg, 100 * (np.exp((C[e, 0] - C[ix[0], 0]) / yrs) - 1)
def go(name, a, z, mf):
    ms, w, T, r, cg, H = grid(a, z, mf); f = lambda m: np.where(m, 1., w); b, x = cg(w)[0], cg(f(r))[0]; print(f'{name}: 不回补 {b:.2f} 回补 {x:.2f} 增量 {x-b:+.2f} 标普 {H:.2f}；回补月 {r.sum()}，其中档位本来就满仓 {(r & (w == 1)).sum()}')
    per = pd.period_range(P(a) - 6, P(z) - 1, freq='M'); S = SIG.reindex(per).fillna(False).values; n = len(S); K = np.arange(1, n); M_ = []
    pos = {p: i for i, p in enumerate(per)}; look = np.array([[pos[m - k] for k in range(1, 7)] for m in ms])
    R = np.stack([np.roll(S, k)[look].any(1) & T for k in K]); c = cg(np.where(R, 1., w)); far = (K >= 12) & (K <= n - 12); p = lambda q: (1 + (q >= x - 1e-9).sum()) / (1 + len(q))
    add = lambda m: (np.where(m, 1., w) - w).mean(-1); print(f'  ① 只平移 S：p {p(c):.4f}（{len(c)} 次），错开 ≥ 12 个月 p {p(c[far]):.4f}；但平移后平均加仓只有 {100*add(R).mean():.1f} 个百分点，真实是 {100*add(r):.1f}')
    el = np.flatnonzero(T & (w < 1)); s = r[el]; Q = np.zeros((len(el) - 1, len(ms)), bool)
    for k in range(1, len(el)): Q[k - 1, el] = np.roll(s, k)
    c2 = cg(np.where(Q, 1., w)); print(f'  ② 只在 {len(el)} 个「没满仓且站上均线」的月里平移：p {p(c2):.4f}，安慰剂增量中位 {np.median(c2)-b:+.2f}、90% 分位 {np.quantile(c2,.9)-b:+.2f}；平均加仓 {100*add(Q).mean():.1f}')
    ep = np.split(np.flatnonzero(r), np.flatnonzero(np.diff(np.flatnonzero(r)) > 1) + 1); ga = []
    for e in ep: m = np.zeros(len(ms), bool); m[e] = 1; ga.append(cg(f(m))[0] - b)
    o = np.argsort(ga)[::-1]; print('  ③ 各段单独的年化增量', [(str(ms[ep[i][0]]), round(ga[i], 2)) for i in o[:4]], f'… 共 {len(ep)} 段，为正 {sum(x > 0 for x in ga)}')
    for k in (1, 2, 3): m = r.copy(); [m.__setitem__(ep[i], False) for i in o[:k]]; y = cg(f(m))[0]; print(f'     去掉最大 {k} 段：增量 {y-b:+.2f}，对标普 {y-H:+.2f}')
    y = cg(f(T))[0]; print(f'  ④ 不要 S，站上均线就满仓：{y:.2f}，增量 {y-b:+.2f}')
    s_ = run(a, '2026-05-29' if z == '2026-05' else '2026-11-30', pair(lambda t: 1. if TR[t - 1] else TIER[t - 1]) if mf else (lambda t: [1. if TR[t - 1] else TIER[t - 1]]), [SP, MF] if mf else [SP], [.0005] * (1 + mf), .0005); q = st(s_); B = st(bench(s_)); print(f'     按日 {q[0]:.2f}/{q[1]:.2f} 对标普 {q[0]-B[0]:+.2f}/{abs(q[1])-abs(B[1]):+.2f}')
go('R2', '1987-01', '2026-05', True); go('R1（1987 起）', '1987-01', '2026-05', False); go('R1（1973 起）', '1973-02', '2026-11', False)
