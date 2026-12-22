"""短线题材（L-159）信号：冰点、龙头序列、新题材首板、筹码干净。只用 store 默认截断（锁箱前）的数据；本文件不计算任何买入后的收益。

全部信号在 t 日收盘后可知；股票范围 = 上市满 120 个交易日、非 ST（剔掉新股一字连板）。
缓存：factor-data/cn/derived/stt_panel_v4.npz（不进 git），由 store.load_panel 默认截断生成。
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from factorlab import store

START = "2006-01-01"      # 预热；事件只取 SAMPLE 以后
SAMPLE = "2010-01-01"
CACHE = store.market_dir("cn") / "derived" / "stt_panel_v4.npz"
FIELDS = ["close_adj", "open", "high", "low", "close", "turnover", "limit_up", "limit_down", "limit_up_oneword", "is_st", "is_suspended", "amount"]
BOOL = {"limit_up", "limit_down", "limit_up_oneword", "is_st", "is_suspended"}

ICE_Q = 0.10          # 情绪综合分处在过去 250 日最低 10%
ICE_GAP = 5           # 前 5 个交易日没有冰点 → 算一次新的冰点
ICE_HEIGHT = 3        # 且当天最高板 ≤ 3、此前 20 日内出现过 ≥ 5 板（一轮行情退潮之后）
RUN_MIN = 5           # 周期龙头：连板峰值 ≥ 5，其中非一字板 ≥ 2
LEADER_MIN = 4        # 龙头：连板 ≥ 4 且断板前一天是全市场最高板
THEME_MIN = 3         # 题材启动：同一申万二级行业当天 ≥ 3 只涨停
THEME_LIFT = 3.0      # 且行业涨停占比 ≥ 全市场涨停占比的 3 倍
THEME_QUIET = 60      # 新题材：此前 60 个交易日该行业没有启动过
ICE_WINDOW = 3        # 冰点当天及之后 3 个交易日内启动
CLEAN_NO_LU = 120     # 筹码干净：此前 120 个交易日最高连板 ≤ 2
CLEAN_BOARDS = 2
CLEAN_COVER = 0.80     # 过去 120 日换手推得出的筹码 ≥ 80% 才判，否则「未知」
CLEAN_TRAPPED = 0.20  # 且按换手推算、成本高于现价的筹码 ≤ 20%


def _build() -> dict:
    p = store.load_panel("cn", FIELDS, start=START)
    base = p["close_adj"]
    out = {"days": base.index.to_numpy(), "codes": base.columns.to_numpy(str)}
    for k in FIELDS:
        d = p[k].reindex(index=base.index, columns=base.columns)
        out[k] = d.fillna(False).astype(bool).to_numpy() if k in BOOL else d.to_numpy(np.float32)
    out["ind2"] = _industry(base.index, base.columns)
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    np.savez(CACHE, **out)
    return out


def _industry(days, codes) -> np.ndarray:
    """时点申万二级行业名（sw_old 至 2021-07-29，sw2021 之后）；用 avail_date，丢掉回填行。"""
    q = pd.read_parquet(store.market_dir("cn") / "industry_pit.parquet")
    q = q[~q["backfilled"] & q["level2_name"].notna() & q["system"].isin(["sw_old", "sw2021"])]
    col = {c: j for j, c in enumerate(codes)}
    out = np.full((len(days), len(codes)), "", dtype="<U24")
    sw = days.searchsorted(pd.Timestamp("2021-07-30"))
    for system, lo, hi in (("sw_old", 0, sw), ("sw2021", sw, len(days))):
        s = q[(q["system"] == system) & q["code"].isin(col)].sort_values(["code", "avail_date", "start_date"])
        for c, a, z, name in zip(s["code"], s["avail_date"], s["end_date"], s["level2_name"]):
            i = max(days.searchsorted(a), lo)
            if i < hi:
                out[i:hi, col[c]] = name
                if pd.notna(z):                                # 有失效日的到期清空，后面的新记录会再覆盖
                    out[max(days.searchsorted(z, side="right"), i):hi, col[c]] = ""
    return out


def load() -> dict:
    d = dict(np.load(CACHE)) if CACHE.exists() else _build()
    d["days"] = pd.DatetimeIndex(d["days"])
    assert d["days"][-1] < store.lockbox_start("cn"), "缓存越过锁箱"
    return d


def _pct_rank(x: np.ndarray, w: int = 250) -> np.ndarray:
    """在截至当日的 250 个交易日里的分位；不满 250 个不给值。"""
    return pd.Series(x).rolling(w, min_periods=w).rank(pct=True).to_numpy()


class Signals:
    def __init__(self):
        d = self.d = load()
        self.days, self.codes = d["days"], d["codes"]
        c = d["close_adj"].astype(float)
        fin = np.isfinite(c)
        d["is_suspended"] = d["is_suspended"] | ~fin          # 数据里停牌日是缺行，不是 is_suspended=True
        self.ok = (np.cumsum(fin, axis=0) >= 120) & ~d["is_st"]
        self.raw_lu = d["limit_up"] & ~d["is_suspended"]
        self.lu = self.raw_lu & self.ok
        self.ld = d["limit_down"] & self.ok & ~d["is_suspended"]
        self.boards = self._boards()
        prev = pd.DataFrame(c).ffill().to_numpy()             # 复牌日按最近一次有效前收
        self.last_close = prev
        self.ret1 = np.full(c.shape, np.nan)
        self.ret1[1:] = c[1:] / prev[:-1] - 1
        self._mood()

    def _boards(self) -> np.ndarray:
        T, N = self.raw_lu.shape
        b = np.zeros((T, N), np.int16)
        for i in range(1, T):
            b[i] = np.where(self.d["is_suspended"][i], b[i - 1], np.where(self.raw_lu[i], b[i - 1] + 1, 0))
        return b

    def _mood(self) -> None:
        n = np.maximum((self.ok & ~self.d["is_suspended"]).sum(axis=1), 1)      # 只数当天有成交的
        lu_share, ld_share = self.lu.sum(axis=1) / n, self.ld.sum(axis=1) / n
        prev = np.zeros_like(self.lu)                         # 上一个市场日涨停且今天有成交
        prev[1:] = self.lu[:-1]
        r = np.where(prev, self.ret1, np.nan)
        cnt = np.isfinite(r).sum(axis=1)
        prem = np.where(cnt > 0, np.nansum(r, axis=1) / np.maximum(cnt, 1), np.nan)
        prem = pd.Series(prem).ffill().to_numpy()             # 昨天没有涨停股：沿用上一个有效读数
        height = np.where(self.lu, self.boards, 0).max(axis=1)
        self.mood = pd.DataFrame({"lu": self.lu.sum(axis=1), "ld": self.ld.sum(axis=1), "prem": prem, "height": height}, index=self.days)
        score = (_pct_rank(lu_share) + 1 - _pct_rank(ld_share) + _pct_rank(prem) + _pct_rank(height.astype(float))) / 4
        self.mood["score"] = score
        q = pd.Series(score).rolling(250, min_periods=250).rank(pct=True).to_numpy()
        self.score_q = q
        low = np.nan_to_num(q, nan=1.0) <= ICE_Q
        self.ice_raw = low                                    # 只看分位（只报告）
        peak20 = pd.Series(height).rolling(20, min_periods=1).max().to_numpy()
        self.ice = low & (height <= ICE_HEIGHT) & (peak20 >= RUN_MIN)
        self.recover = pd.Series(q).rolling(3, min_periods=3).mean().to_numpy() >= 0.5
        first = lambda x: x & (pd.Series(x.astype(int)).shift(1).rolling(ICE_GAP, min_periods=1).sum().fillna(0).to_numpy() == 0)
        self.ice_first, self.ice_raw_first = first(self.ice), first(self.ice_raw)
        # 冰点窗口：首次冰点 e 至 e+ICE_WINDOW；ice_of[t] = 所属的 e（行号），窗口外为 -1
        e = np.where(self.ice_first)[0]
        self.ice_of = np.full(len(self.ice), -1)
        for x in e:
            self.ice_of[x: x + ICE_WINDOW + 1] = x
        self.near_ice = self.ice_of >= 0

    # -------------------------------------------------- 龙头
    def leaders(self) -> pd.DataFrame:
        """每代一行：同一断板日算一代；断板 = 有成交且没涨停的第一天；代表 = 峰值板数最多，并列取峰值日成交额最大，再并列取代码升序。"""
        rows = []
        mx = self.mood["height"].to_numpy()
        for i in range(1, len(self.days)):
            for j in np.where((self.boards[i - 1] >= LEADER_MIN) & (self.boards[i] == 0))[0]:
                k = i - 1
                while self.d["is_suspended"][k, j]:
                    k -= 1
                if self.lu[k, j] and self.boards[k, j] >= mx[k]:       # lu 已剔除上市不满 120 日与 ST
                    rows.append((i, j, int(self.boards[k, j]), k, float(np.nan_to_num(self.d["amount"][k, j]))))
        L = pd.DataFrame(rows, columns=["end", "j", "peak", "k", "amt"])
        L["ties"] = L.groupby("end")["j"].transform("size")
        L = L.sort_values(["end", "peak", "amt", "j"], ascending=[True, False, False, True])
        return L.drop_duplicates("end").reset_index(drop=True)

    def cycle_leaders(self) -> pd.DataFrame:
        """每轮行情一个总龙头：全市场最高板 ≤ 3 的日子是分界；两个相邻分界日之间断板、峰值 ≥ 5 且非一字板 ≥ 2 的连板里峰值最高的一个
        （并列取峰值日成交额大的），在后一个分界日收盘确认（列 end = 确认日）。"""
        sus, one = self.d["is_suspended"], self.d["limit_up_oneword"]
        edge = np.where(self.mood["height"].to_numpy() <= ICE_HEIGHT)[0]
        rows = []
        for i in range(1, len(self.days)):
            for j in np.where((self.boards[i - 1] >= RUN_MIN) & (self.boards[i] == 0))[0]:
                k = i - 1
                while sus[k, j]:
                    k -= 1
                pk, a, left = int(self.boards[k, j]), k, int(self.boards[k, j])
                real = 0
                while left > 0 and a >= 0:
                    if not sus[a, j]:
                        real += not one[a, j]
                        left -= 1
                    a -= 1
                g = edge.searchsorted(i)
                if self.lu[k, j] and real >= 2 and g < len(edge):
                    rows.append((int(edge[g]), j, pk, k, float(np.nan_to_num(self.d["amount"][k, j])), i))
        L = pd.DataFrame(rows, columns=["end", "j", "peak", "k", "amt", "broke"])
        L = L.sort_values(["end", "peak", "amt", "j"], ascending=[True, False, False, True])
        return L.drop_duplicates("end").reset_index(drop=True)

    def leader_events(self, rank: int, days_mask: np.ndarray | None = None, cycle: bool = True) -> pd.DataFrame:
        """rank=1 上一个龙头，2 = 上上个，3 = 上上上个。只看 t 日及以前已断板、120 日以内的代，跳过代表重复的代。"""
        L = self.cycle_leaders() if cycle else self.leaders()
        rows = []
        for i in np.where((self.ice_first if days_mask is None else days_mask) & (self.days >= SAMPLE))[0]:
            seen: dict = {}
            for r in L[(L["end"] <= i) & (L["end"] > i - 120)].iloc[::-1].itertuples():
                seen.setdefault(r.j, r)
                if len(seen) == rank:
                    break
            if len(seen) == rank:
                r = list(seen.values())[-1]
                c = self.d["close_adj"]
                rows.append((self.codes[r.j], self.days[i], i - r.k, r.peak, self.last_close[i, r.j] / c[r.k, r.j] - 1))
        return pd.DataFrame(rows, columns=["code", "known_date", "days_since", "peak", "from_peak"])

    # -------------------------------------------------- 题材
    def themes(self, lift: float = THEME_LIFT) -> pd.DataFrame:
        """每个（日，行业）启动：涨停 ≥ 3 只且涨停占比 ≥ 全市场的 lift 倍；gap = 距上次启动的交易日数（-1 = 分类切换后 60 日内，无法判断）。"""
        ind = self.d["ind2"]
        live = self.ok & ~self.d["is_suspended"] & (ind != "")
        i, j = np.where(live)
        a = pd.DataFrame({"i": i, "ind": ind[i, j], "u": self.lu[i, j]}).groupby(["ind", "i"])["u"].agg(["sum", "size"]).reset_index()
        a.columns = ["ind", "i", "n", "members"]
        tot = self.mood["lu"].to_numpy() / np.maximum((self.ok & ~self.d["is_suspended"]).sum(axis=1), 1)
        a["lift"] = a["n"] / a["members"] / np.maximum(tot[a["i"]], 1e-9)
        g = a[(a["n"] >= THEME_MIN) & (a["lift"] >= lift)].sort_values(["ind", "i"]).copy()
        first_seen = a.groupby("ind")["i"].min()
        g["gap"] = g.groupby("ind")["i"].diff()
        fresh = g["gap"].isna()
        g.loc[fresh, "gap"] = np.where(g.loc[fresh, "i"] - g.loc[fresh, "ind"].map(first_seen) > THEME_QUIET, 9999, -1)
        g["gap"] = g["gap"].astype(int)
        sw = self.days.searchsorted(pd.Timestamp("2021-07-30"))
        g.loc[(g["i"] >= sw) & (g["i"] < sw + THEME_QUIET), "gap"] = -1
        return g

    def trapped(self) -> np.ndarray:
        """换手衰减的筹码分布：成本高于今日收盘的比例（过去 120 日内的换手，剩余部分不计入分母）。用复权典型价。"""
        d = self.d
        adj = d["close_adj"] / d["close"]
        px = (d["high"] + d["low"] + d["close"]) / 3 * adj
        to = np.clip(np.nan_to_num(d["turnover"]), 0, 1.0)
        i, j = np.where(self.first_board())
        out = np.full(self.lu.shape, np.nan, np.float32)
        for a, b in zip(i, j):
            lo = max(a - 120, 0)
            t, p = to[lo:a, b].astype(float), px[lo:a, b]     # 不含当天
            keep = np.concatenate([np.cumprod((1 - t)[::-1])[::-1][1:], [1.0]])
            w = np.where(np.isfinite(p), t * keep, 0)
            if w.sum() >= CLEAN_COVER:
                out[a, b] = w[p > d["close_adj"][a, b]].sum() / w.sum()
        return out

    def popular(self) -> np.ndarray:
        """人气股：近 20 日有过涨停、近 20 日成交额在当日全市场前 10%、当天没跌停（S3 的篮子）。"""
        amt = pd.DataFrame(np.where(self.ok, np.nan_to_num(self.d["amount"]), np.nan)).rolling(20, min_periods=10).mean()
        top = amt.rank(axis=1, pct=True).to_numpy() > 0.90
        hot = pd.DataFrame(self.lu.astype(np.float32)).rolling(20, min_periods=1).max().to_numpy() > 0
        return top & hot & self.ok & ~self.ld & ~self.d["is_suspended"]

    def first_board(self) -> np.ndarray:
        """首板：今天涨停、前一交易日没涨停，剔除一字板。"""
        return (self.boards == 1) & self.lu & ~self.d["limit_up_oneword"]

    def board_events(self) -> pd.DataFrame:
        """全部首板 + 标签（冰点附近、行业启动、新题材、无前涨停、套牢比例）。"""
        fb, tr = self.first_board(), self.trapped()
        cum = np.vstack([np.zeros((1, self.lu.shape[1]), int), np.cumsum(self.d["limit_up"], axis=0)])
        i, j = np.where(fb & np.asarray(self.days >= SAMPLE)[:, None])
        e = pd.DataFrame({"code": self.codes[j], "known_date": self.days[i], "i": i, "ind": self.d["ind2"][i, j], "trapped": tr[i, j]})
        e["prior_lu"] = cum[i, j] - cum[np.maximum(i - CLEAN_NO_LU, 0), j]
        th = self.themes()
        e = e.merge(th, on=["i", "ind"], how="left")
        e["near_ice"] = self.near_ice[e["i"]]
        e["ignite"] = e["n"].notna()
        e["new_theme"] = e["ignite"] & (e["gap"] > THEME_QUIET)
        e["old_theme"] = e["ignite"] & e["gap"].between(1, THEME_QUIET)
        mb = pd.DataFrame(np.where(self.d["is_suspended"], 0, self.boards)).shift(1).rolling(CLEAN_NO_LU, min_periods=1).max().to_numpy()
        e["prior_boards"] = mb[i, j]
        e["clean"] = (e["prior_boards"] <= CLEAN_BOARDS) & (e["trapped"] <= CLEAN_TRAPPED)
        e["dirty"] = (e["prior_boards"] > CLEAN_BOARDS) | (e["trapped"] > CLEAN_TRAPPED)      # 两者都不是 = 未知
        return e

    # -------------------------------------------------- 板块广度（S5 用，t 日收盘可知）
    def sector_daily(self) -> dict:
        """逐日逐行业：成员数 n、收盘涨停数 u、涨幅 > 5% 占比 b、成交额占全市场比重 a、等权日收益 r。"""
        ind = self.d["ind2"]
        names = np.unique(ind[ind != ""])
        gid = np.searchsorted(names, ind)
        T, G = len(self.days), len(names)
        ok = self.ok & ~self.d["is_suspended"] & np.isfinite(self.ret1) & (ind != "")
        amt = np.nan_to_num(self.d["amount"]).astype(float)
        tot = np.where(self.ok, amt, 0).sum(axis=1)
        out = {k: np.full((T, G), np.nan) for k in ("n", "u", "b", "a", "r")}
        for t in range(T):
            m = ok[t]
            g = gid[t, m]
            n = np.bincount(g, minlength=G).astype(float)
            with np.errstate(invalid="ignore", divide="ignore"):
                out["n"][t] = n
                out["u"][t] = np.bincount(g, weights=self.lu[t, m], minlength=G)
                out["b"][t] = np.bincount(g, weights=self.ret1[t, m] > 0.05, minlength=G) / n
                out["a"][t] = np.bincount(g, weights=amt[t, m], minlength=G) / tot[t]
                out["r"][t] = np.bincount(g, weights=self.ret1[t, m], minlength=G) / n
        out["names"], out["gid"], out["ok"] = names, gid, ok
        return out
