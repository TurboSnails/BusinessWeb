"""L-070 美股数据层：factorlab us（Yahoo 日线，只含当前上市证券，幸存者偏差等级 B）。

只经 factorlab.data.load_market 读取：explore / validate 两种模式各取 70% / 30% 证券，二者都截在锁箱起点
2023-11-01 以前（数据层强制），合并后得到锁箱以前的全部当前上市证券。本模块不计算任何收益。

构造 L-051 主实现（run_main.py）各函数需要的 Data 对象属性，口径见 PREREG.md「数据与底池」。
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))

LOCKBOX_START = pd.Timestamp("2023-11-01")
PANEL_START = "1995-01-01"
LOW_PRICE = 1.0          # 第 9 条美股版：[crash_start, s] 内不复权收盘 < 1 美元则作废
SIZE_LAG_LO, SIZE_LAG_HI = 31, 90   # 规模代理：s−90…s−31 交易日成交额中位数（暴跌前）
BROAD_SPEC = dict(min_amount=1e5, drop_small_pct=0.3, top_n_mcap=None, min_price=1.0)
LARGE_SPEC = dict(min_amount=1e6, drop_small_pct=0.0, top_n_mcap=500, min_price=1.0)


class Data:
    pass


def _concat(a: dict, b: dict) -> dict:
    out = {}
    for k in a:
        if k in b:
            out[k] = pd.concat([a[k], b[k]], axis=1).sort_index(axis=1)
    return out


def load_raw(with_mcap: bool = True):
    from factorlab.data import load_market

    fields = ["close_adj", "open_adj", "close", "open", "amount", "volume"]
    if with_mcap:
        fields.append("mcap_total")
    parts, secs, snaps = [], [], []
    for mode in ("explore", "validate"):
        md = load_market("us", fields, mode=mode, start=PANEL_START, log=False)
        assert md.visible_end == LOCKBOX_START, md.visible_end
        assert md.panel["close_adj"].index.max() < LOCKBOX_START
        parts.append(md.panel)
        secs.append(md.securities)
        snaps.append(md.snapshot)
    panel = _concat(*parts)
    sec = pd.concat(secs, ignore_index=True).drop_duplicates("code")
    return panel, sec, snaps[0]


def build(with_mcap: bool = True, quick: bool = False) -> Data:
    from factorlab.registry import FACTORS
    from factorlab.universe import UniverseSpec, build_universe
    import factorlab.factors  # noqa: F401

    panel, sec, snap = load_raw(with_mcap)
    # 证券类型：只留普通股（common / ordinary），剔除 SPAC 与 unspecified
    keep_sec = sec[sec["sec_type"].isin(["common", "ordinary"]) & ~sec["is_spac"].astype(bool)]
    keep = pd.Index(sorted(set(keep_sec["code"].astype(str)) & set(panel["close_adj"].columns.astype(str))))
    panel = {k: v.loc[:, v.columns.isin(keep)].reindex(columns=keep) for k, v in panel.items()}
    if quick:
        panel = {k: v.loc["2008-01-01":] for k, v in panel.items()}
    # 无成交日（volume = 0 或缺失）一律视为「无行情」：价格沿用前值、反向拆股恰逢无成交会造成虚假收益
    vol = panel["volume"]
    notrade = ~(vol > 0)
    for k in ("close_adj", "open_adj", "close", "open", "amount"):
        panel[k] = panel[k].mask(notrade.reindex_like(panel[k]).fillna(True))
    D = Data()
    D.market = "us"
    D.panel = panel
    D.sec = keep_sec.reset_index(drop=True)
    D.snapshot = snap
    dates = panel["close_adj"].index
    codes = pd.Index([str(c) for c in panel["close_adj"].columns])
    D.dates, D.codes = dates, codes
    n, m = len(dates), len(codes)
    print(f"[us] days={n} codes={m} {dates[0].date()}..{dates[-1].date()}", flush=True)

    def arr(k):
        return panel[k].to_numpy(float)

    D.close = arr("close_adj")
    D.open = arr("open_adj")
    D.close_raw = arr("close")
    D.open_raw = arr("open")
    D.amount = arr("amount")
    D.valid = np.isfinite(D.close) & (D.close > 0)
    D.has_open = D.valid & np.isfinite(D.open) & (D.open > 0)
    D.close_ff = pd.DataFrame(D.close).ffill().to_numpy(float)
    # 美股无涨跌停：一字跌停 / 跌停全为 False；第 9 条的 no_limit_inferred 槽位改放「不复权收盘 < 1 美元」
    D.oneword = np.zeros((n, m), bool)
    D.limit_down = np.zeros((n, m), bool)
    D.nli = D.valid & (D.close_raw < LOW_PRICE)
    D.ind_id = np.full((n, m), -1)
    D.board_id = np.zeros(m, int)          # 美股无涨跌幅制度分板：单一「板块」
    D.board_names = {0: "US"}
    D.status = np.array(["listed"] * m, dtype=object)   # 证券表全部为当前上市
    D.delisted = np.zeros(m, bool)
    D.delist_date = np.array([np.datetime64("NaT")] * m)
    D.delist_pos = np.full(m, -1)
    D.delisting_iv, D.ann = {}, {}
    D.tie = None

    # 日收益（与 L-051 load_data 同式）
    with np.errstate(divide="ignore", invalid="ignore"):
        prev_ok = np.vstack([np.zeros((1, m), bool), D.valid[:-1]])
        prevc = np.vstack([np.full((1, m), np.nan), D.close[:-1]])
        D.rc = np.where(D.valid & prev_ok, D.close / prevc, np.nan) - 1.0
        D.rin_open = np.where(D.has_open, D.close / D.open, np.nan) - 1.0
        cff_prev = np.vstack([np.full((1, m), np.nan), D.close_ff[:-1]])
        r_on = np.where(D.has_open, D.open / cff_prev - 1.0, np.where(D.valid, D.close / cff_prev - 1.0, 0.0))
        r_in = np.where(D.has_open, D.close / D.open - 1.0, 0.0)
        D.r_on = np.nan_to_num(r_on, nan=0.0, posinf=0.0, neginf=0.0)
        D.r_in = np.nan_to_num(r_in, nan=0.0, posinf=0.0, neginf=0.0)

    # 月末底池（规模用成交额中位数排序：不传市值字段，build_universe 全期回退 amount）
    s = pd.Series(np.arange(n), index=dates)
    me_pos = s.groupby([dates.year, dates.month]).max().to_numpy()
    D.me_pos = me_pos
    upanel = {k: panel[k] for k in ("close_adj", "close", "amount", "volume")}
    pos = np.arange(n)
    k_le = np.searchsorted(me_pos, pos, side="right") - 1
    k_lt = np.searchsorted(me_pos, pos, side="left") - 1
    D.pools = {}
    for name, spec in (("broad", BROAD_SPEC), ("large", LARGE_SPEC)):
        uni = build_universe(upanel, dates[me_pos], "us", securities=D.sec, spec=UniverseSpec(**spec))
        U = uni.reindex(columns=panel["close_adj"].columns).to_numpy(bool)
        U_le = np.where((k_le >= 0)[:, None], U[np.clip(k_le, 0, None)], False)
        U_lt = np.where((k_lt >= 0)[:, None], U[np.clip(k_lt, 0, None)], False)
        D.pools[name] = (U_le, U_lt, U, uni.attrs.get("size_screen"))
    D.k_lt = k_lt
    D.U_le, D.U_lt, D.U_me = D.pools["broad"][:3]

    # 特征（注册因子定义）
    feat = {}
    for name in ("vol_60d", "dd_60", "rev_1m"):
        feat[name] = FACTORS[name](panel, dates).reindex(columns=panel["close_adj"].columns).to_numpy(float)
    D.feat = feat
    # 近 30 日内出现过 10 日跌幅 ≤ −25%
    with np.errstate(divide="ignore", invalid="ignore"):
        r10 = np.full((n, m), np.nan)
        ok10 = D.valid[10:] & D.valid[:-10]
        r10[10:] = np.where(ok10, D.close[10:] / D.close[:-10] - 1.0, np.nan)
    crash = (np.isfinite(r10) & (r10 <= -0.25)).astype(np.int32)
    cs = np.vstack([np.zeros((1, m), np.int32), np.cumsum(crash, axis=0)])
    lo = np.clip(pos - 29, 0, None)
    D.recent_crash = (cs[pos + 1] - cs[lo]) > 0
    # t 之前 20 日成交额中位数（滑点分档）
    amt = pd.DataFrame(D.amount)
    D.adv = amt.shift(1).rolling(20, min_periods=10).median().to_numpy(float)
    # 规模代理（对照 / 安慰剂分档）：s−90…s−31 日成交额中位数，完全落在暴跌窗之前
    win = SIZE_LAG_HI - SIZE_LAG_LO + 1
    D.mcap = amt.shift(SIZE_LAG_LO).rolling(win, min_periods=win // 2).median().to_numpy(float)
    # 市值（SEC 总股本 × 收盘，月末行）→ 日度：月末市值 × 复权收盘涨跌（只用于 2010 起市值加权报告项）
    D.mcap_ff = np.full((n, m), np.nan)
    if "mcap_total" in panel:
        mc = panel["mcap_total"].reindex(columns=panel["close_adj"].columns)
        mc = mc.reindex(dates).ffill(limit=25)
        base_c = panel["close_adj"].where(panel["close_adj"].index.isin(mc.dropna(how="all").index))
        base_c = base_c.reindex(dates).ffill(limit=25)
        D.mcap_ff = (mc * D.close_ff / base_c.to_numpy(float)).to_numpy(float)
    return D


def use_pool(D: Data, name: str) -> Data:
    """浅拷贝 D 并换成指定底池（L-051 各函数读 D.U_le / D.U_lt）。"""
    E = Data()
    E.__dict__.update(D.__dict__)
    E.U_le, E.U_lt, E.U_me = D.pools[name][:3]
    E.pool_name = name
    return E
