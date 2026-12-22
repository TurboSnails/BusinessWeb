"""L-159 公用：缓存好的事件面板、篮子收益、冰点窗口的循环平移检验。成交与成本口径同 factorlab/events.py。"""
from __future__ import annotations

import pickle

import numpy as np
import pandas as pd

from factorlab import events, store
from factorlab.evaluate import nw_tstat

DERIVED = store.market_dir("cn") / "derived"


def panel(part: str, drop_small: float = 0.3) -> events.EventPanel:
    """EventPanel 建一次约半分钟，存 pickle；引擎源码变了就重建。"""
    p = DERIVED / f"stt_events_{part}_{int(drop_small * 100)}_{events.SOURCE_HASH[:10]}.pkl"
    if p.exists():
        return pickle.loads(p.read_bytes())
    P = events.EventPanel(part=part, drop_small_pct=drop_small)
    P._ctrl = {}
    p.write_bytes(pickle.dumps(P, protocol=5))
    return P


def fwd_open(P, H: int) -> np.ndarray:
    """t 日信号 → t+1 开盘到 t+1+H 开盘的毛收益；买不进（涨停 / 停牌）为空。"""
    T = len(P.days)
    g = np.full(P.open_adj.shape, np.nan)
    g[: T - 1 - H] = P.open_adj[1 + H:] / P.open_adj[1: T - H] - 1
    buy = np.zeros_like(P.can_buy)
    buy[:-1] = P.can_buy[1:]
    last = P.days.searchsorted(P.last_exit, side="right") - 1
    g[max(last - H, 0):] = np.nan
    return np.where(buy, g, np.nan)


def round_trip_cost(P) -> np.ndarray:
    """(日期, 股票) 一买一卖的总费率（近似：买卖都按 t+1 日费率与成交额档）。"""
    r = np.array([sum(P.costs.rates(d)) for d in P.days])
    c = r[:, None] + 2 * P.slip.rate(P.adv)
    out = np.full(c.shape, np.nan)
    out[:-1] = c[1:]
    return out


def market_open_path(P) -> np.ndarray:
    """等权合格股票的开盘到开盘日收益：r[i] = 第 i 日开盘 → 第 i+1 日开盘，成分取第 i-1 日合格的。"""
    r = np.full(len(P.days), np.nan)
    ratio = P.open_adj[1:] / P.open_adj[:-1] - 1
    for i in range(1, len(P.days) - 1):
        m = P.elig[i - 1] & np.isfinite(ratio[i])
        if m.sum() > 100:
            r[i] = np.mean(ratio[i, m])
    return r


def windows(path: np.ndarray, entries: np.ndarray, holds: np.ndarray) -> np.ndarray:
    lp = np.concatenate([[0.0], np.cumsum(np.log1p(np.nan_to_num(path)))])
    end = entries + holds
    ok = end < len(lp)
    out = np.full(len(entries), np.nan)
    out[ok] = np.expm1(lp[end[ok]] - lp[entries[ok]])
    return out


def shift_test(path, entries, holds, lo: int, hi: int) -> dict:
    """把整组进场日在 [lo, hi) 内循环平移（保留冰点之间的间隔与持有天数），得到「随便哪天买」的分布。"""
    n = hi - lo
    real = np.nanmean(windows(path, entries, holds))
    sims = np.array([np.nanmean(windows(path, lo + (entries - lo + k) % n, holds)) for k in range(20, n - 20)])
    return {"mean": float(real), "random_mean": float(sims.mean()), "excess": float(real - sims.mean()),
            "z": float((real - sims.mean()) / sims.std()), "p_one_sided": float((sims >= real).mean()), "n": int(len(entries))}


def day_stats(day: pd.Series, H: int) -> dict:
    d = day.dropna().sort_index()
    return {"n_days": int(len(d)), "mean": float(d.mean()), "t_nw": float(nw_tstat(d.to_numpy(), lag=max(H, 1)))}
