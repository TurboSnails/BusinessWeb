"""新对照：同一天、同涨跌幅制度里，特征最像的 20 只，再用当天截面回归扣掉剩余的特征差。接在 L-159 engine.Engine 上。

    N = NNControl(E)
    c = N.control(t, j, hold)          # t 信号日行号、j 股票列号、hold 持有天数（可逐笔不同，也可一个数）
    e["ctrl"] = c["ctrl"]              # 对照毛收益：t+1 开盘买、t+1+hold 开盘卖，买卖限制与引擎一致，不扣成本

- 主特征（全部 t 日收盘可知）：对数流通市值、1 / 5 / 20 日涨幅、20 日换手（截至 t−1 的 20 日成交额中位数 ÷ 流通市值，取对数）。
- 候选股 = 引擎当天合格池（P.elig），剔除同一天的其他信号股。买不进的候选记 0，与引擎对信号股的处理相同。
- 特征当天标准化：减均值、除标准差、截到 ±6。距离 = 标准化后的平方和。
- 对照 = 最近 k 只的平均收益 + β·(信号股特征 − 这 k 只的平均特征)。β 来自当天候选股收益对特征（四种形状，见 _basis）的最小二乘。
- 残余误差：注入九种已知效应时，假优势多在 ±0.13 个百分点内，阶梯形效应最大到 0.21（该开 gap 而没开时更大）。所以净差小于 0.25 个百分点的，不能当作有效。
- gap=True：买入条件用到 t+1 开盘价（如「低开才买」）时必开。把开盘涨跌幅当作第六个特征，信号股和候选股同样取：都在开盘时已知、都按开盘价成交。
- cand：T×N 布尔表，只限定「谁能当近邻」，用来做「拆掉关键条件」的第二对照。例：T1 用 cand = 当天没涨停 且 次日同样低开 ≥2%，gap=True。
- fit：T×N 布尔表，限定「拿谁估回归」；不给就用当天同制度的全部合格股。第二对照要把被拆掉的条件也从回归里拿走，如 T1 用 fit = 当天没涨停。
- 近邻少时：n 只候选取 clip(n // 2, 10, 20) 只，即 ≥40 只取 20、20–39 只取一半、10–19 只取 10；不足 10 只不给对照。
- 回归样本少时：≥100 只用四种形状；30–99 只只用直线；不足 30 只不修正，对照就是近邻平均。
- feats：可以删特征。要检验的正是某个特征时（如超跌），必须删掉它，否则会把要测的东西减没。
- 结果对收益是线性的，所以 weights() 先算权重，测试时可以一次换几百套打乱的收益。
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import engine

FEATS = ("size", "r1", "r5", "r20", "tov")


class NNControl:
    def __init__(self, E: engine.Engine, k: int = 20, min_near: int = 10, clip: float = 6.0):
        self.E, self.k, self.min_near, self.clip = E, k, min_near, clip
        P, c = E.P, E.close_ff
        self.T, self.N = c.shape

        def ret(n):
            out = np.full(c.shape, np.nan)
            out[n:] = c[n:] / c[:-n] - 1
            return out

        with np.errstate(divide="ignore", invalid="ignore"):
            size = np.log(P.mcap)
            tov = np.log(P.adv / P.mcap)                       # P.adv 已滞后一天
        self.X = {"size": size, "r1": ret(1), "r5": ret(5), "r20": ret(20), "tov": tov}
        self.band = np.round(engine.limit_ratio(E.codes, E.days, np.zeros(c.shape, bool)) * 100).astype(np.int8)

    def gap(self, t: int) -> np.ndarray:
        """t+1 开盘相对 t 收盘；买入时刻可知。"""
        with np.errstate(divide="ignore", invalid="ignore"):
            return self.E.o[t + 1] / self.E.close_ff[t] - 1

    @staticmethod
    def _basis(z):
        """回归用的函数形状：直线、平方、带符号平方（越极端越强）、tanh（很快饱和）。形状是在合成效应上选的，没看过真实收益。"""
        return np.c_[z, z * z, z * np.abs(z), np.tanh(1.5 * z)]

    def _day(self, t: int, ev: np.ndarray, feats, gap: bool, cand, fit):
        """当天每只信号股的权重。→ [(信号位置, 用到的列号, 权重矩阵, 只取近邻的权重, 近邻平均距离, 可当近邻的只数)]，按涨跌幅制度分组。"""
        cols = [self.X[f][t] for f in feats] + ([self.gap(t)] if gap else [])
        X = np.stack(cols, 1)
        good = np.isfinite(X).all(1)
        pool = self.E.P.elig[t] & good
        pool[ev] = False
        near_ok = pool if cand is None else pool & cand[t]
        fit_ok = pool if fit is None else pool & fit[t]
        out = []
        for b in np.unique(self.band[t, ev]):
            at = np.where((self.band[t, ev] == b) & good[ev])[0]
            same = self.band[t] == b
            c = np.where((near_ok | fit_ok) & same)[0]         # 近邻和回归样本的并集
            q, f = np.flatnonzero(near_ok[c]), np.flatnonzero(fit_ok[c])
            if len(at) == 0 or len(q) < self.min_near:
                continue
            k = int(np.clip(len(q) // 2, self.min_near, self.k))
            ref = c[f] if len(f) >= 30 else c
            m, s = X[ref].mean(0), X[ref].std(0)
            s = np.where(s > 0, s, 1.0)
            z = lambda v: np.clip((v - m) / s, -self.clip, self.clip)
            zc, ze = z(X[c]), z(X[ev[at]])
            zq = zc[q]
            d = (ze * ze).sum(1)[:, None] + (zq * zq).sum(1)[None, :] - 2 * ze @ zq.T
            near = np.argpartition(d, k - 1, 1)[:, :k]
            raw = np.zeros((len(at), len(c)))
            np.put_along_axis(raw, q[near], 1.0 / k, 1)
            w = raw.copy()
            if len(f) >= 30:
                g = self._basis if len(f) >= 100 else (lambda v: v)
                bc, be = g(zc), g(ze)
                A = np.linalg.pinv(bc[f] - bc[f].mean(0))      # β = A·y（截距已由去均值吸收）
                w[:, f] += (be - bc[q[near]].mean(1)) @ A
            out.append((at, c, w, raw, np.sqrt(np.maximum(np.take_along_axis(d, near, 1), 0)).mean(1), len(q)))
        return out

    def weights(self, t, j, feats=FEATS, gap=False, cand=None, fit=None):
        """逐日产出 (t, 这天信号在输入里的位置, 分组权重)。"""
        t, j = np.asarray(t, int), np.asarray(j, int)
        order = np.argsort(t, kind="stable")
        cut = np.flatnonzero(np.diff(t[order])) + 1
        for pos in np.split(order, cut) if len(order) else []:
            d = int(t[pos[0]])
            if d + 1 < self.T:
                yield d, pos, self._day(d, j[pos], feats, gap, cand, fit)

    def control(self, t, j, hold, feats=FEATS, gap=False, cand=None, fit=None) -> pd.DataFrame:
        """→ 每笔一行：ctrl（主对照）、ctrl_raw（只取近邻、不修正）、pool（可当近邻的只数）、dist（平均距离，越大越不像）。
        候选不足 min_near 只、特征缺失、样本尾部不够长的为空，调用方应记作 no_ctrl 并报出个数。"""
        t, j = np.asarray(t, int), np.asarray(j, int)
        h = np.broadcast_to(np.asarray(hold, int), t.shape)
        out = np.full((len(t), 4), np.nan)
        for d, pos, groups in self.weights(t, j, feats, gap, cand, fit):
            for at, c, w, raw, dist, n in groups:
                p = pos[at]
                out[p, 2], out[p, 3] = n, dist
                for one in np.unique(h[p]):
                    y, _, _, st = self.E.legs(np.full(len(c), d), c, d + 1 + int(one))
                    if (st == 3).any():
                        continue
                    s = h[p] == one
                    out[p[s], 0], out[p[s], 1] = w[s] @ y, raw[s] @ y
        return pd.DataFrame(out, columns=["ctrl", "ctrl_raw", "pool", "dist"])
