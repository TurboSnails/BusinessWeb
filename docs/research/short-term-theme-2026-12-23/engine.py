"""L-159 逐笔引擎。

- t 收盘出信号 → t+1 开盘买。停牌、开盘 ≥ 涨停价买不进：不顺延，这份钱当天起留现金（收益 0）。
- 计划卖出日开盘卖；停牌、开盘 ≤ 跌停价顺延，最多 20 个交易日；仍卖不掉按最近收盘估值（stuck，不收卖出费）。
- 涨跌停价只用开盘前已知的参考价、板块制度和当日 ST 状态，不用当日收盘反推的比例。
- 费用按买卖各自日期的费率、各自日期之前 20 日成交额中位数分档的滑点，逐腿计入。
- 对照：同日、同「流通市值五分位 × 20 日涨幅五分位」全部合格股票，同样的买卖日与同样的成交限制（买不进记 0），不扣成本。
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from factorlab import store

import lib

BLOCKS, SEED, WAIT = 9999, 20261223, 20


def limit_ratio(codes, days, st: np.ndarray) -> np.ndarray:
    """主板 10%（ST 5%）；创业板 2020-08-24 起 20%；科创板 20%；北交所 30%。"""
    c = pd.Series(codes)
    out = np.where(st, 0.05, 0.10)
    out[:, c.str.startswith(("688", "689")).to_numpy()] = 0.20
    out[np.ix_(days >= "2020-08-24", c.str.startswith(("300", "301")).to_numpy())] = 0.20
    out[:, c.str.startswith(("8", "4", "92")).to_numpy()] = 0.30
    return out


class Engine:
    def __init__(self, part: str, drop_small: float = 0.3, last: str | None = None):
        P = self.P = lib.panel(part, drop_small)
        self.days, self.codes, self.col = P.days, np.asarray(P.codes), P.col
        x = store.load_panel("cn", ["ref_close", "is_st", "high"])
        get = lambda k: x[k].reindex(index=P.days, columns=P.codes)
        st = get("is_st").fillna(False).astype(bool).to_numpy()
        ref, k = get("ref_close").to_numpy(float), limit_ratio(P.codes, P.days, st)
        self.up = np.floor(ref * (1 + k) * 100 + 0.5 + 1e-6) / 100
        self.dn = np.floor(ref * (1 - k) * 100 + 0.5 + 1e-6) / 100
        traded = np.isfinite(P.open_adj) & np.isfinite(P.close_adj)
        self.o = P.open_adj
        with np.errstate(divide="ignore", invalid="ignore"):
            self.adj = P.open_adj / P.open
        self.high = get("high").to_numpy(float) * self.adj
        self.buy = traded & ~(P.open >= self.up - 0.0049)
        self.sell = traded & ~(P.open <= self.dn + 0.0049)
        self.close_ff = pd.DataFrame(P.close_adj).ffill().to_numpy()
        T, N = traded.shape
        nx = np.full((T + 1, N), T, np.int32)
        for i in range(T - 1, -1, -1):
            nx[i] = np.where(self.sell[i], i, nx[i + 1])
        self.next_sell = nx
        cut = P.last_exit if last is None else min(P.last_exit, pd.Timestamp(last))
        self.last = self.days.searchsorted(cut, side="right") - 1        # 最后一个可用交易日（含）
        r = np.array([P.costs.rates(d) for d in self.days])
        self.rb, self.rs = r[:, 0], r[:, 1]
        self.slip = P.slip.rate(P.adv)
        self.lab = np.where((P.size_q > 0) & (P.ret_q > 0) & P.elig, (P.size_q.astype(int) - 1) * 5 + P.ret_q.astype(int) - 1, -1)
        self._ctrl: dict = {}

    def pos(self, dates) -> np.ndarray:
        i = self.days.get_indexer(pd.DatetimeIndex(dates))
        assert (i >= 0).all(), "有日期不在交易日历里"
        return i

    def legs(self, t, j, plan):
        """t 信号日、j 股票、plan 计划卖出日（行号）→ gross, net, net2（滑点翻倍）, status。"""
        t, j, plan = np.broadcast_arrays(t, j, plan)
        ie = t + 1
        inside = plan + WAIT <= self.last
        p = np.where(inside, plan, 0)
        fill = self.buy[np.minimum(ie, len(self.days) - 1), j] & inside
        out = self.next_sell[p, j]
        stuck = out > p + WAIT
        x = np.where(stuck, p + WAIT, out)
        x = np.minimum(x, len(self.days) - 1)
        ie = np.minimum(ie, len(self.days) - 1)
        o_in = np.where(fill, self.o[ie, j], np.nan)
        o_out = np.where(stuck, self.close_ff[x, j], self.o[x, j])
        g = o_out / o_in - 1
        sb, ss = self.slip[ie, j], self.slip[x, j]
        net = lambda m: o_out * np.where(stuck, 1, 1 - self.rs[x] - m * ss) / (o_in * (1 + self.rb[ie] + m * sb)) - 1
        st = np.where(~inside, 3, np.where(~fill, 1, np.where(stuck, 2, 0)))
        z = lambda v: np.where(st == 1, 0.0, np.where(st == 3, np.nan, v))
        return z(g), z(net(1)), z(net(2)), st

    def control(self, t: int, hold: int) -> np.ndarray:
        """25 格对照毛收益：t+1 开盘买，t+1+hold 开盘卖。"""
        k = (int(t), int(hold))
        if k not in self._ctrl:
            j = np.where(self.lab[k[0]] >= 0)[0]
            g, _, _, st = self.legs(np.full(len(j), k[0]), j, k[0] + 1 + k[1])
            ok = np.isfinite(g)
            lb = self.lab[k[0], j[ok]]
            n = np.bincount(lb, minlength=25)
            with np.errstate(invalid="ignore", divide="ignore"):
                self._ctrl[k] = np.where(n >= 5, np.bincount(lb, weights=g[ok], minlength=25) / n, np.nan)
        return self._ctrl[k]

    def run(self, ev: pd.DataFrame, H: int | None = None, hold: np.ndarray | None = None) -> pd.DataFrame:
        """ev: code, known_date 与任意标签列。H 固定持有；或 hold 逐笔持有天数（与 ev 同序）。"""
        keep = ev["code"].isin(self.col).to_numpy()
        e = ev[keep].reset_index(drop=True).copy()
        h = np.full(len(e), H) if hold is None else np.asarray(hold)[keep]
        t, j = self.pos(e["known_date"]), e["code"].map(self.col).to_numpy(int)
        g, n1, n2, st = self.legs(t, j, t + 1 + h)
        lb = self.lab[t, j]
        c = np.array([self.control(a, b)[l] if l >= 0 and s != 3 else np.nan for a, b, l, s in zip(t, h, lb, st)])
        e["status"] = np.select([~self.P.elig[t, j], st == 3, ~np.isfinite(c), st == 1, st == 2], ["ineligible", "past", "no_ctrl", "no_fill", "stuck"], "ok")
        e["hold"], e["gross"], e["net"], e["net2"], e["ctrl"] = h, g, n1, n2, c
        return finish(e)


def finish(e: pd.DataFrame) -> pd.DataFrame:
    e["ex"], e["ex2"], e["ex_gross"] = e["net"] - e["ctrl"], e["net2"] - e["ctrl"], e["gross"] - e["ctrl"]
    return e


USED = ["ok", "stuck", "no_fill"]


def boot(x: pd.Series, w: pd.Series, cal: pd.DatetimeIndex, H: int) -> dict:
    """比率估计量 Σx/Σw（x 可含对照日的负贡献）。全日历影响值 HAC t（Bartlett 带宽 H+20）；圆形移动块重抽样（块长 H+21，截到 n）的单侧 p。"""
    lo, hi = min(x.index.min(), w.index.min()), max(x.index.max(), w.index.max())
    cal = cal[(cal >= lo) & (cal <= hi)]
    assert x.index.is_unique and w.index.is_unique and x.index.isin(cal).all() and np.isfinite(x).all()
    a, b = x.reindex(cal).fillna(0.0).to_numpy(), w.reindex(cal).fillna(0.0).to_numpy()
    n, L = len(cal), H + 21
    mu = a.sum() / b.sum()
    out = {"mean": float(mu), "n_days": int((b > 0).sum())}
    u = (a - mu * b) / b.mean()
    if n < 5 * L or np.std(u) == 0:
        return out | {"t_hac": None, "p_boot": None, "note": "日历太短或无波动，不可估"}
    B = H + 20
    s = u @ u / n + 2 * sum((1 - q / (B + 1)) * (u[q:] @ u[:-q]) / n for q in range(1, B + 1))
    out["t_hac"] = float(mu / np.sqrt(max(s, 1e-18) / n))
    rng = np.random.default_rng(SEED)
    k = n // L + 1
    tail = n - (k - 1) * L
    cs = lambda v: np.concatenate([[0.0], np.cumsum(np.concatenate([v, v[:L]]))])
    cx, cw = cs(a - mu * b), cs(b)
    st = rng.integers(0, n, (BLOCKS, k))
    ln = np.r_[np.full(k - 1, L), tail]
    num, den = (cx[st + ln] - cx[st]).sum(1), (cw[st + ln] - cw[st]).sum(1)
    ok = den > 0
    out["p_boot"] = float((1 + (num[ok] / den[ok] >= mu).sum()) / (ok.sum() + 1))
    return out


def summary(r: pd.DataFrame, cal, H: int, by: str | None = None, x=None, w=None) -> dict:
    """信号日等权（给 by 时日内先按 by 等权）。买不进的按现金计入。x / w 给出时用它们做推断（S3 的对照日贡献）。"""
    d = r[r["status"].isin(USED)]
    out = {"n_signal": int(len(r)), "status": r["status"].value_counts().to_dict(), "n": int(len(d))}
    if d["known_date"].nunique() < 10:
        return out | {"n_days": int(d["known_date"].nunique()), "note": "不足 10 个信号日"}
    cols = ["gross", "net", "ctrl", "ex", "ex2", "ex_gross", "hold"]
    m = d.groupby(["known_date"] + ([by] if by else []))[cols].mean()
    m = m.groupby("known_date").mean() if by else m
    out |= boot(m["ex"] if x is None else x, pd.Series(1.0, m.index) if w is None else w, cal, H)
    out |= {k: float(m[k].mean()) for k in cols if k != "ex"}
    f = d[d["status"] != "no_fill"]
    out["fill_rate"] = len(f) / len(d)
    out["filled_net"], out["win"] = float(f["net"].mean()), float((f["net"] > 0).mean())
    out["beat"], out["median_net"] = float((f["ex"] > 0).mean()), float(f["net"].median())
    top = f["net"] < f["net"].quantile(0.99)
    out["filled_net_ex_top1pct"] = float(f.loc[top, "net"].mean())
    out["before2017"], out["from2017"] = float(m.loc[m.index < "2017", "ex"].mean()), float(m.loc[m.index >= "2017", "ex"].mean())
    out["days_2seg"] = [int((m.index < "2017").sum()), int((m.index >= "2017").sum())]
    out["by_year"] = {int(y): round(float(v), 4) for y, v in m["ex"].groupby(m.index.year).mean().items()}
    return out
