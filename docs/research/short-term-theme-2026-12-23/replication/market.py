"""独立读取截至研究截止日的面板，构建可交易性与收益。"""
from functools import cache
from pathlib import Path
from unittest.mock import patch
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
ROOT = BASE.parents[2]
sys.path[:0] = [str(ROOT / "research-py"), str(BASE / "chan"), str(BASE / "panel")]
from factorlab import store
from factorlab.backtest import cost_model, slippage_model
from factorlab.guard import split_codes

END = pd.Timestamp("2023-10-31")
START = pd.Timestamp("2006-01-01")
SAMPLE = pd.Timestamp("2010-01-01")
TURN = pd.Timestamp("2021-07-30")
FIELDS = "open open_adj close close_adj ref_close amount mcap_float volume is_st limit_up limit_down limit_up_oneword".split()
BOOL = {"is_st", "limit_up", "limit_down", "limit_up_oneword"}


def load_data():
    # load_panel 的默认实现读全文件后截尾。在 parquet 层也下推谓词。
    reader = pd.read_parquet
    def read_prices(path, **kwargs):
        return reader(path, filters=[("date", ">=", START), ("date", "<=", END)], **kwargs)
    raw = {}
    with patch.object(pd, "read_parquet", read_prices):
        for k in range(0, len(FIELDS), 3):
            group = store.load_panel("cn", FIELDS[k:k + 3], start=START, end=END)
            for key, frame in group.items():
                if key in BOOL:
                    raw[key] = frame.to_numpy(dtype=bool, na_value=False)
                else:
                    raw[key] = frame.to_numpy(dtype=np.float32, na_value=np.nan)
            days, codes = frame.index, frame.columns
    assert days.max() == END and days.min() >= START
    return days, codes, raw


def industries(days, codes):
    f = pd.read_parquet(store.market_dir("cn") / "industry_pit.parquet",
                        filters=[("avail_date", "<=", END)])
    f = f[f.system.isin(["sw_old", "sw2021"]) & f.code.isin(codes) & f.level2_name.notna()].copy()
    f["group"] = f.system + "/" + f.level2_name
    names = pd.Index(sorted(f.group.unique()))
    grid = np.full((len(days), len(codes)), -1, dtype=np.int16)
    switch = days.searchsorted(TURN)
    for r in f.sort_values(["avail_date", "start_date"]).itertuples():
        a = days.searchsorted(max(r.start_date, r.avail_date))
        b = len(days) if pd.isna(r.end_date) else days.searchsorted(r.end_date, side="right")
        if r.system == "sw_old":
            b = min(b, switch)
        else:
            a = max(a, switch)
        grid[a:b, codes.get_loc(r.code)] = names.get_loc(r.group)
    return names, grid


class Market:
    def __init__(self):
        self.days, self.codes, p = load_data()
        self.start = self.days.searchsorted(SAMPLE)
        self.split = self.days.searchsorted("2017-01-01")
        self.n = len(self.days)
        self.col = np.arange(len(self.codes))
        self.names, self.ind = industries(self.days, self.codes)
        self.adj, self.open = p["close_adj"], p["open_adj"]
        traded = np.isfinite(self.adj) & (p["volume"] > 0)
        self.base = (np.cumsum(traded, axis=0, dtype=np.int16) >= 120) & traded & ~p["is_st"]
        self.traded = traded
        self.up, self.down, self.one = (p[k] for k in ["limit_up", "limit_down", "limit_up_oneword"])
        self.amount = p["amount"]
        self.adv = pd.DataFrame(p["amount"]).rolling(20, min_periods=10).median().shift().to_numpy(np.float32)
        self.cap = p["mcap_float"]
        self.r20 = np.full_like(self.adj, np.nan)
        self.r20[20:] = self.adj[20:] / self.adj[:-20] - 1
        self.ret = self.adj / pd.DataFrame(self.adj).ffill().shift().to_numpy(np.float32) - 1
        self.last = pd.DataFrame(self.adj).ffill().to_numpy(np.float32)
        self.explore = self.codes.isin(split_codes(self.codes, "explore"))
        # 还原开盘前的制度比例，排除 no_limit_inferred 等盘后信息。
        sec = store.read_securities("cn").set_index("code").reindex(self.codes)
        ratio = np.where(p["is_st"], .05, .10)
        ratio[:, sec.board.eq("科创板").fillna(False)] = .20
        ratio[self.days >= "2020-08-24", :] = np.where(
            self.codes.str.startswith(("300", "301")), .20, ratio[self.days >= "2020-08-24", :])
        ratio[:, sec.exchange.eq("BSE").fillna(False)] = .30
        # 样本内的仓位至少有 120 根有效日线，无需判 IPO 首五日。
        ref = p["ref_close"].astype(float)
        hi = np.floor(ref * (1 + ratio) * 100 + .5) / 100
        lo = np.floor(ref * (1 - ratio) * 100 + .5) / 100
        self.buy = traded & np.isfinite(self.open) & ~(p["open"] >= hi - .0049)
        self.sell = traded & np.isfinite(self.open) & ~(p["open"] <= lo + .0049)
        self.next_sell = np.full(self.sell.shape, self.n, dtype=np.int16)
        nxt = np.full(len(self.codes), self.n, dtype=np.int16)
        for t in reversed(range(self.n)):
            nxt[self.sell[t]] = t
            self.next_sell[t] = nxt
        self.slip = slippage_model("cn").rate(self.adv).astype(np.float32)
        self.fees = np.array([cost_model("cn").rates(d) for d in self.days])

    @cache
    def universe(self, part):
        subset = {"all": True, "explore": self.explore, "validate": ~self.explore}[part]
        elig = self.base & (self.adv >= 3e6) & np.isfinite(self.cap) & subset
        cell = np.full(elig.shape, -1, dtype=np.int8)
        for t in range(self.start, self.n):
            m = elig[t]
            if m.sum() > 50:
                m &= self.cap[t] >= np.quantile(self.cap[t, m], .3)
            ranks = []
            for x in (self.cap[t], self.r20[t]):
                keep = m & np.isfinite(x)
                q = np.full(len(m), -1, dtype=np.int8)
                if keep.sum() >= 25:
                    q[keep] = x[keep].argsort().argsort() * 5 // keep.sum()
                ranks.append(q)
            a,b = ranks
            keep = (a >= 0) & (b >= 0)
            cell[t,keep] = 5 * a[keep] + b[keep]
        return elig, cell

    def settlement(self, t, j, h):
        """逐票确定离场日、复权价格及是否实际卖出。"""
        entry, due = t + 1, t + 1 + h
        n = len(j)
        if due >= self.n:
            return np.full(n, -1), np.full(n, np.nan), np.zeros(n, bool)
        nx = self.next_sell[due,j].astype(int)
        sold = nx <= due + 20
        when = np.where(sold, nx, due + 20)
        i = np.minimum(when, self.n - 1)
        px = np.where(sold, self.open[i,j], self.last[i,j]).astype(float)
        px[when >= self.n] = np.nan
        return i, px, sold

    def legs(self, t, j, h):
        """毛、净、双滑点、实际建仓。无法买入的目标权重留现金。"""
        entry = t + 1
        i, px, sold = self.settlement(t, j, h)
        if entry >= self.n or entry + h >= self.n:
            v = np.full(len(j), np.nan)
            return v, v, v, np.zeros(len(j), bool)
        ok = self.buy[entry,j]
        gross = np.divide(px, self.open[entry,j], out=np.ones(len(j)), where=ok)
        def net(mult):
            return np.where(ok, gross * (1-self.fees[entry,0]-mult*self.slip[entry,j])
                            * (1-sold*(self.fees[i,1]+mult*self.slip[i,j]))-1, 0.)
        return gross - 1, net(1), net(2), ok
