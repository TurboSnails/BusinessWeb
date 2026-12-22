"""中线信号：缠论买卖点（日线 / 周线）与做 T（M1）。规则见 SPEC-MID.md。本文件不计算任何买入后的收益。

接口：load(freq) / chan_events(kind, freq) / t0_universe() / t0_signals(variant)。
数据 = 上层 signals.load()（锁箱前日线面板）。缓存在 factor-data/cn/derived/（不进 git），文件名带源码哈希。
"""
from __future__ import annotations

import hashlib
import importlib.util
import multiprocessing as mp
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from factorlab import store

HERE = Path(__file__).resolve().parent


def _sibling(name: str, path: Path):
    """按路径导入：避免与目录名 chan / 其他同名模块撞车。"""
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[name] = mod
        spec.loader.exec_module(mod)
    return sys.modules[name]


chan = _sibling("chan_core", HERE / "chan.py")
base = _sibling("stt_signals", HERE.parent / "signals.py")

NPROC = 4
COLS = ["code", "known_date", "bar_date", "kind", "stop", "close"]

# M1 参数（出处见 SPEC-MID.md，写死）
EPISODE = 60                 # 一段持有的交易日数（与 M2 一致）
T_RATIO = 1 / 3              # 底仓里拿来做 T 的比例
BB_N, BB_K = 20, 2.0         # 布林带标准参数
BUYBACK_DAYS = 20            # 卖出后最多等 20 个交易日强制接回
RSI_N, RSI_HI, RSI_MID = 14, 70.0, 50.0
RS_MIN = 0.70                # Minervini：相对强度 ≥ 70
VARIANTS = ("main", "chan", "rsi", "nobuyback_limit")


def _q6(x: np.ndarray) -> np.ndarray:
    """保留 6 位有效数字：面板是 float32，复权乘法的尾数噪声不能改变“相等”的高低点。"""
    with np.errstate(divide="ignore", invalid="ignore"):
        e = 10.0 ** (np.floor(np.log10(np.abs(x))) - 5)
        return np.round(x / e) * e


def adjusted(d: dict) -> dict:
    """复权高低收（停牌 / 缺价为 NaN）与合格掩码（上市满 120 个交易日、非 ST、未停牌）。"""
    close = d["close"].astype(float)
    cadj = d["close_adj"].astype(float)
    fin = np.isfinite(cadj)
    with np.errstate(divide="ignore", invalid="ignore"):
        f = cadj / close
    bar = fin & np.isfinite(f) & ~d["is_suspended"] & np.isfinite(d["high"]) & np.isfinite(d["low"])
    nan = lambda x: np.where(bar, x, np.nan)
    return {"h": nan(_q6(d["high"].astype(float) * f)), "l": nan(_q6(d["low"].astype(float) * f)),
            "c": nan(_q6(cadj)), "bar": bar,
            "ok": (np.cumsum(fin, axis=0) >= 120) & ~d["is_st"] & bar}


def week_ends(days: pd.DatetimeIndex) -> np.ndarray:
    """每周最后交易日（交易所日历事先公布）。最后一天只有是周五才算周末。"""
    iso = days.isocalendar()
    wk = (iso["year"].astype(int) * 100 + iso["week"].astype(int)).to_numpy()
    out = np.zeros(len(days), bool)
    out[:-1] = wk[:-1] != wk[1:]
    if len(days):
        out[-1] = days[-1].dayofweek == 4
    return out


def stock_events(h, l, c, ok, freq: str, wend: np.ndarray, confirm: str = "fx"):
    """单只股票（面板的一列）→ [(kind, bar 行号, known 行号, stop, known 日收盘)]。"""
    rows = np.flatnonzero(np.isfinite(c))
    if not len(rows):
        return []
    if freq == "D":
        hh, ll, cc, bar_row, known_row = h[rows], l[rows], c[rows], rows, rows
    else:
        ends = np.flatnonzero(wend)
        wid = np.searchsorted(ends, rows)          # 所属周 = 第一个 ≥ 该日的周末
        keep = wid < len(ends)                     # 未走完的周丢掉
        rows, wid = rows[keep], wid[keep]
        if not len(rows):
            return []
        start = np.flatnonzero(np.r_[True, wid[1:] != wid[:-1]])
        stop_ = np.r_[start[1:], len(rows)]
        hh = np.maximum.reduceat(h[rows], start)
        ll = np.minimum.reduceat(l[rows], start)
        cc = c[rows[stop_ - 1]]
        known_row = ends[wid[start]]
        bar_row = rows[stop_ - 1]                  # 周线 bar 日期记该周最后一个有成交的日子
    out = []
    for s in chan.signals(hh, ll, cc, confirm):
        i = known_row[s.known]
        if ok[i] or (freq == "W" and ok[bar_row[s.known]]):
            out.append((s.kind, int(bar_row[s.bar]), int(i), float(s.price), float(cc[s.known])))
    return out


_G: dict = {}


def _work(j: int):
    a = _G["a"]
    return j, stock_events(a["h"][:, j], a["l"][:, j], a["c"][:, j], a["ok"][:, j], _G["freq"], _G["wend"], _G["confirm"])


def build(d: dict, freq: str = "D", confirm: str = "fx", nproc: int = NPROC) -> pd.DataFrame:
    days, codes = pd.DatetimeIndex(d["days"]), d["codes"]
    _G.update(a=adjusted(d), freq=freq, confirm=confirm,
              wend=d["week_end"] if "week_end" in d else week_ends(days))
    if nproc > 1:
        with mp.get_context("fork").Pool(nproc) as pool:
            res = pool.map(_work, range(len(codes)), chunksize=32)
    else:
        res = [_work(j) for j in range(len(codes))]
    _G.clear()
    rec = [(codes[j], i, b, k, p, cl) for j, rows in res for k, b, i, p, cl in rows]
    df = pd.DataFrame(rec, columns=["code", "i", "b", "kind", "stop", "close"])
    df["known_date"] = days[df.pop("i").to_numpy(int)]
    df["bar_date"] = days[df.pop("b").to_numpy(int)]
    return df[COLS].sort_values(["known_date", "code", "kind"]).reset_index(drop=True)


def _hash() -> str:
    return hashlib.sha256(b"".join(p.read_bytes() for p in (HERE / "chan.py", Path(__file__), HERE.parent / "signals.py"))).hexdigest()[:12]


def load(freq: str = "D", confirm: str = "fx") -> pd.DataFrame:
    """全市场全部事件（列见 COLS）。stop / close 为复权价，判断止损请用比值 stop / close。"""
    assert freq in ("D", "W")
    path = store.market_dir("cn") / "derived" / f"stt_chan_{freq}_{confirm}_{_hash()}.parquet"
    if path.exists():
        return pd.read_parquet(path)
    df = build(base.load(), freq, confirm)
    df = df[df["known_date"] >= base.SAMPLE].reset_index(drop=True)   # 之前只作结构预热
    df.to_parquet(path, index=False)
    return df


def chan_events(kind: str, freq: str = "D", confirm: str = "fx") -> pd.DataFrame:
    """kind ∈ chan.KINDS → DataFrame[code, known_date, kind, stop, bar_date, close]。"""
    assert kind in chan.KINDS, kind
    e = load(freq, confirm)
    return e[e["kind"] == kind][["code", "known_date", "kind", "stop", "bar_date", "close"]].reset_index(drop=True)


# ================================================================ M1 做 T

def _roll(x: np.ndarray, n: int):
    return pd.DataFrame(x).rolling(n, min_periods=n)


def trend_template(d: dict) -> np.ndarray:
    """Minervini 趋势模板（日线）。均线按交易日历算，停牌日沿用前收盘。"""
    a = adjusted(d)
    c = pd.DataFrame(a["c"]).ffill()
    ma50, ma150, ma200 = (c.rolling(n, min_periods=n).mean() for n in (50, 150, 200))
    hi = pd.DataFrame(a["h"]).rolling(250, min_periods=200).max()
    lo = pd.DataFrame(a["l"]).rolling(250, min_periods=200).min()
    ret = (c / c.shift(250) - 1).where(pd.DataFrame(a["ok"]))
    rs = ret.rank(axis=1, pct=True)
    m = ((c > ma50) & (ma50 > ma150) & (ma150 > ma200) & (ma200 > ma200.shift(20))
         & (c >= 1.30 * lo) & (c >= 0.75 * hi) & (rs >= RS_MIN))
    started = pd.DatetimeIndex(d["days"]) >= base.SAMPLE      # 之前只作预热
    return m.to_numpy() & a["ok"] & started[:, None]


def episodes(mask: np.ndarray) -> list[tuple[int, int]]:
    """(列, 信号行)：进入池子即开一段，EPISODE 个交易日内同一只不重开。"""
    out = []
    for j in range(mask.shape[1]):
        free = 0
        for i in np.flatnonzero(mask[:, j]):
            if i >= free:
                out.append((j, int(i)))
                free = i + EPISODE + 1    # 次日开盘买、持有 EPISODE 日开盘卖
    return out


def t0_universe(d: dict | None = None) -> pd.DataFrame:
    d = base.load() if d is None else d
    days, codes = pd.DatetimeIndex(d["days"]), d["codes"]
    ep = episodes(trend_template(d))
    df = pd.DataFrame({"code": np.array([codes[j] for j, _ in ep], dtype=object),
                       "known_date": days[np.array([i for _, i in ep], dtype=int)]})
    return df.sort_values(["known_date", "code"]).reset_index(drop=True)


def _rsi(c: np.ndarray) -> np.ndarray:
    s = pd.Series(c).dropna()
    diff = s.diff()
    up = diff.clip(lower=0).ewm(alpha=1 / RSI_N, adjust=False, min_periods=RSI_N).mean()
    dn = (-diff.clip(upper=0)).ewm(alpha=1 / RSI_N, adjust=False, min_periods=RSI_N).mean()
    out = np.full(len(c), np.nan)
    out[s.index] = (100 * up / (up + dn)).to_numpy()
    return out


def triggers(h, l, c, variant: str) -> tuple[np.ndarray, np.ndarray]:
    """单只股票（面板一列）的逐日（卖出触发, 接回触发）。"""
    T = len(c)
    sell, buy = np.zeros(T, bool), np.zeros(T, bool)
    s = pd.Series(c).dropna()
    rows = s.index.to_numpy()
    if not len(rows):
        return sell, buy
    if variant in ("main", "nobuyback_limit"):
        r = s.rolling(BB_N, min_periods=BB_N)
        mid = r.mean()
        sell[rows] = (s > mid + BB_K * r.std(ddof=0)).to_numpy()
        buy[rows] = (s <= mid).to_numpy()
    elif variant == "rsi":
        x = _rsi(c)
        sell, buy = x > RSI_HI, x < RSI_MID
    elif variant == "chan":
        # 卖：向上笔顶分型确认且 MACD 红柱面积小于前一向上笔；接：向下笔底分型确认
        st = chan.Chan(h[rows], l[rows], c[rows], "fx")
        for t in _divergent_tops(h[rows], l[rows], c[rows]):
            sell[rows[t]] = True
        for g in st.signals:
            if g.kind == "bot":
                buy[rows[g.known]] = True
    else:
        raise ValueError(variant)
    return sell, buy


def _divergent_tops(h, l, c) -> list[int]:
    out: list[int] = []

    class Watch(chan.Chan):
        def _judge(self, t):
            super()._judge(t)
            n = len(self.pts) - 2
            if self.pts[-1].typ == chan.TOP and n >= 2 and self._area(n, 1) < self._area(n - 2, 1):
                out.append(t)

    Watch(h, l, c)
    return out


def walk(sell: np.ndarray, buy: np.ndarray, start: int, variant: str, T: int) -> list[tuple[int, str, str]]:
    """一段内的状态机。start = 进池信号日；底仓 start+1 开盘买入，start+1+EPISODE 开盘卖出。
    触发都在收盘后确认、次日开盘成交。返回 (信号行, 'sell'|'buy', 原因)。"""
    out = []
    sold_at = None
    last = min(start + EPISODE - 1, T - 1)     # 之后的成交就落在整段卖出日上了
    for i in range(start + 1, last + 1):       # 买入当天收盘起才可能给卖出信号 → 卖出成交时是昨仓
        if sold_at is None:
            if sell[i] and i < start + EPISODE - 1:
                out.append((i, "sell", "trigger"))
                sold_at = i
        elif buy[i]:
            out.append((i, "buy", "trigger"))
            sold_at = None
        elif variant != "nobuyback_limit" and i - sold_at >= BUYBACK_DAYS:
            out.append((i, "buy", "timeout"))
            sold_at = None
    return out


def t0_signals(variant: str = "main", d: dict | None = None) -> pd.DataFrame:
    """DataFrame[code, episode（进池日）, known_date, action, reason]。未接回的部分在整段卖出时结清。"""
    assert variant in VARIANTS, variant
    d = base.load() if d is None else d
    days, codes = pd.DatetimeIndex(d["days"]), d["codes"]
    a = adjusted(d)
    ep = episodes(trend_template(d))
    rec, cache = [], {}
    for j, start in ep:
        if j not in cache:
            cache = {j: triggers(a["h"][:, j], a["l"][:, j], a["c"][:, j], variant)}
        sell, buy = cache[j]
        for i, act, why in walk(sell, buy, start, variant, len(days)):
            rec.append((codes[j], start, i, act, why))
    df = pd.DataFrame(rec, columns=["code", "e", "i", "action", "reason"])
    df = df.astype({"code": object, "e": int, "i": int, "action": object, "reason": object})
    df["episode"] = days[df.pop("e").to_numpy(int)]
    df["known_date"] = days[df.pop("i").to_numpy(int)]
    return df[["code", "episode", "known_date", "action", "reason"]]
