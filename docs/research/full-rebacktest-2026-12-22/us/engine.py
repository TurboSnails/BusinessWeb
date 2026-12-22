"""净值引擎：收盘成交、持有期漂移、按漂移后实际交易额收费。一段 = 两次调仓之间。"""
import numpy as np, pandas as pd

class Book:
    """R: T×N 日收益（第 i 行 = i−1 收盘 → i 收盘）；cash: T；ex: 调仓日序号（收盘成交，升序）；end: 终点序号。
    rate: N 维单边费率；cash_rate: 现金一侧费率（规则写明现金也计费时用）。首次建仓不收费。"""
    def __init__(self, dates, R, cash, ex, end, rate, cash_rate=0.0):
        self.dates = pd.DatetimeIndex(dates); self.ex = np.asarray(ex); self.end = end
        X = np.column_stack([R, cash]); assert np.isfinite(X[self.ex[0] + 1:end + 1]).all()
        self.rate = np.r_[np.broadcast_to(rate, R.shape[1]), cash_rate].astype(float)
        a = self.ex[0]; self.a = a; T = end - a
        L = np.log1p(X[a + 1:end + 1]); C = np.vstack([np.zeros(X.shape[1]), np.cumsum(L, 0)])      # C[j] = a+j 收盘的对数指数
        s = self.ex - a; self.s = s; self.seg = np.searchsorted(s, np.arange(1, T + 1), side='left') - 1  # 第 j 天属于哪一段（调仓日当天仍归旧段）
        self.G = np.exp(C[1:] - C[s[self.seg]])                      # 段内各资产增长
        e = np.r_[s[1:], T]; self.Gend = np.exp(C[e] - C[s])         # 段末增长
        self.T = T; self.K = len(s)
        self.cx = cash[a + 1:end + 1]

    def run(self, W, mult=1.0):
        W = np.asarray(W, float); W = W[:, None] if W.ndim == 1 else W
        W = np.column_stack([W, 1 - W.sum(1)]); assert (W[:, -1] > -1e-9).all() and len(W) == self.K
        g = (W * self.Gend).sum(1); drift = W * self.Gend / g[:, None]
        tr = np.abs(W[1:] - drift[:-1]); cost = np.r_[0, (tr * self.rate).sum(1) * mult]
        V0 = np.cumprod(np.r_[1, g[:-1]]) * np.cumprod(1 - cost)     # 每段起点（扣费后）净值
        nav = V0[self.seg] * np.einsum('ij,ij->i', W[self.seg], self.G)
        k = self.s[1:]; nav[k - 1] *= 1 - cost[1:]                    # 调仓日收盘净值记扣费后
        self.turn = tr.sum() / 2                             # 单边换手（含现金腿，合计的一半）
        dayw = 1 - (W[self.seg] * self.G)[:, -1] / (W[self.seg] * self.G).sum(1)
        self.exposure = dayw; self.traded = tr
        return np.r_[1.0, nav]

    @property
    def index(self): return self.dates[self.a:self.end + 1]

def mdd(nav): return float((nav / np.maximum.accumulate(nav, axis=-1) - 1).min())

def stats(nav, dates, cash=None):
    nav = np.asarray(nav); d = pd.DatetimeIndex(dates); yrs = (d[-1] - d[0]).days / 365.25
    r = nav[1:] / nav[:-1] - 1; ppy = len(r) / yrs
    m = pd.Series(nav, d).groupby(d.to_period('M')).last().to_numpy(); m = np.r_[nav[0], m]
    x = r - (cash if cash is not None else 0)
    return dict(cagr=float((nav[-1] / nav[0]) ** (1 / yrs) - 1), mdd=mdd(nav), mdd_monthly=mdd(m),
                vol=float(r.std(ddof=1) * ppy ** .5), sharpe=float(x.mean() / r.std(ddof=1) * ppy ** .5))

def judge(s, b):
    dc = s['cagr'] - b['cagr']; dm = abs(s['mdd']) - abs(b['mdd'])
    return dict(d_cagr=dc, d_mdd=dm, **{'pass': bool(dc > dm and dc >= -.01)})

def boot(rs, rb, ppy, block=126, n=2000, seed=20261222):
    """配对循环块自助：同一组块位置同时用于策略与基准；返回两条判定都满足的比例。"""
    rng = np.random.default_rng(seed); T = len(rs); k = -(-T // block); ok = 0; ls, lb = np.log1p(rs), np.log1p(rb)
    ls, lb = np.r_[ls, ls[:block]], np.r_[lb, lb[:block]]; off = np.arange(block); B = 100; dc_all = []
    for _ in range(0, n, B):
        st = rng.integers(0, T, (B, k)); ix = (st[..., None] + off).reshape(B, -1)[:, :T]
        a = np.cumsum(ls[ix], 1); b = np.cumsum(lb[ix], 1); y = T / ppy
        dc = np.exp(a[:, -1] / y) - np.exp(b[:, -1] / y)
        md = lambda z: -np.expm1((z - np.maximum(np.maximum.accumulate(z, 1), 0)).min(1))
        dm = md(a) - md(b); ok += ((dc > dm) & (dc >= -.01)).sum(); dc_all.append(dc)
    return float(ok / n), [float(q) for q in np.quantile(np.concatenate(dc_all), [.05, .5, .95])]
