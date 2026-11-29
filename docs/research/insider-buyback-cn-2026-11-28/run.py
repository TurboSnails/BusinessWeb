#!/usr/bin/env python
"""L-054 主实现：A 股董监高聚集买入（E1）与回购完成（E2）的日历时间组合。

规则只来自同目录 PREREG.md（冻结于提交 c003ea12）；歧义处的读法见 CLARIFY-1.md。

重跑（确定性，约 2 分钟）：
    cd research-py && uv run python ../docs/research/insider-buyback-cn-2026-11-28/run.py
可选参数：
    --sanity-only   只做 PREREG 5.4 的数据核对后退出
    --ledger        把本次评估写入 research-py/factor-ledger/cn.jsonl（正式出数时用一次）
    --no-sens-events 跳过需要重读原始董监高库的敏感性（E1 公告日 K = 3 / 10 / 剔除保守日）
环境变量 L054_CACHE=目录：把合并后的面板（只含 ≤ 2023-10-31）缓存成 npz，只为调试提速，不影响结果。

纪律：价格只经 factorlab.data.load_market 的 explore / validate 模式读取（数据层截在锁箱起点 2023-11-01 之前）；
官方指数 JSON 解析后立即只留 ≤ 2023-10-31 的行。不读 replication/ 目录。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RPY = ROOT / "research-py"
sys.path.insert(0, str(RPY))

from factorlab import data as fdata  # noqa: E402
from factorlab import guard  # noqa: E402
from factorlab.backtest import DEFAULT_COSTS, DEFAULT_SLIPPAGE, quantile_labels, tie_keys  # noqa: E402
from factorlab.universe import _listing_start, build_universe, rolling_median_at  # noqa: E402

CUT = pd.Timestamp("2023-10-31")            # 数据截止（锁箱 2023-11-01 起）
SAMPLE_END = pd.Timestamp("2023-09-28")     # 计划退出日上限（5.2）
FIELDS = ["open_adj", "close_adj", "open", "ref_close", "limit_ratio", "no_limit_inferred",
          "limit_down_oneword", "amount", "mcap_float", "is_st"]
ANN_DAYS = 244
CFG = {
    "E1": dict(H=121, win=("2010-01-01", "2023-09-30"), half="2017-01-01", nw_lag=6, csv="events-e1.csv"),
    "E2": dict(H=242, win=("2019-01-01", "2023-09-30"), half="2021-01-01", nw_lag=12, csv="events-e2.csv"),
}
M_TRADE_COST = 0.0003      # S20 里 M 部分调仓单边
M_HOLD_COST = 0.005        # 按年，逐日计
K_FLOOR = 20
INDEX_DIR = ROOT / "data-raw" / "erp-timing-cn" / "raw"
SHA_EXPECT = {
    "events-e1.csv": "04fd8f719cee57921748a764c1b2bcf6346ea1aa5843474fd295bf6a565c1dad",
    "events-e2.csv": "d93759f5c2975702e658c305ae50d31639f82ab23aff803e5a248731b8b82055",
}


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ================================================================ 数据
class Panel:
    """全截面面板（探索 + 验证两层按列拼接），全部 ≤ 2023-10-31。数组形状 = 交易日 × 代码。"""

    def __init__(self, days, codes, arr, sec, snapshot):
        self.days = pd.DatetimeIndex(days)
        self.codes = pd.Index(codes)
        self.sec = sec
        self.snapshot = snapshot
        self.T, self.N = len(self.days), len(self.codes)
        self.C = arr["close_adj"]
        self.O = arr["open_adj"]
        self.Oraw = arr["open"]
        self.ref = arr["ref_close"]
        self.lr = arr["limit_ratio"]
        self.nolim = arr["no_limit_inferred"]
        self.ldow = arr["limit_down_oneword"]     # 读了但不参与判定（CLARIFY C5）
        self.amt = arr["amount"]
        self.mcap = arr["mcap_float"]
        self.st = arr["is_st"]
        assert self.days.max() <= CUT, "面板含锁箱期数据"
        self.cpos = {c: i for i, c in enumerate(self.codes)}
        self.has = np.isfinite(self.C)
        self.derive()

    def derive(self):
        T, N = self.T, self.N
        has = self.has
        self.Cff = pd.DataFrame(self.C).ffill().to_numpy()
        Cprev = np.vstack([np.full((1, N), np.nan), self.Cff[:-1]])
        self.Cprev = Cprev
        # 有行情但没有开盘价的行（若有）：开盘视同前收
        self.O_eff = np.where(has & np.isfinite(self.O), self.O, np.where(has, Cprev, np.nan))
        with np.errstate(invalid="ignore", divide="ignore"):
            ron = self.O_eff / Cprev - 1
            rin = self.C / self.O_eff - 1
            rday = self.C / Cprev - 1
        self.RON = np.where(has & np.isfinite(ron), ron, 0.0)     # 无行情或无前收 → 0
        self.RIN = np.where(has & np.isfinite(rin), rin, 0.0)
        self.rday_raw = rday
        self.ron_raw = ron
        idx = np.arange(T)[:, None]
        self.last_idx = np.where(has.any(0), (np.where(has, idx, -1)).max(0), -1)
        self.first_idx = np.where(has.any(0), has.argmax(0), T)
        sec = self.sec.drop_duplicates("code").set_index("code").reindex(self.codes)
        self.exchange = sec["exchange"].to_numpy()
        self.delisted = sec["delist_date"].notna().to_numpy()       # 护栏后的证券表：2023-11-01 起退市的已为空
        self.is_shsz = np.isin(self.exchange, ["SSE", "SZSE"])
        # 退市前最后 60 个（该股票自己的）交易日内是否有 ST
        st60 = np.zeros(N, dtype=bool)
        for j in np.flatnonzero(self.delisted):
            rows = np.flatnonzero(has[:, j])
            if len(rows):
                st60[j] = bool(self.st[rows[-60:], j].any())
        self.st60 = st60
        self.dr = np.where(self.delisted & st60, -1.0, 0.0)          # 退市附加收益
        # 开盘能否买 / 卖（5.2）
        with np.errstate(invalid="ignore"):
            up = np.floor(self.ref * (1 + self.lr) * 100 + 0.5 + 1e-9) / 100
            dn = np.floor(self.ref * (1 - self.lr) * 100 + 0.5 + 1e-9) / 100
            judge = ~self.nolim & np.isfinite(self.ref) & np.isfinite(self.lr) & np.isfinite(self.Oraw)
            self.open_limit_up = has & judge & (self.Oraw >= up - 1e-6)
            self.open_limit_dn = has & judge & (self.Oraw <= dn + 1e-6)
        self.buyable = has & ~self.open_limit_up
        self.sellable = has & ~self.open_limit_dn
        self.ym = (self.days.year * 100 + self.days.month).to_numpy()

    def frame(self, a):
        return pd.DataFrame(a, index=self.days, columns=self.codes)


def load_panel() -> Panel:
    cache = os.environ.get("L054_CACHE")
    cfile = Path(cache) / "panel_le_2023-10-31.npz" if cache else None
    if cfile is not None and cfile.exists():
        z = np.load(cfile, allow_pickle=True)
        arr = {f: z[f] for f in FIELDS}
        sec = pd.read_pickle(Path(cache) / "securities_guarded.pkl")
        return Panel(pd.DatetimeIndex(z["days"]), z["codes"], arr, sec, str(z["snapshot"]))
    parts, secs, snap = {}, [], None
    for mode in ("explore", "validate"):
        md = fdata.load_market("cn", FIELDS, mode=mode)
        assert md.visible_end == pd.Timestamp("2023-11-01"), md.visible_end
        parts[mode] = md.panel
        secs.append(md.securities)
        snap = md.snapshot
    days = parts["explore"]["close_adj"].index.union(parts["validate"]["close_adj"].index).sort_values()
    codes = parts["explore"]["close_adj"].columns.append(parts["validate"]["close_adj"].columns)
    assert not codes.duplicated().any()
    order = np.argsort(codes.to_numpy())
    codes = codes[order]
    arr = {}
    for f in FIELDS:
        a = [parts[m][f].reindex(index=days) for m in ("explore", "validate")]
        if f in ("no_limit_inferred", "limit_down_oneword", "is_st"):
            a = [x.to_numpy(dtype=bool, na_value=False) for x in a]
        else:
            a = [x.to_numpy(float) for x in a]
        arr[f] = np.hstack(a)[:, order]
    sec = pd.concat(secs, ignore_index=True)
    del parts
    if cfile is not None:
        cfile.parent.mkdir(parents=True, exist_ok=True)
        np.savez(cfile, days=days.to_numpy(), codes=codes.to_numpy(object), snapshot=snap, **arr)
        sec.to_pickle(Path(cache) / "securities_guarded.pkl")
    return Panel(days, codes, arr, sec, snap)


def load_official(code: str) -> pd.Series:
    """中证官网收盘序列（erp-timing-cn 的本机快照）；解析后立即截到 ≤ 2023-10-31。"""
    j = json.load(open(INDEX_DIR / f"asset_{code}.json", encoding="utf-8"))
    cut = CUT.strftime("%Y-%m-%d")
    rows = [(r["date"], float(r["close"])) for r in j["rows"] if r["date"] <= cut]
    del j
    s = pd.Series([v for _, v in rows], index=pd.DatetimeIndex([d for d, _ in rows]), name=code)
    assert s.index.max() <= CUT
    return s


# ================================================================ 市场组合
def market_series(P: Panel, delist_hit: bool = True, top_n: int | None = None, member: np.ndarray | None = None,
                  equal: bool = False, shsz_only: bool = True) -> dict:
    """沪深全部有行情的 A 股，前收流通市值加权，每日再平衡（5.4）。返回日收益 R、隔夜 Ron、日内 Rin。
    member：额外的成分限制（T × N，取前一交易日的值）；equal：等权。"""
    T, N = P.T, P.N
    W = pd.DataFrame(np.where(P.mcap > 0, P.mcap, np.nan)).ffill().to_numpy()
    Wprev = np.vstack([np.full((1, N), np.nan), W[:-1]])
    mem = P.has & np.isfinite(P.Cprev) & np.isfinite(Wprev)
    if shsz_only:
        mem &= P.is_shsz[None, :]
    if member is not None:
        mem &= np.vstack([np.zeros((1, N), bool), member[:-1]])
    rd = np.where(mem, P.rday_raw, 0.0)
    ro = np.where(mem, np.where(np.isfinite(P.ron_raw), P.ron_raw, 0.0), 0.0)
    if delist_hit:
        hit = np.zeros((T, N), dtype=bool)
        j = np.flatnonzero(P.delisted & (P.dr < 0) & (P.last_idx >= 0))
        hit[P.last_idx[j], j] = True
        rd = np.where(hit & mem, -1.0, rd)
    w = np.where(mem, Wprev, 0.0)
    if top_n is not None:
        keep = np.zeros_like(mem)
        for t in range(T):
            k = np.flatnonzero(mem[t])
            if len(k) > top_n:
                k = k[np.argsort(-w[t, k], kind="stable")[:top_n]]
            keep[t, k] = True
        w = np.where(keep, w, 0.0)
    if equal:
        w = (w > 0).astype(float)
    tot = w.sum(1)
    with np.errstate(invalid="ignore", divide="ignore"):
        R = np.where(tot > 0, (w * rd).sum(1) / tot, 0.0)
        Ron = np.where(tot > 0, (w * ro).sum(1) / tot, 0.0)
    Rin = (1 + R) / (1 + Ron) - 1
    return {"R": R, "Ron": Ron, "Rin": Rin, "n": (w > 0).sum(1)}


# ================================================================ 统计
def perf(r: np.ndarray, days: pd.DatetimeIndex) -> dict:
    """年化（244）、最大回撤与峰谷日期（factorlab perf_stats 的算法）。"""
    r = np.asarray(r, float)
    nav = np.cumprod(1 + r)
    peak_run = np.maximum.accumulate(nav)
    dd = nav / peak_run - 1
    it = int(np.argmin(dd))
    ip = int(np.argmax(nav[: it + 1]))
    vol = float(np.std(r, ddof=1) * math.sqrt(ANN_DAYS))
    ann = float(nav[-1] ** (ANN_DAYS / len(r)) - 1)
    return {"ann": ann, "mdd": float(dd[it]), "peak": str(days[ip].date()), "trough": str(days[it].date()),
            "vol": vol, "sharpe": float(np.mean(r) / np.std(r, ddof=1) * math.sqrt(ANN_DAYS)),
            "calmar": float(ann / abs(dd[it])) if dd[it] < 0 else float("nan"), "days": int(len(r))}


def monthly(r: np.ndarray, days: pd.DatetimeIndex) -> pd.Series:
    s = pd.Series(np.log1p(np.asarray(r, float)), index=days)
    return np.expm1(s.groupby([days.year, days.month]).sum())


def nw_mean(x, lag: int) -> dict:
    """均值的 Newey–West t（Bartlett 核，无小样本修正）与单边 p（正态）。"""
    x = np.asarray(x, float)
    x = x[np.isfinite(x)]
    n = len(x)
    if n < 3 or np.std(x) == 0:
        return {"mean": float(np.mean(x)) if n else float("nan"), "t": float("nan"), "p": float("nan"), "months": int(n)}
    m = x.mean()
    e = x - m
    v = float(e @ e) / n
    for j in range(1, min(lag, n - 1) + 1):
        v += 2 * (1 - j / (lag + 1)) * float(e[j:] @ e[:-j]) / n
    se = math.sqrt(v / n)
    t = m / se
    p = 0.5 * math.erfc(t / math.sqrt(2))
    return {"mean": float(m), "t": float(t), "p": float(p), "months": int(n)}


# ================================================================ 数据核对（5.4）
def sanity(P: Panel, M: dict) -> tuple[dict, dict]:
    d0, d1 = pd.Timestamp(CFG["E1"]["win"][0]), pd.Timestamp(CFG["E1"]["win"][1])
    win = (P.days >= d0) & (P.days <= d1)
    wd = P.days[win]
    top = market_series(P, top_n=300)
    h300, h985 = load_official("H00300"), load_official("H00985")

    def off_monthly(s):
        me = s.groupby([s.index.year, s.index.month]).last()
        r = me / me.shift(1) - 1
        return r.loc[(d0.year, d0.month):(d1.year, d1.month)]

    def off_ann(s):
        base = s[s.index < wd[0]].iloc[-1]
        last = s[s.index <= wd[-1]].iloc[-1]
        return float((last / base) ** (ANN_DAYS / len(wd)) - 1)

    def off_daily(s):
        x = s.reindex(P.days.union(s.index)).ffill().reindex(P.days)
        return (x / x.shift(1) - 1).to_numpy()[win]

    m_top, m_M = monthly(top["R"][win], wd), monthly(M["R"][win], wd)
    o300, o985 = off_monthly(h300), off_monthly(h985)
    assert len(m_top) == len(o300) == len(o985) == 165, (len(m_top), len(o300), len(o985))
    c300 = float(np.corrcoef(m_top.to_numpy(), o300.to_numpy())[0, 1])
    c985 = float(np.corrcoef(m_M.to_numpy(), o985.to_numpy())[0, 1])
    ann_M = perf(M["R"][win], wd)["ann"]
    ann_985 = off_ann(h985)
    out = {"top300_vs_H00300_corr": c300, "M_vs_H00985_corr": c985, "M_minus_H00985_ann": float(ann_M - ann_985),
           "H00985_is_total_return": True}
    extra = {"window": [str(wd[0].date()), str(wd[-1].date())], "months": 165, "trading_days": int(len(wd)),
             "M_ann": ann_M, "H00985_ann": ann_985, "top300_ann": perf(top["R"][win], wd)["ann"],
             "H00300_ann": off_ann(h300),
             "top300_minus_H00300_ann": float(perf(top["R"][win], wd)["ann"] - off_ann(h300)),
             "M_constituents_mean": float(M["n"][win].mean()),
             "pass_a": bool(c300 >= 0.98), "pass_b": bool(c985 >= 0.98 and abs(ann_M - ann_985) <= 0.03),
             "official_rows_le_cut": {"H00300": int(len(h300)), "H00985": int(len(h985))},
             "official_last_date": str(h985.index.max().date())}
    daily = {"top300": top, "H00300_daily": off_daily(h300), "H00985_daily": off_daily(h985)}
    return out, {"extra": extra, "series": daily, "h300": h300, "h985": h985}


# ================================================================ 股票池、成本
def build_pool(P: Panel, i0: int) -> np.ndarray:
    """5.1 的股票池（T × N，i0 之前的行为 False）。"""
    panel = {"close_adj": P.frame(P.C), "amount": P.frame(P.amt), "mcap_float": P.frame(P.mcap)}
    dates = P.days[i0:]
    U = build_universe(panel, dates, "cn", P.sec)
    assert U.attrs["size_screen"]["amount"] == 0, U.attrs
    start = _listing_start(panel, P.codes, P.sec)
    age = (dates.to_numpy()[:, None] - start.to_numpy()[None, :]) / np.timedelta64(1, "D")
    ok = U.to_numpy() & ~P.st[i0:] & (age >= 365)
    out = np.zeros((P.T, P.N), dtype=bool)
    out[i0:] = ok
    P.pool_base = np.zeros((P.T, P.N), dtype=bool)
    P.pool_base[i0:] = U.to_numpy()
    P.list_start = start
    return out


def build_costs(P: Panel, i0: int):
    adv = rolling_median_at(P.frame(P.amt), P.days[i0:], 20).to_numpy(float)
    slip = np.full((P.T, P.N), np.nan)
    slip[i0:] = DEFAULT_SLIPPAGE["cn"].rate(adv)
    fees = np.array([DEFAULT_COSTS["cn"].rates(d) for d in P.days])
    P.slip, P.fee_buy, P.fee_sell = slip, fees[:, 0], fees[:, 1]


# ================================================================ 事件日程（5.1、5.2）
def schedule(P: Panel, pool: np.ndarray, ev: pd.DataFrame, H: int, w0: int, entry_idx: np.ndarray | None = None) -> pd.DataFrame:
    """每个事件：信号日、是否入池、实际入场 / 退出。entry_idx 给出时用它作名义入场日序号（敏感性用）。"""
    days, T = P.days, P.T
    rows = []
    for k, r in enumerate(ev.itertuples(index=False)):
        ci = P.cpos.get(r.code, -1)
        ie0 = int(days.searchsorted(pd.Timestamp(r.event_date), side="right")) if entry_idx is None else int(entry_idx[k])
        s = ie0 - 1
        d = dict(code=r.code, event_date=r.event_date, ci=ci, s=s, e0=ie0, in_pool=False, status="", a=-1, px=-1,
                 end_type="", end=-1, pool_fail="")
        nominal_px = ie0 + H
        nominal_ok = nominal_px < T and days[nominal_px] <= SAMPLE_END and nominal_px >= w0
        if ci < 0 or s < 0 or ie0 >= T:
            d["status"], d["pool_fail"], d["nominal_in_window"] = "out_of_universe", "no_data", bool(nominal_ok)
            rows.append(d)
            continue
        d["in_pool"] = bool(pool[s, ci])
        if not d["in_pool"]:
            why = []
            if not P.has[s, ci]:
                why.append("suspended_on_signal_day")
            elif P.st[s, ci]:
                why.append("st")
            elif (days[s] - P.list_start.iloc[ci]).days < 365:
                why.append("listed_lt_365d")
            elif not P.pool_base[s, ci]:
                why.append("small_or_illiquid_or_new")
            d["pool_fail"] = ",".join(why) or "other"
        a = -1
        for j in range(6):
            if ie0 + j < T and P.buyable[ie0 + j, ci]:
                a = ie0 + j
                break
        d["a"] = a
        if a < 0:
            d["status"] = "abandoned" if d["in_pool"] else "out_of_universe"
            d["nominal_in_window"] = bool(nominal_ok)
            rows.append(d)
            continue
        px = a + H
        d["px"] = px
        if px < T:
            b = -1
            sell = np.flatnonzero(P.sellable[px:, ci])
            if len(sell):
                b = px + int(sell[0])
            if b >= 0:
                d["end_type"], d["end"] = "sell", b
            elif P.delisted[ci]:
                d["end_type"], d["end"] = "delist", int(P.last_idx[ci])
            else:
                d["end_type"], d["end"] = "mark", T - 1
        elif P.delisted[ci] and P.last_idx[ci] < T - 1:
            d["end_type"], d["end"] = "delist", int(P.last_idx[ci])
        else:
            d["end_type"], d["end"] = "mark", T - 1
        ok_cut = px < T and days[px] <= SAMPLE_END
        in_win = d["end"] >= w0
        d["actual_in_window"] = bool(ok_cut and in_win)
        d["nominal_in_window"] = bool(nominal_ok)
        if not d["in_pool"]:
            d["status"] = "out_of_universe"
        else:
            d["status"] = "used" if (ok_cut and in_win) else ("cut_sample_end" if not ok_cut else "before_window")
        rows.append(d)
    out = pd.DataFrame(rows)
    for c in ev.columns:
        if c not in out:
            out[c] = ev[c].to_numpy()
    return out


# ================================================================ 事件与配对组的价值曲线（6.1、6.2）
def month_checkpoints(P: Panel, a: int, tc_last: int) -> np.ndarray:
    """[a, tc_last] 内每个自然月的最后一个交易日序号。"""
    ym = P.ym[a: tc_last + 1]
    last = np.flatnonzero(np.append(ym[1:] != ym[:-1], True))
    return a + last


def event_paths(P: Panel, pool: np.ndarray, sch: pd.DataFrame, keys: np.ndarray, slip_mult: float = 1.0,
                costs: bool = True, delist_hit: bool = True, need_group: bool = True) -> tuple[pd.DataFrame, pd.DataFrame]:
    """对已入场的事件算：逐月（事件收益、配对组收益）与整段买入持有收益。
    返回（月度记录，事件级记录）。"""
    mrec, erec = [], []
    dr = P.dr if delist_hit else np.zeros(P.N)
    cm = 1.0 if costs else 0.0
    qcache: dict[int, tuple] = {}
    for k, r in enumerate(sch.itertuples(index=False)):
        if r.a < 0:
            continue
        ci, a, et, end = r.ci, r.a, r.end_type, r.end
        tc_last = end - 1 if et == "sell" else end
        cps = month_checkpoints(P, a, tc_last)
        fb = cm * (P.fee_buy[a] + P.slip[a, ci] * slip_mult)
        base = (1 - fb) / P.O_eff[a, ci]
        v_close = base * P.Cff[cps, ci]
        if et == "sell":
            fs = cm * (P.fee_sell[end] + P.slip[end, ci] * slip_mult)
            v_fin = base * P.O_eff[end, ci] * (1 - fs)
        elif et == "delist":
            v_fin = base * P.Cff[end, ci] * (1 + dr[ci])
        else:
            v_fin = base * P.Cff[end, ci]
        ym_end = P.ym[end]
        # ---- 配对组
        g_close = g_fin = None
        n_members = 0
        if need_group and r.in_pool:
            s = r.s
            if s not in qcache:
                pm = pool[s]
                mc = np.where(pm, P.mcap[s], np.nan)
                ret = np.where(pm, P.Cff[s] / P.Cff[s - 120] - 1 if s >= 120 else np.nan, np.nan)
                qcache[s] = (quantile_labels(mc, keys, 5), quantile_labels(ret, keys, 5))
            qm, qr = qcache[s]
            if np.isfinite(qm[ci]) and np.isfinite(qr[ci]):
                J = np.flatnonzero((qm == qm[ci]) & (qr == qr[ci]) & P.has[a])
                J = J[J != ci]
                n_members = len(J)
                if n_members:
                    fbj = cm * (P.fee_buy[a] + P.slip[a, J] * slip_mult)
                    bj = (1 - fbj) / P.O_eff[a, J]
                    # 成员持有期内退市：最后一行之后价值 ×(1 + dr)
                    lj = P.last_idx[J]
                    dead = P.delisted[J] & (lj <= tc_last)
                    mult = np.where(dead[None, :] & (cps[:, None] >= lj[None, :]), 1 + dr[J][None, :], 1.0)
                    g_close = (bj[None, :] * P.Cff[cps][:, J] * mult).mean(1)
                    if et == "sell":
                        fsj = cm * (P.fee_sell[end] + P.slip[end, J] * slip_mult)
                        hasb = P.has[end, J]
                        fin = np.where(hasb, bj * P.O_eff[end, J] * (1 - fsj),
                                       np.where(dead, bj * P.Cff[end - 1, J] * (1 + dr[J]),
                                                bj * P.Cff[end - 1, J] * (1 - fsj)))
                    else:
                        fin = bj * P.Cff[end, J] * np.where(dead, 1 + dr[J], 1.0)
                    g_fin = float(fin.mean())
        # ---- 逐月
        months = list(P.ym[cps])
        vals = list(v_close)
        gvals = list(g_close) if g_close is not None else None
        if months[-1] != ym_end:        # 退出在下一个月的第一个交易日开盘
            months.append(ym_end)
            vals.append(v_fin)
            if gvals is not None:
                gvals.append(g_fin)
        else:
            vals[-1] = v_fin
            if gvals is not None:
                gvals[-1] = g_fin
        prev_v, prev_g = 1.0, 1.0
        for i, m in enumerate(months):
            er = vals[i] / prev_v - 1 if prev_v > 0 else 0.0
            gr = (gvals[i] / prev_g - 1) if gvals is not None else np.nan
            mrec.append((k, int(m), er, gr))
            prev_v = vals[i]
            if gvals is not None:
                prev_g = gvals[i]
        erec.append((k, float(v_fin - 1), float(g_fin - 1) if g_fin is not None else np.nan, n_members))
    mdf = pd.DataFrame(mrec, columns=["k", "ym", "ev_ret", "grp_ret"])
    edf = pd.DataFrame(erec, columns=["k", "bh_ev", "bh_grp", "n_members"]).set_index("k")
    return mdf, edf


def ct_table(mdf: pd.DataFrame, ks, ym_lo: int, ym_hi: int) -> pd.DataFrame:
    """CT_m（月超额的等权平均）与当月在持事件数。只取有配对组的事件。"""
    d = mdf[mdf.k.isin(ks) & mdf.grp_ret.notna() & (mdf.ym >= ym_lo) & (mdf.ym <= ym_hi)]
    g = (d.ev_ret - d.grp_ret).groupby(d.ym)
    return pd.DataFrame({"ct": g.mean(), "n": g.size(), "ev": d.ev_ret.groupby(d.ym).mean(),
                         "grp": d.grp_ret.groupby(d.ym).mean()}).sort_index()


# ================================================================ S20 模拟（5.3、5.5）
def simulate(P: Panel, sch: pd.DataFrame, M: dict, i_start: int, K: float = K_FLOOR, slip_mult: float = 1.0,
             costs: bool = True, as_M: np.ndarray | None = None, delist_hit: bool = True) -> dict:
    """sch：已入场、要进组合的事件（列 ci、a、end_type、end）。返回从 i_start 起的日净收益等。"""
    ci = sch.ci.to_numpy(int)
    a = sch.a.to_numpy(int)
    end = sch.end.to_numpy(int)
    et = sch.end_type.to_numpy()
    n_ev = len(sch)
    as_M = np.zeros(n_ev, bool) if as_M is None else np.asarray(as_M, bool)
    is_sell, is_del = et == "sell", et == "delist"
    leave = np.where(is_sell, end, np.where(is_del, end + 1, P.T + 5))   # 离开在持集合的那天（开盘）
    dr = (P.dr if delist_hit else np.zeros(P.N))[ci]
    cm = 1.0 if costs else 0.0
    T = P.T
    by_enter, by_leave, by_del = {}, {}, {}
    for k in range(n_ev):
        by_enter.setdefault(a[k], []).append(k)
        by_leave.setdefault(leave[k], []).append(k)
        if is_del[k]:
            by_del.setdefault(end[k], []).append(k)
    w = np.zeros(n_ev)
    active = np.zeros(n_ev, bool)
    wM = 1.0
    net = np.zeros(T - i_start)
    n_act = np.zeros(T - i_start, int)
    ev_w = np.zeros(T - i_start)
    turn = np.zeros(T - i_start)
    cost_s = np.zeros(T - i_start)
    hold_c = M_HOLD_COST / ANN_DAYS * cm
    for t in range(i_start, T):
        idx = np.flatnonzero(active & ~as_M)
        # 1. 隔夜
        g1 = 0.0
        if len(idx):
            r = P.RON[t, ci[idx]]
            g1 = float(w[idx] @ r)
        g1 += wM * M["Ron"][t]
        if len(idx):
            w[idx] = w[idx] * (1 + r) / (1 + g1)
        wM = wM * (1 + M["Ron"][t]) / (1 + g1)
        # 2. 开盘调仓（在持集合有变化时）
        cost = 0.0
        ent, lev = by_enter.get(t, []), by_leave.get(t, [])
        if ent or lev:
            w_old = w.copy()
            for k in lev:
                active[k] = False
            for k in ent:
                active[k] = True
            n = int(active.sum())
            tgt = 1.0 / max(n, K) if n else 0.0
            real = active & ~as_M
            w_new = np.where(real, tgt, 0.0)
            wM_new = 1.0 - w_new.sum()
            dw = w_new - w_old
            tr = np.flatnonzero(dw != 0)
            if len(tr):
                free = is_del[tr] & (leave[tr] == t)                 # 退市离场：不是交易，不收成本
                sl = P.slip[t, ci[tr]] * slip_mult
                rate = np.where(dw[tr] > 0, P.fee_buy[t] + sl, P.fee_sell[t] + sl)
                cost += float((np.abs(dw[tr]) * rate * ~free).sum()) * cm
                turn[t - i_start] = float(np.abs(dw[tr][~free]).sum())
            cost += abs(wM_new - wM) * M_TRADE_COST * cm
            turn[t - i_start] += abs(wM_new - wM)
            w, wM = w_new, wM_new
        idx = np.flatnonzero(active & ~as_M)
        n_act[t - i_start] = int(active.sum())
        ev_w[t - i_start] = float(w[idx].sum()) if len(idx) else 0.0
        # 3. 日内
        g2 = 0.0
        if len(idx):
            r = P.RIN[t, ci[idx]]
            g2 = float(w[idx] @ r)
        g2 += wM * M["Rin"][t]
        if len(idx):
            w[idx] = w[idx] * (1 + r) / (1 + g2)
        wM = wM * (1 + M["Rin"][t]) / (1 + g2)
        # 4. 当日是最后一个交易日的退市股
        g3 = 0.0
        for k in by_del.get(t, []):
            if active[k] and not as_M[k] and dr[k] != 0:
                g3 += w[k] * dr[k]
                w[k] = w[k] * (1 + dr[k])
        if g3 != 0:
            w /= (1 + g3)
            wM /= (1 + g3)
        # 5. M 的持有成本
        ch = wM * hold_c
        if ch:
            wM = wM * (1 - hold_c) / (1 - ch)
            w /= (1 - ch)
        net[t - i_start] = (1 + g1) * (1 - cost) * (1 + g2) * (1 + g3) * (1 - ch) - 1
        cost_s[t - i_start] = cost + ch
    return {"net": net, "n_active": n_act, "event_weight": ev_w, "turnover": turn, "cost": cost_s, "i_start": i_start}


def win_perf(P: Panel, sim_net: np.ndarray, i_start: int, win) -> dict:
    d0, d1 = pd.Timestamp(win[0]), pd.Timestamp(win[1])
    m = (P.days >= d0) & (P.days <= d1)
    return perf(sim_net[m[i_start:]], P.days[m])


def core(p: dict) -> dict:
    return {k: p[k] for k in ("ann", "mdd", "peak", "trough")}




# ================================================================ 一个事件表的完整评估
class Run:
    """事件表 → 日程 → 价值曲线。"""

    def __init__(self, P, pool, keys, ev, H, win, lag, entry_idx=None):
        self.P, self.pool, self.keys, self.H, self.win, self.lag = P, pool, keys, H, win, lag
        d0, d1 = pd.Timestamp(win[0]), pd.Timestamp(win[1])
        self.w0 = int(P.days.searchsorted(d0, side="left"))
        self.w1 = int(P.days.searchsorted(d1, side="right")) - 1
        self.ym_lo, self.ym_hi = d0.year * 100 + d0.month, d1.year * 100 + d1.month
        self.sch = schedule(P, pool, ev.reset_index(drop=True), H, self.w0, entry_idx)
        self.used = (self.sch.status == "used").to_numpy()
        self._paths = {}

    def paths(self, slip_mult=1.0, costs=True, delist_hit=True):
        key = (slip_mult, costs, delist_hit)
        if key not in self._paths:
            self._paths[key] = event_paths(self.P, self.pool, self.sch, self.keys, slip_mult, costs, delist_hit)
        return self._paths[key]

    def ct(self, mask=None, **kw) -> pd.DataFrame:
        m = self.used if mask is None else (self.used & np.asarray(mask))
        return ct_table(self.paths(**kw)[0], self.sch.index[m], self.ym_lo, self.ym_hi)

    def ct_stats(self, mask=None, **kw) -> dict:
        return nw_mean(self.ct(mask, **kw).ct.to_numpy(), self.lag)

    def bhar(self, mask=None, **kw) -> dict:
        m = self.used if mask is None else (self.used & np.asarray(mask))
        e = self.paths(**kw)[1].reindex(self.sch.index[m])
        x = (e.bh_ev - e.bh_grp).dropna()
        return {"n": int(len(x)), "mean": float(x.mean()) if len(x) else float("nan"),
                "median": float(x.median()) if len(x) else float("nan"),
                "event_mean": float(e.bh_ev.mean()) if len(e) else float("nan"),
                "group_mean": float(e.bh_grp.mean()) if len(e) else float("nan")}

    def sim(self, M, i0, mask=None, **kw) -> dict:
        m = self.used if mask is None else (self.used & np.asarray(mask))
        as_M = kw.pop("as_M", None)
        sub = self.sch[m]
        if as_M is not None:
            as_M = np.asarray(as_M)[m]
        s = simulate(self.P, sub, M, i0, as_M=as_M, **kw)
        s["perf"] = win_perf(self.P, s["net"], i0, self.win)
        return s

    def summary(self, M, i0, mask=None, sims=True, **kw) -> dict:
        m = self.used if mask is None else (self.used & np.asarray(mask))
        out = {"n_used": int(m.sum()), "ct_all": self.ct_stats(mask, **kw),
               "ct_validate": self.ct_stats(m & (self.sch.split == "validate").to_numpy(), **kw),
               "bhar": self.bhar(mask, **kw)}
        if sims:
            out["S20"] = core(self.sim(M, i0, mask, **kw)["perf"])
        return out


def split_of(codes) -> np.ndarray:
    return np.where([guard.code_bucket(c) < 0.7 for c in codes], "explore", "validate")


def capm(y: np.ndarray, x: np.ndarray) -> dict:
    X = np.column_stack([np.ones(len(x)), x])
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    return {"alpha_monthly": float(b[0]), "beta": float(b[1]), "months": int(len(y))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sanity-only", action="store_true")
    ap.add_argument("--ledger", action="store_true")
    ap.add_argument("--no-sens-events", action="store_true")
    args = ap.parse_args()
    for f, h in SHA_EXPECT.items():
        assert sha256_file(HERE / f) == h, f"{f} 与冻结的校验值不符"
    P = load_panel()
    print(f"面板 {P.T} 个交易日 × {P.N} 只，{P.days[0].date()} 至 {P.days[-1].date()}；快照 {P.snapshot}", flush=True)
    M = market_series(P)

    # ---------------- 1. 数据核对（5.4），不通过就停
    san, san_x = sanity(P, M)
    print("数据核对：", json.dumps(san, ensure_ascii=False), json.dumps(san_x["extra"], ensure_ascii=False), flush=True)
    ok = san_x["extra"]["pass_a"] and san_x["extra"]["pass_b"]
    if not ok:
        json.dump({"sanity": san, "sanity_extra": san_x["extra"], "stopped": "数据核对未通过，未计算事件收益"},
                  open(HERE / "results.json", "w"), ensure_ascii=False, indent=1)
        print("数据核对未通过，停止。")
        return
    if args.sanity_only:
        return

    # ---------------- 2. 股票池、成本
    i0 = int(P.days.searchsorted(pd.Timestamp("2007-01-01")))
    pool = build_pool(P, i0)
    build_costs(P, i0)
    keys = tie_keys(P.codes)
    M_nohit = market_series(P, delist_hit=False)
    days = P.days

    def mperf(Mx, win):
        m = (days >= pd.Timestamp(win[0])) & (days <= pd.Timestamp(win[1]))
        return perf(Mx["R"][m], days[m])

    def mperf_arr(r, win):
        m = (days >= pd.Timestamp(win[0])) & (days <= pd.Timestamp(win[1]))
        return perf(np.asarray(r)[m], days[m])

    results = {"sanity": san}
    report = {"sanity_extra": san_x["extra"]}
    runs, evs = {}, {}
    ct_out = []
    for X, cfg in CFG.items():
        ev = pd.read_csv(HERE / cfg["csv"], dtype={"code": str})
        assert (split_of(ev.code) == ev.split.to_numpy()).all(), "事件表的 split 与 code_bucket 不一致"
        R = Run(P, pool, keys, ev, cfg["H"], cfg["win"], cfg["nw_lag"])
        runs[X], evs[X] = R, ev
        sch = R.sch
        used = R.used
        exp = (sch.split == "explore").to_numpy()
        val = (sch.split == "validate").to_numpy()
        niw = sch.nominal_in_window.to_numpy(bool)
        n_out = int(((sch.status == "out_of_universe") & niw).sum())
        n_ab = int(((sch.status == "abandoned") & niw).sum())
        n_used = int(used.sum())
        events = {"csv_total": int(len(ev)), "in_window": n_out + n_ab + n_used, "out_of_universe": n_out,
                  "abandoned": n_ab, "used": n_used, "used_explore": int((used & exp).sum()),
                  "used_validate": int((used & val).sum())}
        half_ym = int(cfg["half"][:4]) * 100 + int(cfg["half"][5:7])
        ct_all, ct_exp, ct_val = R.ct(), R.ct(exp), R.ct(val)
        ct = {"all": nw_mean(ct_all.ct.to_numpy(), R.lag), "explore": nw_mean(ct_exp.ct.to_numpy(), R.lag),
              "validate": nw_mean(ct_val.ct.to_numpy(), R.lag),
              "first_half_mean": float(ct_all.ct[ct_all.index < half_ym].mean()),
              "second_half_mean": float(ct_all.ct[ct_all.index >= half_ym].mean())}
        for nm, tab in (("all", ct_all), ("explore", ct_exp), ("validate", ct_val)):
            ct_out.append(tab.assign(candidate=X, sample=nm).reset_index())
        pm = mperf(M, cfg["win"])
        s_all = R.sim(M, i0)
        s_val = R.sim(M, i0, val)
        s_2x = R.sim(M, i0, slip_mult=2.0)
        port = {"M": core(pm), "S20": core(s_all["perf"]), "S20_val": core(s_val["perf"]),
                "S20_slip2x": {"ann": s_2x["perf"]["ann"]}}
        if X == "E1":
            in15 = sch.event_date.between("2015-07-01", "2015-12-31").to_numpy()
            assert (in15 == sch.in_2015H2.to_numpy(bool)).all()
            ct["ex2015H2_mean"] = float(R.ct(~in15).ct.mean())
            s_ex = R.sim(M, i0, as_M=in15)
            port["S20_ex2015H2"] = core(s_ex["perf"])
            port = {k: port[k] for k in ("M", "S20", "S20_val", "S20_ex2015H2", "S20_slip2x")}
        ab_ratio = n_ab / (n_ab + n_used) if (n_ab + n_used) else float("nan")
        results[X] = {"events": events, "ct": ct, "holm_p_validate": None, "portfolio": port, "abandon_ratio": float(ab_ratio)}
        # ---- 报告：事件、度量
        wmask = (days >= pd.Timestamp(cfg["win"][0])) & (days <= pd.Timestamp(cfg["win"][1]))
        yrs = wmask.sum() / ANN_DAYS
        s_nc = R.sim(M, i0, costs=False)
        e_used = R.paths()[1].reindex(sch.index[used])
        cal = pd.to_datetime(sch.event_date)
        csv_entry = pd.to_datetime(ev.entry_day) if "entry_day" in ev else None
        e0_day = pd.Series([days[i] if 0 <= i < P.T else pd.NaT for i in sch.e0])
        mm = monthly(M["R"][wmask], days[wmask])
        mm.index = [y * 100 + m for y, m in mm.index]
        report[X] = {
            "events_detail": {
                "status_counts_all_csv": sch.status.value_counts().to_dict(),
                "pool_fail_reasons_in_window": sch[(sch.status == "out_of_universe") & niw].pool_fail.value_counts().to_dict(),
                "pool_fail_reasons_all_csv": sch[~sch.in_pool].pool_fail.value_counts().to_dict(),
                "st_on_signal_day_by_prices_is_st": int((sch.pool_fail == "st").sum()),
                "entry_deferred_days_used": (sch[used].a - sch[used].e0).value_counts().sort_index().to_dict(),
                "end_type_used": sch[used].end_type.value_counts().to_dict(),
                "exit_deferred_used": int((sch[used].end_type.eq("sell") & (sch[used].end > sch[used].px)).sum()),
                "delisted_in_hold_used": int((sch[used].end_type == "delist").sum()),
                "delisted_in_hold_used_minus100": int(((sch[used].end_type == "delist") & (P.dr[sch[used].ci] < 0)).sum()),
                "no_matched_group_used": int(e_used.bh_grp.isna().sum()),
                "matched_group_size_mean": float(e_used.n_members.mean()),
                "matched_group_size_min": int(e_used.n_members.min()),
                "csv_entry_day_mismatch": int((csv_entry.to_numpy() != e0_day.to_numpy()).sum()) if csv_entry is not None else None,
                "first_event_used": str(cal[used].min().date()), "last_event_used": str(cal[used].max().date()),
                "events_before_window_start_used": int((used & (cal < pd.Timestamp(cfg["win"][0])).to_numpy()).sum()),
            },
            "ct_extra": {
                "all_n_weighted_mean": float((ct_all.ct * ct_all.n).sum() / ct_all.n.sum()),
                "validate_n_weighted_mean": float((ct_val.ct * ct_val.n).sum() / ct_val.n.sum()),
                "mean_events_in_hold": {"all": float(ct_all.n.mean()), "explore": float(ct_exp.n.mean()), "validate": float(ct_val.n.mean())},
                "median_events_in_hold_validate": float(ct_val.n.median()),
                "ct_monthly_std": {"all": float(ct_all.ct.std(ddof=1)), "validate": float(ct_val.ct.std(ddof=1))},
                "capm_event_portfolio_vs_M": capm(ct_all.ev.to_numpy(), mm.reindex(ct_all.index).to_numpy()),
                "capm_matched_portfolio_vs_M": capm(ct_all.grp.to_numpy(), mm.reindex(ct_all.index).to_numpy()),
                "event_portfolio_monthly_mean": float(ct_all.ev.mean()), "matched_portfolio_monthly_mean": float(ct_all.grp.mean()),
                "M_monthly_mean": float(mm.reindex(ct_all.index).mean()),
                "bhar": {"all": R.bhar(), "explore": R.bhar(exp), "validate": R.bhar(val)},
            },
            "portfolio_extra": {
                nm: {**{k: s["perf"][k] for k in ("vol", "sharpe", "calmar")},
                     "mean_event_weight": float(s["event_weight"][wmask[i0:]].mean()),
                     "mean_events_in_hold": float(s["n_active"][wmask[i0:]].mean()),
                     "share_days_lt_20_events": float((s["n_active"][wmask[i0:]] < K_FLOOR).mean()),
                     "turnover_one_way_per_year": float(s["turnover"][wmask[i0:]].sum() / 2 / yrs),
                     "cost_per_year": float(s["cost"][wmask[i0:]].sum() / yrs)}
                for nm, s in (("S20", s_all), ("S20_val", s_val))},
            "M_extra": {k: pm[k] for k in ("vol", "sharpe", "calmar", "days")},
            "S20_no_cost": core(s_nc["perf"]),
            "cost_drag_ann": float(s_nc["perf"]["ann"] - s_all["perf"]["ann"]),
        }
        runs[X + "_sims"] = {"S20": s_all, "S20_val": s_val}
        print(X, json.dumps(results[X], ensure_ascii=False), flush=True)

    # ---------------- 3. Holm、门槛、结论
    pv = [results[X]["ct"]["validate"]["p"] for X in ("E1", "E2")]
    adj, _ = guard.holm(pv)
    for X, pa in zip(("E1", "E2"), adj):
        r = results[X]
        r["holm_p_validate"] = float(pa)
        c, p = r["ct"], r["portfolio"]
        g = {"G1": bool(c["validate"]["mean"] > 0 and pa < 0.05),
             "G2": bool(c["explore"]["mean"] > 0 and c["validate"]["mean"] >= 0.5 * c["explore"]["mean"]),
             "G3": bool(p["S20"]["ann"] > p["M"]["ann"] and p["S20_val"]["ann"] > p["M"]["ann"]),
             "G4": bool(p["S20"]["mdd"] > p["M"]["mdd"] and p["S20_val"]["mdd"] > p["M"]["mdd"]),
             "G5": bool(c["first_half_mean"] > 0 and c["second_half_mean"] > 0),
             "G6": bool(r["abandon_ratio"] <= 0.10 and p["S20_slip2x"]["ann"] > p["M"]["ann"])}
        if X == "E1":
            g["G5"] = bool(g["G5"] and p["S20_ex2015H2"]["ann"] > p["M"]["ann"] and p["S20_ex2015H2"]["mdd"] >= p["M"]["mdd"]
                           and c["ex2015H2_mean"] > 0)
        r["gates"] = g
        r["verdict"] = "通过" if all(g.values()) else "不通过"
        results[X] = {k: r[k] for k in ("events", "ct", "holm_p_validate", "portfolio", "abandon_ratio", "gates", "verdict")}

    # ---------------- 4. 报告项
    R1, R2 = runs["E1"], runs["E2"]
    off = san_x["series"]
    pool_ew = market_series(P, member=pool, equal=True, shsz_only=False)
    h300d = (san_x["h300"].reindex(days.union(san_x["h300"].index)).ffill().reindex(days).pct_change().fillna(0.0)).to_numpy()
    h985d = (san_x["h985"].reindex(days.union(san_x["h985"].index)).ffill().reindex(days).pct_change().fillna(0.0)).to_numpy()
    r10 = {}
    for X, cfg in CFG.items():
        s20 = results[X]["portfolio"]["S20"]
        alt = {"M_all_A_float_cap": core(mperf(M, cfg["win"])),
               "pool_equal_weight": core(mperf(pool_ew, cfg["win"])),
               "top300_float_cap": core(mperf(off["top300"], cfg["win"])),
               "H00300_official_total_return": core(mperf_arr(h300d, cfg["win"])),
               "H00985_official_total_return": core(mperf_arr(h985d, cfg["win"]))}
        r10[X] = {"S20": s20, "S20_val": results[X]["portfolio"]["S20_val"], "markets": alt,
                  "S20_minus_market_ann": {k: float(s20["ann"] - v["ann"]) for k, v in alt.items()},
                  "S20_mdd_shallower_than_market": {k: bool(s20["mdd"] > v["mdd"]) for k, v in alt.items()}}
    report["R10"] = r10

    def variant(R, **kw):
        hit = kw.get("delist_hit", True)
        Mx = M if hit else M_nohit
        out = R.summary(Mx, i0, **kw)
        out["M"] = core(mperf(Mx, R.win))
        return out

    r9 = {}
    # 分散下限
    for X, R in (("E1", R1), ("E2", R2)):
        r9[f"{X}_floor_K10"] = core(R.sim(M, i0, K=10)["perf"])
        r9[f"{X}_floor_Kinf"] = core(R.sim(M, i0, K=0)["perf"])
        r9[f"{X}_slip2x"] = variant(R, slip_mult=2.0)
        r9[f"{X}_no_cost"] = variant(R, costs=False)
        r9[f"{X}_delist_at_last_close"] = variant(R, delist_hit=False)
        ex = R.sch.exchange if "exchange" in R.sch else pd.Series(P.exchange[R.sch.ci.clip(lower=0)], index=R.sch.index)
        for e in ("SSE", "SZSE"):
            r9[f"{X}_exchange_{e}"] = R.summary(M, i0, (ex == e).to_numpy())
    r9["E1_ge3_insiders"] = R1.summary(M, i0, (R1.sch.n_insiders >= 3).to_numpy())
    r9["E1_later_delisted_subset"] = R1.summary(M, i0, R1.sch.later_delisted.to_numpy(bool))
    r9["E2_later_delisted_subset"] = R2.summary(M, i0, R2.sch.later_delisted.to_numpy(bool), sims=False)
    # E1 与 E2 同一股票事件日相差 ≤ 90 天
    d2 = {}
    for c, d in zip(evs["E2"].code, pd.to_datetime(evs["E2"].event_date)):
        d2.setdefault(c, []).append(d)
    d1 = {}
    for c, d in zip(evs["E1"].code, pd.to_datetime(evs["E1"].event_date)):
        d1.setdefault(c, []).append(d)
    ov1 = np.array([any(abs((d - x).days) <= 90 for x in d2.get(c, [])) for c, d in zip(R1.sch.code, pd.to_datetime(R1.sch.event_date))])
    ov2 = np.array([any(abs((d - x).days) <= 90 for x in d1.get(c, [])) for c, d in zip(R2.sch.code, pd.to_datetime(R2.sch.event_date))])
    r9["overlap_E1_E2_90d"] = {"E1_side_csv": int(ov1.sum()), "E2_side_csv": int(ov2.sum()),
                               "E1_side": R1.summary(M, i0, ov1, sims=False), "E2_side": R2.summary(M, i0, ov2, sims=False)}
    # E2：完成日后 10 个交易日入场
    e2 = evs["E2"]
    eidx = days.searchsorted(pd.to_datetime(e2.finish), side="left") + 10
    R2b = Run(P, pool, keys, e2, CFG["E2"]["H"], CFG["E2"]["win"], CFG["E2"]["nw_lag"], entry_idx=np.asarray(eidx))
    r9["E2_entry_finish_plus_10td"] = variant(R2b)
    # 子期（按事件日）
    ed1 = pd.to_datetime(R1.sch.event_date)
    sub = {"E1_events_2015H2": R1.summary(M, i0, R1.sch.in_2015H2.to_numpy(bool), sims=False),
           "E1_events_before_2018-10-26": R1.summary(M, i0, (ed1 < "2018-10-26").to_numpy(), sims=False),
           "E1_events_from_2018-10-26": R1.summary(M, i0, (ed1 >= "2018-10-26").to_numpy(), sims=False),
           "E1_ex2015H2": R1.summary(M, i0, ~R1.sch.in_2015H2.to_numpy(bool), sims=False)}
    c1 = R1.ct()
    sub["E1_CT_2016-01"] = {"ct": float(c1.ct.get(201601, np.nan)), "n": int(c1.n.get(201601, 0))}
    sub["E1_CT_2015-07_to_2015-12_mean"] = float(c1.ct[(c1.index >= 201507) & (c1.index <= 201512)].mean())
    sub["E1_CT_by_year"] = {str(y): float(v) for y, v in c1.ct.groupby(c1.index // 100).mean().items()}
    c2 = R2.ct()
    sub["E2_CT_by_year"] = {str(y): float(v) for y, v in c2.ct.groupby(c2.index // 100).mean().items()}
    ed2 = pd.to_datetime(R2.sch.event_date)
    sub["E2_events_before_2019"] = {"csv": int((ed2 < "2019-01-01").sum()),
                                    "used_in_main_window": int((R2.used & (ed2 < "2019-01-01").to_numpy()).sum())}
    report["subperiods"] = sub
    report["R5"] = {"E1_events_2015H2": sub["E1_events_2015H2"], "national_team": "未做：没有国家队增持的事件表"}

    # R8：股票池外
    navc = np.cumprod(1 + M["R"])
    mo = np.concatenate([[1.0], navc[:-1]]) * (1 + M["Ron"])

    def vs_M(R, mask):
        sch = R.sch[mask & (R.sch.a >= 0).to_numpy()]
        e = R.paths()[1].reindex(sch.index)
        endv = np.where(sch.end_type.to_numpy() == "sell", mo[sch.end.to_numpy()], navc[sch.end.to_numpy()])
        mret = endv / mo[sch.a.to_numpy()] - 1
        x = e.bh_ev.to_numpy() - mret
        return {"n": int(len(x)), "event_bh_mean": float(e.bh_ev.mean()) if len(x) else float("nan"),
                "minus_M_mean": float(np.mean(x)) if len(x) else float("nan"),
                "minus_M_median": float(np.median(x)) if len(x) else float("nan")}

    r8 = {}
    for X, R in (("E1", R1), ("E2", R2)):
        sch = R.sch
        oou = ((sch.status == "out_of_universe") & sch.nominal_in_window.to_numpy(bool)).to_numpy()
        entered = oou & (sch.a >= 0).to_numpy() & np.array([(0 <= p < P.T and days[p] <= SAMPLE_END) for p in sch.px])
        r8[X] = {"n_out_of_universe_in_window": int(oou.sum()),
                 "reasons": sch[oou].pool_fail.value_counts().to_dict(),
                 "entered_hypothetically": vs_M(R, entered),
                 "used_events_for_comparison": vs_M(R, R.used),
                 "by_reason": {k: vs_M(R, entered & (sch.pool_fail == k).to_numpy()) for k in sorted(set(sch[entered].pool_fail))}}
    report["R8"] = r8

    # R7、R9（公告日敏感性）、R1、R3、R4、R2：需要重读原始事件库
    notdone = {"R5_national_team": "没有国家队增持的事件表",
               "R6": "CMP 例行 / 机会 / 无历史三类需要申报级的事件定义（E1 是聚集事件，触发申报的类别不代表整簇），未做"}
    if args.no_sens_events:
        notdone["R9_announce_date_K3_K10_drop_fallback"] = "本次运行加了 --no-sens-events"
    else:
        import sens_events
        if not sens_events.available():
            notdone["R1_R2_R3_R4_R7_R9_announce"] = "本机没有 data-raw/insider-buyback-cn/raw/ 原始文件"
        else:
            sv = sens_events.build(days.strftime("%Y-%m-%d").to_numpy())
            report["sens_events_meta"] = sv["_meta"]
            c1cfg, c2cfg = CFG["E1"], CFG["E2"]
            for nm in ("K3", "K10", "drop_fallback"):
                Rv = Run(P, pool, keys, sv[nm], c1cfg["H"], c1cfg["win"], c1cfg["nw_lag"])
                r9[f"E1_announce_{nm}"] = {"csv_total": int(len(sv[nm])), **variant(Rv)}
            r7 = {}
            for nm in ("sell_cluster", "block_buy"):
                Rv = Run(P, pool, keys, sv[nm], c1cfg["H"], c1cfg["win"], c1cfg["nw_lag"])
                r7[nm] = {"csv_total": int(len(sv[nm])), **Rv.summary(M, i0, sims=False)}
            report["R7"] = r7
            rr = {}
            for key, nm, cfg in (("R1_holder_decrease_ge5", "holder_decrease_ge5", c1cfg),
                                 ("R3_holder_increase_ge5", "holder_increase_ge5", c1cfg),
                                 ("R3_holder_increase_ge5_chg05", "holder_increase_ge5_chg05", c1cfg),
                                 ("R4_repurchase_plan_ge1", "repurchase_plan_ge1", c2cfg)):
                if nm in sv:
                    Rv = Run(P, pool, keys, sv[nm], cfg["H"], cfg["win"], cfg["nw_lag"])
                    rr[key] = {"csv_total": int(len(sv[nm])), "hold_days": cfg["H"], "window": list(cfg["win"]),
                               **Rv.summary(M, i0, sims=False)}
            report["R1_R3_R4"] = rr
            if "lift_ge5" in sv:
                lf = sv["lift_ge5"]
                recs = []
                for c, d, kind in zip(lf.code, pd.to_datetime(lf.event_date), lf.kind):
                    j = P.cpos.get(c, -1)
                    t = int(days.searchsorted(d, side="left"))
                    if j < 0 or t - 21 < 0 or t + 60 >= P.T or d < pd.Timestamp("2010-01-01") or days[t + 60] > SAMPLE_END:
                        continue
                    c0, cm20, c60 = P.Cff[t - 1, j], P.Cff[t - 21, j], P.Cff[t + 60, j]
                    if not (np.isfinite(c0) and np.isfinite(cm20) and np.isfinite(c60)):
                        continue
                    k = "首发原股东" if "首发原股东" in kind else ("定向增发" if "定向增发" in kind else ("股权激励" if "股权激励" in kind else "其他"))
                    recs.append((k, c0 / cm20 - navc[t - 1] / navc[t - 21], c60 / c0 - navc[t + 60] / navc[t - 1]))
                ld = pd.DataFrame(recs, columns=["kind", "pre20_minus_M", "post60_minus_M"])
                report["R2"] = {"definition": "解禁占总股本 ≥ 5%；[−20, −1] 与 [0, +60] 个交易日的收盘到收盘累计收益减 M，不扣费、不做配对",
                                "by_kind": {k: {"n": int(len(g)), "pre20_minus_M_mean": float(g.pre20_minus_M.mean()),
                                                "post60_minus_M_mean": float(g.post60_minus_M.mean()),
                                                "post60_minus_M_median": float(g.post60_minus_M.median())}
                                            for k, g in ld.groupby("kind")}}
    report["R9"] = r9
    report["not_done"] = notdone
    report["conventions"] = {"clarify": "CLARIFY-1.md", "ann_days": ANN_DAYS, "sample_end": str(SAMPLE_END.date()),
                             "sim_start": str(days[i0].date()), "panel": [str(days[0].date()), str(days[-1].date()), int(P.N)],
                             "data_snapshot": P.snapshot,
                             "inputs_sha256": {f: sha256_file(HERE / f) for f in SHA_EXPECT}}
    results["report"] = report

    def clean(o):
        if isinstance(o, dict):
            return {str(k): clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (np.bool_,)):
            return bool(o)
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (float, np.floating)):
            return None if not np.isfinite(o) else float(o)
        return o

    results = clean(results)
    json.dump(results, open(HERE / "results.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    ctm = pd.concat(ct_out, ignore_index=True)[["candidate", "sample", "ym", "ct", "n", "ev", "grp"]]
    ctm.to_csv(HERE / "ct-monthly.csv", index=False, float_format="%.10g")
    # 事件级明细（便于与第二实现逐事件比对）
    rows = []
    for X in ("E1", "E2"):
        R = runs[X]
        e = R.paths()[1]
        s = R.sch.copy()
        d = lambda i: [str(days[x].date()) if 0 <= x < P.T else "" for x in i]
        rows.append(pd.DataFrame({"candidate": X, "code": s.code, "event_date": s.event_date, "split": s.split,
                                  "status": s.status, "pool_fail": s.pool_fail, "signal_day": d(s.s), "entry": d(s.a),
                                  "planned_exit": d(s.px), "end_type": s.end_type, "end_day": d(s.end),
                                  "bh_event": e.bh_ev.reindex(s.index).to_numpy(), "bh_group": e.bh_grp.reindex(s.index).to_numpy(),
                                  "n_members": e.n_members.reindex(s.index).to_numpy()}))
    pd.concat(rows, ignore_index=True).to_csv(HERE / "events-run.csv", index=False, float_format="%.10g")
    print(json.dumps({X: {"verdict": results[X]["verdict"], "gates": results[X]["gates"]} for X in ("E1", "E2")}, ensure_ascii=False))

    import results_md
    (HERE / "RESULTS.md").write_text(results_md.render(results), encoding="utf-8")

    if args.ledger:
        write_ledger(P, results, ctm)


def write_ledger(P, results, ctm):
    """第十三节：每次评估写入 research-py/factor-ledger/cn.jsonl（族 insider-buyback，层 explore / validate）。"""
    led = guard.TrialLedger()
    src = hashlib.sha256((HERE / "run.py").read_bytes()).hexdigest()[:12]
    for X, cfg in CFG.items():
        r = results[X]
        params = {"candidate": X, "hold_days": cfg["H"], "window": list(cfg["win"]), "nw_lag": cfg["nw_lag"],
                  "floor": K_FLOOR, "events_sha256": SHA_EXPECT[cfg["csv"]]}
        config = {"prereg": "docs/research/insider-buyback-cn-2026-11-28/PREREG.md@c003ea12",
                  "benchmark": "matched size×120d-return quintile cell (CT_m); all-A float-cap M (S20)",
                  "execution": "open, next trading day after announcement", "costs": "factorlab cn default + M sleeve 0.03%/0.5%"}
        for mode in ("explore", "validate"):
            c = r["ct"][mode]
            name = f"l054_{X.lower()}_{'insider_cluster_buy' if X == 'E1' else 'buyback_completed'}"
            now = guard._now()
            trial_id = f"{now.strftime('%Y%m%dT%H%M%S%f')}-{name}-{guard.stable_hash(params, 6)}-{mode}"
            ser = ctm[(ctm.candidate == X) & (ctm["sample"] == mode)].copy()
            ser.index = pd.to_datetime(ser.ym.astype(str), format="%Y%m") + pd.offsets.MonthEnd(0)
            path = led.save_series("cn", trial_id, ser[["ct", "n", "ev", "grp"]])
            stats = {"ct_mean": c["mean"], "ct_t_nw": c["t"], "p_ct_one_sided": c["p"], "n_months": c["months"],
                     "events_used": r["events"]["used_explore" if mode == "explore" else "used_validate"]}
            if mode == "validate":
                stats.update({"holm_p_validate": r["holm_p_validate"], "S20_val_ann": r["portfolio"]["S20_val"]["ann"],
                              "S20_val_mdd": r["portfolio"]["S20_val"]["mdd"], "M_ann": r["portfolio"]["M"]["ann"],
                              "M_mdd": r["portfolio"]["M"]["mdd"], "S20_all_ann": r["portfolio"]["S20"]["ann"],
                              "S20_all_mdd": r["portfolio"]["S20"]["mdd"], "gates": r["gates"], "verdict": r["verdict"]})
            led.append("cn", {"event": "evaluate", "factor": name, "version": 1, "params": params,
                              "params_hash": guard.stable_hash(params), "config": config, "config_hash": guard.stable_hash(config),
                              "source_hash": src, "factor_kind": "event-study", "mode": mode, "zone": mode, "parent": None,
                              "family": "insider-buyback", "motivation": "L-054 prereg: insider cluster buying / completed buybacks",
                              "note": f"L-054 {X} {mode}; main implementation run.py; lockbox not read",
                              "data_snapshot": P.snapshot, "trial_id": trial_id, "status": "ok",
                              "sample": {"first_period": cfg["win"][0], "last_period_end": cfg["win"][1], "n_periods": c["months"]},
                              "stats": stats, "series_path": path})
    print("已写入登记簿 cn.jsonl（4 条）")


if __name__ == "__main__":
    main()
