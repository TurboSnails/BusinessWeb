"""L-054 独立第二实现（复核）：只凭 PREREG.md 与原始输入算判定数字。

技术栈：DuckDB（SQL 读数、扫描时就过滤 date <= 2023-10-31）+ numpy。不 import factorlab，不用 pandas。
回测一律用冻结的 events-e1.csv / events-e2.csv；重建事件表（rep_events.py）只用于核对。

运行（确定性，约几分钟）：
    cd research-py && uv run --with duckdb python ../docs/research/insider-buyback-cn-2026-11-28/replication/rep.py
    （加 --events 同时重跑事件重建与比对；默认只跑回测）
读法与取舍见同目录 NOTES.md；对账后按 manager 裁定统一到主实现的 6 处读法（D1–D6）见 NOTES.md 末节与上级目录 CLARIFY-2.md。
对账前的原始数字保存在 results-before-reconcile.json。
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import os
import sys

import duckdb
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
FD = os.path.join(REPO, "research-py", "factor-data", "cn")
EVDIR = os.path.abspath(os.path.join(HERE, ".."))
IDX_DIR = os.path.join(REPO, "data-raw", "erp-timing-cn", "raw")
CUT = dt.date(2023, 10, 31)
LAST_EXIT = dt.date(2023, 9, 28)
ANN_DAYS = 244

CFG = {
    "E1": dict(csv="events-e1.csv", H=121, start=dt.date(2010, 1, 1), end=dt.date(2023, 9, 30),
               half=dt.date(2016, 12, 31), nw_lag=6),
    "E2": dict(csv="events-e2.csv", H=242, start=dt.date(2019, 1, 1), end=dt.date(2023, 9, 30),
               half=dt.date(2020, 12, 31), nw_lag=12),
}
EX_LO, EX_HI = dt.date(2015, 7, 1), dt.date(2015, 12, 31)
SIM_START = dt.date(2007, 1, 1)     # S20 连续模拟的起点（裁定 D5，与主实现相同）

# 成本（PREREG 5.5；数值取自 factorlab backtest.py 的 DEFAULT_COSTS["cn"] / DEFAULT_SLIPPAGE["cn"] 定义）
COMM, OTHER = 0.00025, 0.00001
STAMP = [(dt.date(1997, 5, 12), 0.005, 0.005), (dt.date(1998, 6, 12), 0.004, 0.004),
         (dt.date(2001, 11, 16), 0.002, 0.002), (dt.date(2005, 1, 24), 0.001, 0.001),
         (dt.date(2007, 5, 30), 0.003, 0.003), (dt.date(2008, 4, 24), 0.001, 0.001),
         (dt.date(2008, 9, 19), 0.0, 0.001), (dt.date(2023, 8, 28), 0.0, 0.0005)]
SLIP_TIERS = ((1e9, 0.0005), (2e8, 0.001), (5e7, 0.002), (0.0, 0.004))
M_TRADE, M_HOLD_ANN = 0.0003, 0.005


def code_bucket(code: str) -> float:
    return int(hashlib.sha256(str(code).encode()).hexdigest()[:8], 16) / 16 ** 8


def stamp_rates(d: dt.date):
    b, s = STAMP[0][1], STAMP[0][2]
    for st, sb, ss in STAMP:
        if d >= st:
            b, s = sb, ss
    return b, s


# ------------------------------------------------------------------ 数据
class Data:
    def __init__(self):
        con = duckdb.connect()
        self.con = con
        src = f"read_parquet('{FD}/prices.parquet')"
        flt = "WHERE date <= TIMESTAMP '2023-10-31'"   # 扫描时过滤：锁箱期的行不进内存
        con.execute(f"""CREATE TABLE px AS SELECT CAST(date AS DATE) d, code, open, open_adj, close_adj, ref_close,
                        limit_ratio, no_limit_inferred, amount, mcap_float, is_st FROM {src} {flt}""")
        con.execute("CREATE TABLE dd AS SELECT d, row_number() OVER (ORDER BY d) - 1 ti FROM (SELECT DISTINCT d FROM px)")
        con.execute("CREATE TABLE cc AS SELECT code, row_number() OVER (ORDER BY code) - 1 ci FROM (SELECT DISTINCT code FROM px)")
        self.dates = [r[0] for r in con.sql("SELECT d FROM dd ORDER BY ti").fetchall()]
        self.codes = [r[0] for r in con.sql("SELECT code FROM cc ORDER BY ci").fetchall()]
        assert self.dates[-1] <= CUT
        T, N = len(self.dates), len(self.codes)
        self.T, self.N = T, N
        a = con.sql("""SELECT ti, ci, open, open_adj, close_adj, ref_close, limit_ratio, no_limit_inferred, amount,
                       mcap_float, is_st FROM px JOIN dd USING(d) JOIN cc USING(code)""").fetchnumpy()
        ti, ci = a["ti"].astype(np.int64), a["ci"].astype(np.int64)

        def mat(col, fill=np.nan, dtype=float):
            m = np.full((T, N), fill, dtype=dtype)
            v = a[col]
            if isinstance(v, np.ma.MaskedArray):
                v = v.filled(fill if dtype is float else False)
            m[ti, ci] = np.asarray(v, dtype=dtype)
            return m

        self.has = np.zeros((T, N), dtype=bool)
        self.has[ti, ci] = True
        self.O = mat("open")
        self.OA = mat("open_adj")
        self.CA = mat("close_adj")
        self.REF = mat("ref_close")
        self.LR = mat("limit_ratio")
        self.AMT = mat("amount")
        self.MC = mat("mcap_float")
        self.NOLIM = mat("no_limit_inferred", False, bool)
        self.ST = mat("is_st", False, bool)
        del a
        # 前向填充的复权收盘与流通市值（停牌日沿用上一行）
        self.CFF = self._ffill(self.CA)
        self.MCFF = self._ffill(np.where(self.MC > 0, self.MC, np.nan))
        # 每只股票第一 / 最后一个有行情的日序号
        self.first = np.where(self.has.any(0), self.has.argmax(0), T)
        self.last = np.where(self.has.any(0), T - 1 - self.has[::-1].argmax(0), -1)
        # 证券表：按 factorlab explore / validate 模式的可见范围删改（上市日 >= 2023-11-01 的行删掉，
        # 退市日 >= 2023-11-01 的改为空）
        sec = con.sql(f"""SELECT code, exchange, CAST(list_date AS DATE), CAST(delist_date AS DATE)
                          FROM read_parquet('{FD}/securities.parquet')""").fetchall()
        cidx = {c: i for i, c in enumerate(self.codes)}
        self.cidx = cidx
        self.list_date = [None] * N
        self.delist_date = [None] * N
        self.is_bse = np.zeros(N, dtype=bool)
        self.in_sec = np.zeros(N, dtype=bool)
        lockbox = dt.date(2023, 11, 1)
        for code, exch, ld, dl in sec:
            if ld is not None and ld >= lockbox:
                continue
            if code not in cidx:
                continue
            i = cidx[code]
            self.in_sec[i] = True
            self.list_date[i] = ld
            self.delist_date[i] = dl if (dl is not None and dl < lockbox) else None
            self.is_bse[i] = exch == "BSE"
        for i, c in enumerate(self.codes):   # 证券表里没有的代码：按代码前缀判北交所
            if not self.in_sec[i] and c[:1] in ("4", "8", "9"):
                self.is_bse[i] = True
        self.delisted = np.array([x is not None for x in self.delist_date])
        # 上市日：证券表优先，缺失用第一个有价格的日子
        self.start_date = [self.list_date[i] if self.list_date[i] is not None else
                           (self.dates[self.first[i]] if self.first[i] < T else None) for i in range(N)]
        import bisect
        self._bis = bisect
        sp = np.empty(N)
        for i, sd in enumerate(self.start_date):
            if sd is None:
                sp[i] = T + 1
            elif sd < self.dates[0]:
                sp[i] = -np.inf
            else:
                sp[i] = bisect.bisect_left(self.dates, sd)
        self.start_pos = sp
        self.start_ord = np.array([sd.toordinal() if sd is not None else 10 ** 7 for sd in self.start_date])
        # 退市前最后 60 个有行情的交易日内是否出现过 is_st
        self.st_last60 = np.zeros(N, dtype=bool)
        for i in np.flatnonzero(self.delisted):
            rows = np.flatnonzero(self.has[:, i])[-60:]
            self.st_last60[i] = bool(self.ST[rows, i].any())
        self._adv = {}
        self._univ = {}
        self.tie_keys = np.array([int(hashlib.sha256(("tie:" + str(c)).encode()).hexdigest()[:12], 16) / 16 ** 12
                                  for c in self.codes])
        # 月末序号
        ym = [(d.year, d.month) for d in self.dates]
        self.month_end = {}
        for t, k in enumerate(ym):
            self.month_end[k] = t
        self.months = sorted(self.month_end)
        self.prev_me = {k: (self.month_end[self.months[i - 1]] if i > 0 else -1) for i, k in enumerate(self.months)}
        con.execute("DROP TABLE px")

    @staticmethod
    def _ffill(m):
        T = m.shape[0]
        idx = np.where(~np.isnan(m), np.arange(T)[:, None], -1)
        np.maximum.accumulate(idx, axis=0, out=idx)
        out = np.take_along_axis(m, np.clip(idx, 0, None), axis=0)
        out[idx < 0] = np.nan
        return out

    # t 之前（不含 t）20 个交易日成交额中位数，至少 10 个有值
    def adv(self, t: int) -> np.ndarray:
        r = self._adv.get(t)
        if r is None:
            lo = max(0, t - 20)
            if t <= lo:
                r = np.full(self.N, np.nan)
            else:
                blk = self.AMT[lo:t]
                n = (~np.isnan(blk)).sum(0)
                with np.errstate(all="ignore"):
                    import warnings
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore")
                        med = np.nanmedian(blk, axis=0)
                r = np.where(n >= 10, med, np.nan)
            self._adv[t] = r
        return r

    def slip(self, t: int, ci) -> np.ndarray:
        a = np.nan_to_num(self.adv(t)[ci], nan=0.0)
        out = np.full(np.shape(a), SLIP_TIERS[-1][1], dtype=float)
        for thr, r in reversed(SLIP_TIERS):
            out = np.where(a >= thr, r, out)
        return out

    def buy_rate(self, t, ci, slip_mult=1.0):
        b, _ = stamp_rates(self.dates[t])
        return COMM + OTHER + b + slip_mult * self.slip(t, ci)

    def sell_rate(self, t, ci, slip_mult=1.0):
        _, s = stamp_rates(self.dates[t])
        return COMM + OTHER + s + slip_mult * self.slip(t, ci)

    # 股票池（5.1）：build_universe cn 默认口径 ∧ 非 ST ∧ 上市满 365 个自然日；返回布尔掩码
    def universe(self, s: int) -> np.ndarray:
        u = self._univ.get(s)
        if u is not None:
            return u
        d = self.dates[s]
        mask = ~np.isnan(self.CA[s])
        mask &= (s - self.start_pos) >= 120
        dl_ok = np.array([(x is None) or (x > d) for x in self.delist_date])
        mask &= dl_ok
        med = self.adv(s)
        with np.errstate(invalid="ignore"):
            mask &= med >= 3e6
        mc = self.MC[s]
        size = np.where(mc > 0, mc, np.nan)
        cand = int(mask.sum())
        cov = (mask & np.isfinite(size)).sum() / cand if cand else 1.0
        if cov < 0.5:   # factorlab：当日市值覆盖不足一半时改用成交额中位数排序
            size = np.where(med > 0, med, np.nan)
        size = np.where(mask, size, np.nan)
        mask &= np.isfinite(size)
        idx = np.flatnonzero(mask)
        order = idx[np.argsort(size[idx], kind="stable")]     # 并列按列顺序（代码升序）
        n = len(order)
        pct = np.arange(1, n + 1) / n
        keep = order[pct > 0.3]
        u = np.zeros(self.N, dtype=bool)
        u[keep] = True
        u &= ~self.ST[s]
        u &= (d.toordinal() - self.start_ord) >= 365
        self._univ[s] = u
        return u

    def _qlabels(self, values: np.ndarray) -> np.ndarray:
        """裁定 D1：factorlab `quantile_labels(values, keys, 5)` 的定义（照定义重写，不 import）。
        有效值从大到小排序、并列按 sha256("tie:" + 代码) 从小到大；切点 = min(k, max(1, floor(k × j/5 + 0.5)))；
        标签 5 = 值最大的一组，0 = 无值。"""
        idx = np.flatnonzero(np.isfinite(values))
        order = idx[np.lexsort((self.tie_keys[idx], -values[idx]))]
        k = len(order)
        out = np.zeros(self.N, dtype=np.int64)
        if k == 0:
            return out
        bounds = np.array([int(min(k, max(1, math.floor(k * float(j / 5) + 0.5)))) for j in range(1, 5)] + [k])
        out[order] = 5 - np.searchsorted(bounds, np.arange(k), side="right")
        return out

    def quintiles(self, s: int):
        """股票池内的流通市值五分位、过去 120 个交易日收益五分位（1..5；0 = 无值）。两个指标各自独立分。"""
        u = self.universe(s)
        mc = np.where(u, self.MC[s], np.nan)
        if s - 120 >= 0:
            with np.errstate(invalid="ignore", divide="ignore"):
                ret = np.where(u, self.CFF[s] / self.CFF[s - 120] - 1, np.nan)
        else:
            ret = np.full(self.N, np.nan)
        return self._qlabels(mc), self._qlabels(ret)

    def up_limit(self, t, ci):
        return np.floor(self.REF[t, ci] * (1 + self.LR[t, ci]) * 100 + 0.5 + 1e-7) / 100

    def dn_limit(self, t, ci):
        return np.floor(self.REF[t, ci] * (1 - self.LR[t, ci]) * 100 + 0.5 + 1e-7) / 100

    def can_buy(self, t, ci) -> bool:
        if not self.has[t, ci]:
            return False
        if self.NOLIM[t, ci] or np.isnan(self.LR[t, ci]) or np.isnan(self.REF[t, ci]):
            return True
        return not (self.O[t, ci] >= self.up_limit(t, ci) - 1e-9)

    def can_sell(self, t, ci) -> bool:
        if not self.has[t, ci]:
            return False
        if self.NOLIM[t, ci] or np.isnan(self.LR[t, ci]) or np.isnan(self.REF[t, ci]):
            return True
        return not (self.O[t, ci] <= self.dn_limit(t, ci) + 1e-9)

    def idx_on_or_before(self, d):
        return self._bis.bisect_right(self.dates, d) - 1

    def idx_on_or_after(self, d):
        return self._bis.bisect_left(self.dates, d)


# ------------------------------------------------------------------ 市场组合 M
def market_series(D: Data, top_n=None):
    """返回 (r_on, r_in)：每日隔夜（前收 → 开盘）与日内（开盘 → 收盘）收益。成分：当日有行情、非北交所、
    非上市首日（此前有过收盘）；权重 = 前一交易日收盘时的流通市值（停牌的沿用最近一行）。
    裁定 D4：退市且退市前 60 个行情日内有 ST 的成分，在其**最后行情日当天**记 −100%（记在日内段：
    当日收盘价值为 0，隔夜段照常）。"""
    T = D.T
    r_on = np.zeros(T)
    r_in = np.zeros(T)
    ok_code = ~D.is_bse
    hit = D.delisted & D.st_last60
    for t in range(1, T):
        w = D.MCFF[t - 1]
        cp = D.CFF[t - 1]
        m = D.has[t] & ok_code & np.isfinite(w) & np.isfinite(cp)
        idx = np.flatnonzero(m)
        ww = w[idx]
        if top_n is not None and len(idx) > top_n:
            sel = np.argsort(-ww, kind="stable")[:top_n]
            idx, ww = idx[sel], ww[sel]
        tot = ww.sum()
        if tot <= 0:
            continue
        g_on = D.OA[t, idx] / cp[idx]
        g_day = D.CA[t, idx] / cp[idx]
        g_day = np.where(hit[idx] & (D.last[idx] == t), 0.0, g_day)
        R = (ww * g_day).sum() / tot - 1
        r_on[t] = (ww * g_on).sum() / tot - 1
        r_in[t] = (1 + R) / (1 + r_on[t]) - 1
    return r_on, r_in


def perf(nav_with_base: np.ndarray, dates_with_base):
    """nav_with_base[0] = 1（窗口前一交易日收盘），其后为窗口内每日收盘净值。"""
    n = len(nav_with_base) - 1
    ann = nav_with_base[-1] ** (ANN_DAYS / n) - 1
    peak = np.maximum.accumulate(nav_with_base)
    dd = nav_with_base / peak - 1
    j = int(dd.argmin())
    i = int(np.argmax(nav_with_base[: j + 1]))
    return dict(ann=float(ann), mdd=float(dd[j]), peak=str(dates_with_base[i]), trough=str(dates_with_base[j]))


def monthly_returns(D: Data, daily_ret: np.ndarray, months):
    out = []
    for k in months:
        me = D.month_end[k]
        lo = D.prev_me[k] + 1
        out.append(float(np.prod(1 + daily_ret[lo: me + 1]) - 1))
    return np.array(out)


def load_official(name):
    j = json.load(open(os.path.join(IDX_DIR, f"asset_{name}.json"), encoding="utf-8"))
    out = {}
    for r in j["rows"]:
        d = dt.date.fromisoformat(r["date"])
        if d <= CUT:                       # 只取 <= 2023-10-31
            out[d] = float(r["close"])
    return out


def sanity(D: Data, m_on, m_in):
    cfg = CFG["E1"]
    months = [k for k in D.months if dt.date(k[0], k[1], 1) >= cfg["start"] and dt.date(k[0], k[1], 1) <= cfg["end"]]
    r_m = (1 + m_on) * (1 + m_in) - 1
    t_on, t_in = market_series(D, top_n=300)
    r_t = (1 + t_on) * (1 + t_in) - 1
    mm, mt = monthly_returns(D, r_m, months), monthly_returns(D, r_t, months)
    h300, h985 = load_official("H00300"), load_official("H00985")

    def off_monthly(h):
        out = []
        for k in months:
            me = D.dates[D.month_end[k]]
            pm = D.dates[D.prev_me[k]]
            out.append(h[me] / h[pm] - 1)
        return np.array(out)

    o300, o985 = off_monthly(h300), off_monthly(h985)
    w0 = D.idx_on_or_after(cfg["start"])
    w1 = D.idx_on_or_before(cfg["end"])
    n = w1 - w0 + 1
    ann_m = float(np.prod(1 + r_m[w0: w1 + 1]) ** (ANN_DAYS / n) - 1)
    ann_h = float((h985[D.dates[w1]] / h985[D.dates[w0 - 1]]) ** (ANN_DAYS / n) - 1)
    return {"top300_vs_H00300_corr": float(np.corrcoef(mt, o300)[0, 1]),
            "M_vs_H00985_corr": float(np.corrcoef(mm, o985)[0, 1]),
            "M_minus_H00985_ann": ann_m - ann_h,
            "H00985_is_total_return": True}


# ------------------------------------------------------------------ 事件
def load_events(D: Data, name):
    rows = D.con.sql(f"SELECT code, event_date FROM read_csv('{EVDIR}/{CFG[name]['csv']}', all_varchar=true, header=true)"
                     ).fetchall()
    return [(c, dt.date.fromisoformat(d)) for c, d in rows]


def prepare(D: Data, name):
    """逐事件：信号日、股票池、入场 / 顺延 / 放弃、退出、配对组。"""
    cfg = CFG[name]
    H = cfg["H"]
    T = D.T
    w0 = D.idx_on_or_after(cfg["start"])
    last_exit_idx = D.idx_on_or_before(LAST_EXIT)
    evs = load_events(D, name)
    out = []
    cnt = dict(csv_total=len(evs), in_window=0, out_of_universe=0, abandoned=0, used=0, used_explore=0,
               used_validate=0, no_peers=0)
    for code, ed in evs:
        ci = D.cidx.get(code)
        s = D.idx_on_or_before(ed)
        e0 = s + 1
        if e0 >= T or s < 0:
            continue
        in_u = ci is not None and bool(D.universe(s)[ci])
        a = None
        if in_u:
            for k in range(e0, min(e0 + 5, T - 1) + 1):
                if D.can_buy(k, ci):
                    a = k
                    break
        ref = a if a is not None else e0
        p = ref + H
        if p > last_exit_idx:        # 样本截止：计划退出日 <= 2023-09-28
            continue
        ev = dict(code=code, ci=ci, date=ed, s=s, e0=e0, a=a, p=p, split="explore" if code_bucket(code) < 0.7 else "validate")
        if a is None:
            if p < w0:
                continue
            cnt["in_window"] += 1
            cnt["out_of_universe" if not in_u else "abandoned"] += 1
            continue
        # 退出
        x, kind, mult = None, None, 1.0
        for k in range(p, T):
            if D.can_sell(k, ci):
                x, kind = k, "open"
                break
        if x is None:
            L = int(D.last[ci])
            if D.delisted[ci] and L + 1 <= T - 1:
                x, kind = L + 1, "delist"
                mult = 0.0 if D.st_last60[ci] else 1.0
            else:
                x, kind = T, "eod"      # 顺延超过 2023-10-31：按 2023-10-31 收盘计（窗口外，不影响主窗口）
        if x < w0:
            continue
        cnt["in_window"] += 1
        cnt["used"] += 1
        cnt["used_" + ev["split"]] += 1
        # 配对组
        qm, qr = D.quintiles(s)
        peers = np.array([], dtype=np.int64)
        if qm[ci] > 0 and qr[ci] > 0:
            pm = (qm == qm[ci]) & (qr == qr[ci])
            pm[ci] = False
            pm &= D.has[a]              # 入场日停牌的剔除
            peers = np.flatnonzero(pm)
        if len(peers) == 0:
            cnt["no_peers"] += 1
        ev.update(x=x, kind=kind, mult=mult, peers=peers)
        out.append(ev)
    return out, cnt


def event_paths(D: Data, ev, slip_mult=1.0):
    """返回函数 value(t)（t 日收盘时的事件股票价值、配对组价值；买入前 = 1）与最终价值。"""
    ci, a, x, kind = ev["ci"], ev["a"], ev["x"], ev["kind"]
    T = D.T
    cb = float(D.buy_rate(a, ci, slip_mult))
    base_e = (1 - cb) / D.OA[a, ci]
    P = ev["peers"]
    cbp = D.buy_rate(a, P, slip_mult)
    base_p = (1 - cbp) / D.OA[a, P]
    Lp = D.last[P]
    # 持有期内退市的配对股票（最后行情日不晚于事件的最后一个持有日）
    dead = D.delisted[P] & (Lp <= x - 1)
    mult_p = np.where(D.st_last60[P], 0.0, 1.0)

    def val_e(t):
        return base_e * D.CFF[t, ci]

    def val_p(t):
        # 裁定 D2：退市且 ST 的 −100% 记在该股票最后行情日的收盘（t >= 最后行情日）
        v = base_p * D.CFF[t, P]
        return np.where(dead & (t >= Lp), v * mult_p, v)

    # 最终价值（退出日开盘）
    if kind == "open":
        fin_e = base_e * D.OA[x, ci] * (1 - float(D.sell_rate(x, ci, slip_mult)))
    elif kind == "delist":
        fin_e = base_e * D.CFF[x - 1, ci] * ev["mult"]
    else:
        fin_e = None
    if kind == "open":
        hasx = D.has[x, P]
        cs = D.sell_rate(x, P, slip_mult)
        fin_p = np.where(hasx, base_p * D.OA[x, P] * (1 - cs),
                         np.where(dead, base_p * D.CFF[x - 1, P] * mult_p, base_p * D.CFF[x - 1, P] * (1 - cs)))
    elif kind == "delist":
        # 裁定 D3：事件股票退市时，配对组按事件最后行情日（x − 1）的收盘价计，不收卖出成本
        fin_p = base_p * D.CFF[x - 1, P] * np.where(dead, mult_p, 1.0)
    else:
        fin_p = None
    return val_e, val_p, fin_e, fin_p


def calendar_time(D: Data, name, events):
    """事件 × 月的超额；返回 {month: [(event_index, excess)]}。"""
    cfg = CFG[name]
    months = [k for k in D.months if cfg["start"] <= dt.date(k[0], k[1], 1) <= cfg["end"]]
    res = {k: [] for k in months}
    bhar = []
    for ei, ev in enumerate(events):
        if len(ev["peers"]) == 0:
            continue
        a, x = ev["a"], ev["x"]
        val_e, val_p, fin_e, fin_p = event_paths(D, ev)
        if fin_e is not None:
            bhar.append((ei, fin_e - 1 - (float(np.mean(fin_p)) - 1)))
        for k in months:
            me = D.month_end[k]
            pme = D.prev_me[k]
            if a > me or x <= pme:
                continue
            if a > pme:
                se, sp = 1.0, 1.0
            else:
                se, sp = val_e(pme), float(np.mean(val_p(pme)))
            if x <= me:
                ee, ep = fin_e, float(np.mean(fin_p))
            else:
                ee, ep = val_e(me), float(np.mean(val_p(me)))
            re = ee / se - 1
            rp = ep / sp - 1 if sp > 0 else -1.0
            res[k].append((ei, re - rp))
    return months, res, bhar


def nw_stats(x: np.ndarray, lag: int):
    T = len(x)
    if T < 2:
        return dict(mean=float("nan"), t=float("nan"), p=float("nan"), months=int(T))
    m = x.mean()
    e = x - m
    s = (e @ e) / T
    for k in range(1, min(lag, T - 1) + 1):
        s += 2 * (1 - k / (lag + 1)) * (e[k:] @ e[:-k]) / T
    se = math.sqrt(s / T)
    t = m / se
    p = 0.5 * math.erfc(t / math.sqrt(2))     # 单边 p（正态近似）：P(Z >= t)
    return dict(mean=float(m), t=float(t), p=float(p), months=int(T))


def ct_series(months, res, events, keep):
    xs, ks = [], []
    for k in months:
        v = [ex for ei, ex in res[k] if keep(events[ei])]
        if v:
            xs.append(float(np.mean(v)))
            ks.append(k)
    return np.array(xs), ks


# ------------------------------------------------------------------ S20
def simulate_s20(D: Data, name, events, m_on, m_in, keep=lambda ev: True, slip_mult=1.0, floor_n=20,
                 as_M=lambda ev: False):
    """裁定 D5：从 2007-01-01 之后的第一个交易日起连续模拟（没有事件时 100% 持 M），只取主窗口内的净值段，
    窗口第一天的权重是此前按规则调仓后漂移到当天的权重。
    裁定 D6：as_M(ev) 为真的事件仍计入在持事件数与调仓日，但它那一份权重改持 M（目标权重 0）。"""
    cfg = CFG[name]
    w0, w1 = D.idx_on_or_after(cfg["start"]), D.idx_on_or_before(cfg["end"])
    t0 = D.idx_on_or_after(SIM_START)
    evs = [ev for ev in events if keep(ev)]
    entries, exits = {}, {}
    for j, ev in enumerate(evs):
        entries.setdefault(ev["a"], []).append(j)
        exits.setdefault(ev["x"], []).append(j)
    held = {}   # j -> value
    vM = 1.0
    navs = {t0 - 1: 1.0}
    hold_fac = 1 - M_HOLD_ANN / ANN_DAYS
    for t in range(t0, w1 + 1):
        # 1. 隔夜
        for j in list(held):
            ev = evs[j]
            ci = ev["ci"]
            if ev["x"] == t and ev["kind"] == "delist":
                held[j] *= ev["mult"]
            elif D.has[t, ci]:
                held[j] *= D.OA[t, ci] / D.CFF[t - 1, ci]
        vM *= 1 + m_on[t]
        # 2. 开盘调仓（只在在持集合变化的日子）
        ent, ext = entries.get(t, []), [j for j in exits.get(t, []) if j in held]
        if ent or ext:
            V = sum(held.values()) + vM
            cost = 0.0
            for j in ext:
                ev = evs[j]
                if ev["kind"] == "open":
                    cost += held[j] * float(D.sell_rate(t, ev["ci"], slip_mult))
                del held[j]
            n = len(held) + len(ent)
            tgt = V / max(n, floor_n)
            for j in list(held):
                tg = 0.0 if as_M(evs[j]) else tgt
                dlt = tg - held[j]
                ci = evs[j]["ci"]
                cost += abs(dlt) * float(D.buy_rate(t, ci, slip_mult) if dlt > 0 else D.sell_rate(t, ci, slip_mult))
                held[j] = tg
            for j in ent:
                tg = 0.0 if as_M(evs[j]) else tgt
                cost += tg * float(D.buy_rate(t, evs[j]["ci"], slip_mult))
                held[j] = tg
            tM = V - sum(held.values())
            cost += abs(tM - vM) * M_TRADE
            vM = tM
            f = 1 - cost / V
            for j in held:
                held[j] *= f
            vM *= f
        # 3. 日内
        for j in held:
            ci = evs[j]["ci"]
            if D.has[t, ci]:
                held[j] *= D.CA[t, ci] / D.OA[t, ci]
        vM *= (1 + m_in[t]) * hold_fac
        navs[t] = sum(held.values()) + vM
    nav = np.array([navs[t] for t in range(w0 - 1, w1 + 1)])
    dates = [D.dates[w0 - 1]] + D.dates[w0: w1 + 1]
    return nav / nav[0], dates


def run_candidate(D: Data, name, m_on, m_in):
    cfg = CFG[name]
    events, cnt = prepare(D, name)
    months, res, bhar = calendar_time(D, name, events)
    allk = lambda ev: True
    x_all, k_all = ct_series(months, res, events, allk)
    x_exp, _ = ct_series(months, res, events, lambda ev: ev["split"] == "explore")
    x_val, _ = ct_series(months, res, events, lambda ev: ev["split"] == "validate")
    lag = cfg["nw_lag"]
    ct = {"all": nw_stats(x_all, lag), "explore": nw_stats(x_exp, lag), "validate": nw_stats(x_val, lag)}
    half = (cfg["half"].year, cfg["half"].month)
    fh = np.array([v for v, k in zip(x_all, k_all) if k <= half])
    sh = np.array([v for v, k in zip(x_all, k_all) if k > half])
    ct["first_half_mean"] = float(fh.mean())
    ct["second_half_mean"] = float(sh.mean())
    not15 = lambda ev: not (EX_LO <= ev["date"] <= EX_HI)
    if name == "E1":
        x_ex, _ = ct_series(months, res, events, not15)
        ct["ex2015H2_mean"] = float(x_ex.mean())
    # 组合
    w0, w1 = D.idx_on_or_after(cfg["start"]), D.idx_on_or_before(cfg["end"])
    r_m = (1 + m_on) * (1 + m_in) - 1
    navM = np.concatenate([[1.0], np.cumprod(1 + r_m[w0: w1 + 1])])
    dts = [D.dates[w0 - 1]] + D.dates[w0: w1 + 1]
    port = {"M": perf(navM, dts)}
    nav, _ = simulate_s20(D, name, events, m_on, m_in)
    port["S20"] = perf(nav, dts)
    nav_v, _ = simulate_s20(D, name, events, m_on, m_in, keep=lambda ev: ev["split"] == "validate")
    port["S20_val"] = perf(nav_v, dts)
    if name == "E1":
        nav_x, _ = simulate_s20(D, name, events, m_on, m_in, as_M=lambda ev: not not15(ev))
        port["S20_ex2015H2"] = perf(nav_x, dts)
    nav_s, _ = simulate_s20(D, name, events, m_on, m_in, slip_mult=2.0)
    port["S20_slip2x"] = {"ann": perf(nav_s, dts)["ann"]}
    ab = cnt["abandoned"] / (cnt["abandoned"] + cnt["used"]) if (cnt["abandoned"] + cnt["used"]) else float("nan")
    extra = dict(no_peers=cnt.pop("no_peers"), exit_kinds={k: sum(1 for e in events if e["kind"] == k) for k in ("open", "delist", "eod")},
                 delist_minus100=sum(1 for e in events if e["kind"] == "delist" and e["mult"] == 0.0),
                 bhar_mean=float(np.mean([b for _, b in bhar])) if bhar else None,
                 avg_peers=float(np.mean([len(e["peers"]) for e in events])) if events else None,
                 deferred_entries=sum(1 for e in events if e["a"] > e["e0"]),
                 deferred_exits=sum(1 for e in events if e["kind"] == "open" and e["x"] > e["p"]))
    return dict(events=cnt, ct=ct, portfolio=port, abandon_ratio=float(ab)), extra


def main():
    D = Data()
    m_on, m_in = market_series(D)
    san = sanity(D, m_on, m_in)
    print("sanity", json.dumps(san), flush=True)
    ok = (san["top300_vs_H00300_corr"] >= 0.98 and san["M_vs_H00985_corr"] >= 0.98
          and abs(san["M_minus_H00985_ann"]) <= 0.03)
    if not ok:
        json.dump({"sanity": san, "stopped": "PREREG 5.4 数据核对未通过，未计算事件收益"},
                  open(os.path.join(HERE, "results.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("STOP: 数据核对未通过")
        sys.exit(2)
    out = {"sanity": san}
    extras = {}
    for name in ("E1", "E2"):
        out[name], extras[name] = run_candidate(D, name, m_on, m_in)
    # 两候选 Holm（验证集单边 p）
    ps = {n: out[n]["ct"]["validate"]["p"] for n in ("E1", "E2")}
    order = sorted(ps, key=lambda n: ps[n])
    adj = {}
    adj[order[0]] = min(1.0, 2 * ps[order[0]])
    adj[order[1]] = min(1.0, max(adj[order[0]], ps[order[1]]))
    for name in ("E1", "E2"):
        r = out[name]
        ct, po = r["ct"], r["portfolio"]
        r["holm_p_validate"] = float(adj[name])
        M = po["M"]
        g = {}
        g["G1"] = bool(ct["validate"]["mean"] > 0 and adj[name] < 0.05)
        g["G2"] = bool(ct["explore"]["mean"] > 0 and ct["validate"]["mean"] >= 0.5 * ct["explore"]["mean"])
        g["G3"] = bool(po["S20"]["ann"] > M["ann"] and po["S20_val"]["ann"] > M["ann"])
        g["G4"] = bool(po["S20"]["mdd"] > M["mdd"] and po["S20_val"]["mdd"] > M["mdd"])
        g5 = ct["first_half_mean"] > 0 and ct["second_half_mean"] > 0
        if name == "E1":
            x = po["S20_ex2015H2"]
            g5 = g5 and x["ann"] > M["ann"] and x["mdd"] >= M["mdd"] and ct["ex2015H2_mean"] > 0
        g["G5"] = bool(g5)
        g["G6"] = bool(r["abandon_ratio"] <= 0.10 and po["S20_slip2x"]["ann"] > M["ann"])
        r["gates"] = g
        r["verdict"] = "通过" if all(g.values()) else "不通过"
        # 字段顺序按约定
        out[name] = {"events": r["events"], "ct": r["ct"], "holm_p_validate": r["holm_p_validate"],
                     "portfolio": r["portfolio"], "abandon_ratio": r["abandon_ratio"], "gates": g,
                     "verdict": r["verdict"]}
    json.dump(out, open(os.path.join(HERE, "results.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(extras, open(os.path.join(HERE, "results-extra.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    print(json.dumps(extras, ensure_ascii=False))


if __name__ == "__main__":
    if "--events" in sys.argv:
        sys.path.insert(0, HERE)
        import rep_events
        rep_events.main()
    main()
