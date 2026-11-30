"""L-108 主实现：A 股前推规则的实盘可执行性审计（SPEC.md）。输出 results.json。

用法（worktree 根目录）：
    <主仓库>/research-py/.venv/bin/python -I docs/research/execution-audit-cn-2026-11-30/run.py
"""
import datetime as dt
import gzip
import hashlib
import json
import math
import pathlib
import re
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]

# ---------------------------------------------------------------- 输入与校验
FILES = {
    "own": ("docs/research/execution-audit-cn-2026-11-30/inputs.json.gz", None),
    "l095": ("docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz", None),
    "clean": ("docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json", "353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0"),
    "l018": ("docs/research/etf-volume-2026-11-25/inputs.json", "3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5"),
    "extra": ("docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json", "8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df"),
    "l082": ("docs/research/money-credit-cn-2026-11-30/inputs.json", "fe85adf5a53137c461045bcb4f6a9eafeecd4a1d12d4e9df8003ae5c6de946f5"),
    "ld": ("docs/research/divergent-cn-timing-2026-11-30/ld-series.json", None),
    "universe": ("scripts/research/etf-strategy-oos/universe.json", None),
}
SHA, RAW = {}, {}
for k, (f, want) in FILES.items():
    b = (ROOT / f).read_bytes()
    got = hashlib.sha256(b).hexdigest()
    if want:
        assert got == want, f"{f} SHA 不符"
    SHA[f] = got
    RAW[k] = json.loads(gzip.decompress(b) if f.endswith(".gz") else b)
MAN = json.loads((HERE / "inputs-manifest.json").read_text())
assert MAN["sha256"] == SHA[FILES["own"][0]], "inputs.json.gz 与 manifest 不符"

END = "2026-11-27"
COMM, MINC, TICK, KIMP, CAP = 0.00025, 5.0, 0.001, 1.0, 0.10
SIZES = {"A1": (1e5, 1e6), "A1b": (1e6, 1e7), "A3": (1e6, 1e7), "A4": (1e6, 1e7), "A2": (1e6, 1e7)}


def r6(x):
    return None if x is None or (isinstance(x, float) and not math.isfinite(x)) else round(float(x), 6)


# ---------------------------------------------------------------- 成本模型（SPEC 第 3 节）
def cost_frac(Q, price, sigma, adv, ar=None, s2=False):
    if Q <= 0:
        return 0.0
    comm = max(COMM * Q, MINC) / Q
    hs = 0.5 * TICK / price
    if s2 and ar is not None and np.isfinite(ar):
        hs = max(hs, 0.5 * ar)
    if not (adv and np.isfinite(adv) and adv > 0):
        imp = CAP
    else:
        s = sigma if np.isfinite(sigma) else 0.0
        imp = min(KIMP * s * math.sqrt(Q / adv), CAP)
    return comm + hs + imp


def rolling_prior(x, n=20, fn="std", mask=None):
    """第 i 个元素 = 第 i 日之前 n 个观测（不含 i）的统计量；mask 为 False 的观测不计。"""
    s = pd.Series(x, dtype=float)
    if mask is not None:
        s = s.where(mask)
    if fn == "std":
        v = s.shift(1).rolling(n, min_periods=5).std(ddof=1)
    else:
        v = s.shift(1).rolling(n, min_periods=1).mean()
        cnt = s.shift(1).rolling(n, min_periods=1).count()
        v = v.where(cnt >= 1)
    return v.values


def abdi_ranaldo(h, l, c, n=20):
    lh, ll, lc = np.log(h), np.log(l), np.log(c)
    eta = (lh + ll) / 2
    s2 = np.full(len(c), np.nan)
    s2[:-1] = 4 * (lc[:-1] - eta[:-1]) * (lc[:-1] - eta[1:])
    # 两日估计记在第二天（第 t+1 日收盘后才知道）
    est = pd.Series(np.r_[np.nan, s2[:-1]])
    m = est.shift(1).rolling(n, min_periods=5).mean()
    return np.sqrt(np.clip(m.values, 0, None))


def stats_nav(dates, nav):
    """dates: 与 nav 同长的日期字符串（第一个 = 基期收盘）。年化按日历日 365.25。"""
    nav = np.asarray(nav, dtype=float)
    days = (dt.date.fromisoformat(dates[-1]) - dt.date.fromisoformat(dates[0])).days
    ann = (nav[-1] / nav[0]) ** (365.25 / days) - 1
    mdd = float((nav / np.maximum.accumulate(nav) - 1).min())
    return {"ann": 100 * ann, "mdd": 100 * mdd, "years": days / 365.25}


# ---------------------------------------------------------------- ETF：比例复权 P（L-095 audit.mjs events / buildP）
L095 = RAW["l095"]


def etf_events(code, dates, raw_open, raw_close):
    f = L095["fhsp"][code]

    def on_or_after(d):
        i = int(np.searchsorted(dates, d, side="left"))
        return i if i < len(dates) else -1

    divs = []
    for x in f["dividends"]:
        i = on_or_after(x["ex"])
        if i > 0:
            divs.append((i, x["per10"] / 10))
    splits = []
    for s in f["splits"]:
        m = re.match(r"^([\d.]+):([\d.]+)$", s["ratio"])
        if not m:
            continue
        k = float(m.group(2)) / float(m.group(1))
        i = on_or_after(s["date"])
        if i <= 0:
            continue
        j, best = i, float("inf")
        for x in range(i, min(len(dates), i + 5)):
            e = abs(math.log(raw_open[x] * k / raw_close[x - 1]))
            if e < best:
                best, j = e, x
        splits.append((j, k))
    return divs, splits


def build_P(o, h, l, c, divs, splits):
    n = len(c)
    D = np.zeros(n)
    M = np.ones(n)
    for i, d in divs:
        D[i] += d
    for i, k in splits:
        M[i] *= k
    g = np.ones(n)
    go, gh, gl = np.empty(n), np.empty(n), np.empty(n)
    go[0], gh[0], gl[0] = o[0] / c[0], h[0] / c[0], l[0] / c[0]
    for t in range(1, n):
        base = g[t - 1] / c[t - 1]
        g[t] = base * (c[t] * M[t] + D[t])
        go[t] = base * (o[t] * M[t] + D[t])
        gh[t] = base * (h[t] * M[t] + D[t])
        gl[t] = base * (l[t] * M[t] + D[t])
    s = c[-1] / g[-1]
    return go * s, gh * s, gl * s, g * s, D, M


class Etf:
    def __init__(self, code, rows):
        rows = [r for r in rows if r[0] <= END]
        self.code = code
        self.dates = np.array([r[0] for r in rows])
        self.o, self.h, self.l, self.c, self.v = (np.array([r[k] for r in rows], dtype=float) for k in range(1, 6))
        divs, splits = etf_events(code, self.dates, self.o, self.c)
        self.Po, self.Ph, self.Pl, self.Pc, self.D, self.M = build_P(self.o, self.h, self.l, self.c, divs, splits)
        self.ret = np.r_[np.nan, self.Pc[1:] / self.Pc[:-1] - 1]
        self.amt = self.v * (self.h + self.l + self.c) / 3
        self.sig = rolling_prior(self.ret, 20, "std")
        self.adv = rolling_prior(self.amt, 20, "mean", mask=self.v > 0)
        self.ar = abdi_ranaldo(self.h, self.l, self.c)
        locked = (self.h == self.l)
        self.lock_up = locked & (self.ret >= 0.095)
        self.lock_dn = locked & (self.ret <= -0.095)
        self.idx = {d: i for i, d in enumerate(self.dates)}

    def can(self, i, side):
        if self.v[i] <= 0:
            return False
        return not (self.lock_up[i] if side == "buy" else self.lock_dn[i])

    def cost(self, i, Q, at="close", s2=False):
        px = self.o[i] if at == "open" else self.c[i]
        return cost_frac(Q, px, self.sig[i], self.adv[i], self.ar[i], s2)


SNAP = RAW["own"]
ETF = {c: Etf(c, rows) for c, rows in SNAP["etf"].items()}

# 新浪不复权与 L-095 东财不复权的一致性（数据核对）
def etf_crosscheck():
    out = {"codes": 0, "rows": 0, "closeMismatch": 0, "maxRel": 0.0}
    for c, e in ETF.items():
        k = L095["kline"].get(f"{c}_fqt0")
        if not k:
            continue
        m = {r[0]: r[2] for r in k}  # [date, open, close, high, low]
        out["codes"] += 1
        for d, cl in zip(e.dates, e.c):
            if d in m:
                out["rows"] += 1
                rel = abs(cl / m[d] - 1)
                out["maxRel"] = max(out["maxRel"], rel)
                if rel > 1e-6:
                    out["closeMismatch"] += 1
    return out


# ---------------------------------------------------------------- 择时 + 只认金叉
def macd_cross(close):
    n = len(close)
    gold, dead = np.zeros(n, bool), np.zeros(n, bool)
    f = s = close[0]
    dea = 0.0
    prev = None
    for i in range(n):
        if i:
            f += 2 / 13 * (close[i] - f)
            s += 2 / 27 * (close[i] - s)
        dif = f - s
        dea += 0.2 * (dif - dea)
        if prev is not None:
            gold[i] = prev[0] <= prev[1] and dif > dea
            dead[i] = prev[0] >= prev[1] and dif < dea
        prev = (dif, dea)
    return gold, dead


def ratio_timing(a_dates, a_close, b_dates, b_close):
    am = dict(zip(a_dates, a_close))
    out, q = {}, []
    for d, bc in zip(b_dates, b_close):
        av = am.get(d)
        if not av:
            continue
        q.append(av / bc)
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            out[d] = bool(q[-1] > sum(q) / 20)
    return out


def timing_gold_exec(e, bull, mode="S0", size=1e5, dead_next_open=False, log=None):
    """A1 引擎。mode: S0 原口径（0.1%、无可行性）；D3 现实成本无可行性；S1 现实成本 + 可行性；S2 规模 ×10 + AR 价差。
    返回逐日权益（按 P 收盘）。log: 记录成交 [日期, 方向, 成本, 是否顺延, 顺延天数]。"""
    P = e.Pc
    gold, dead = macd_cross(P)
    n = len(P)
    eq = np.ones(n)
    cash, units, pend, buy_idx, last_bull = 1.0, 0.0, None, -1, None
    pend_since = None
    feas = mode in ("S1", "S2")
    real = mode != "S0"
    s2 = mode == "S2"

    def cf(i, Q, at):
        return 0.001 if not real else e.cost(i, Q * size, at, s2)

    for i in range(n):
        d = e.dates[i]
        t = bull.get(d)
        if t is not None:
            last_bull = t
        is_bull = last_bull is not False
        if pend == "buy":
            if not feas or e.can(i, "buy"):
                c = cf(i, cash, "open")
                units = cash * (1 - c) / e.Po[i]
                cash = 0.0
                buy_idx = i
                if log is not None:
                    log.append([d, "buy", c, i - pend_since, e.Po[i] / e.Pc[i] * e.c[i]])
                pend = None
        elif pend == "sellOpen":
            if not feas or e.can(i, "sell"):
                c = cf(i, units * e.Po[i], "open")
                cash = units * e.Po[i] * (1 - c)
                units = 0.0
                if log is not None:
                    log.append([d, "sell", c, i - pend_since, e.c[i]])
                pend = None
        if i >= 120:
            if pend == "buy" and dead[i]:
                pend = None  # 顺延中的买单遇死叉撤销
            if not units and pend is None and gold[i] and is_bull:
                pend, pend_since = "buy", i + 1
            elif units and pend is None and dead[i]:
                if buy_idx == i or dead_next_open:
                    pend, pend_since = "sellOpen", i + 1
                elif feas and not e.can(i, "sell"):
                    pend, pend_since = "sellOpen", i
                else:
                    c = cf(i, units * P[i], "close")
                    cash = units * P[i] * (1 - c)
                    units = 0.0
                    if log is not None:
                        log.append([d, "sell", c, 0, e.c[i]])
        eq[i] = units * P[i] if units else cash
    return eq


def bt_stats(dates, eq, frm, to=None):
    """L-003 bt.mjs stats：[frm, to) 按收盘权益，年化按日历日。"""
    i0 = int(np.searchsorted(dates, frm, side="left"))
    if i0 >= len(dates):
        return None
    if to:
        i1 = int(np.searchsorted(dates, to, side="left")) - 1
        if i1 < 0:
            i1 = len(dates) - 1
    else:
        i1 = len(dates) - 1
    if i1 <= i0:
        return None
    yrs = (dt.date.fromisoformat(dates[i1]) - dt.date.fromisoformat(dates[i0])).days / 365.25
    ret = eq[i1] / eq[i0]
    seg = eq[i0:i1 + 1]
    dd = float((seg / np.maximum.accumulate(seg) - 1).min())
    return {"years": yrs, "annual": (ret ** (1 / yrs) - 1) * 100, "dd": dd * 100, "i0": i0, "i1": i1}


# ---- A1 复现（L-095 T2 B 组：东财不复权 + 比例复权，截至 2026-11-13）
def a1_reproduce():
    uni = [x["code"] for x in RAW["universe"]["items"] if x["code"] != "511880"]
    cut = "2026-11-13"

    def bars(code):
        k = [r for r in L095["kline"][f"{code}_fqt0"] if r[0] <= cut]
        rows = [[r[0], r[1], r[3], r[4], r[2], 1.0] for r in k]  # → [date, o, h, l, c, v]
        return Etf(code, rows)

    hs, dv = bars("510300"), bars("510880")
    bull = ratio_timing(hs.dates, hs.Pc, dv.dates, dv.Pc)
    out = {}
    for split in ("2023-01-01", "2024-01-01", "2024-07-01"):
        ex = []
        for c in uni:
            if f"{c}_fqt0" not in L095["kline"]:
                continue
            e = bars(c)
            if len(e.dates) < 300:
                continue
            eq = timing_gold_exec(e, bull, "S0")
            a = bt_stats(e.dates, eq, split)
            h = bt_stats(e.dates, e.Pc, split)
            if a and h:
                ex.append(a["annual"] - h["annual"])
        out[split] = {"n": len(ex), "excessMean": float(np.mean(ex)), "beat": int(sum(x > 0 for x in ex))}
    return out


A1_WIN = {"y2015": "2015-01-05", "y2020": "2020-01-02", "y2023": "2023-01-03"}


def nav_on(code):
    rows = SNAP["nav"].get(code, [])
    return {d: v for d, v, _ in rows}


def run_a1():
    uni = [x["code"] for x in RAW["universe"]["items"] if x["code"] != "511880"]
    hs, dv = ETF["510300"], ETF["510880"]
    bull = ratio_timing(hs.dates, hs.Pc, dv.dates, dv.Pc)
    lo, hi = SIZES["A1"]
    modes = {"S0": ("S0", lo, False), "D3": ("D3", lo, False), "S1": ("S1", lo, False), "S2": ("S2", hi, False),
             "S1_deadNextOpen": ("S1", lo, True)}
    per = {}
    trades = {"S1": [], "S2": []}
    t1_same_day = 0
    for c in uni:
        if c not in ETF or len(ETF[c].dates) < 300:
            continue
        e = ETF[c]
        per[c] = {}
        for key, (mode, size, dno) in modes.items():
            log = [] if key in ("S1", "S2") else None
            eq = timing_gold_exec(e, bull, mode, size, dno, log)
            per[c][key] = eq
            if log is not None:
                for x in log:
                    trades[key].append([c] + x)
        # T+1 核对：同一天既买又卖
        days = {}
        for x in trades["S1"]:
            if x[0] == c:
                days.setdefault(x[1], set()).add(x[2])
        t1_same_day += sum(1 for s in days.values() if len(s) > 1)
    win = {}
    for wk, frm in A1_WIN.items():
        rows = {k: [] for k in modes}
        for c, eqs in per.items():
            e = ETF[c]
            if not (len(e.dates) > 120 and e.dates[120] < frm):
                continue
            h = bt_stats(e.dates, e.Pc, frm)
            if not h:
                continue
            for k, eq in eqs.items():
                a = bt_stats(e.dates, eq, frm)
                hold_ann, hold_dd = h["annual"], h["dd"]
                if k != "S0":
                    # 持有对照扣一次买入成本（窗口首日收盘）
                    i0 = h["i0"]
                    size = SIZES["A1"][1] if k == "S2" else SIZES["A1"][0]
                    cst = e.cost(i0, size, "close", k == "S2")
                    hold_ann = ((e.Pc[h["i1"]] / e.Pc[i0] * (1 - cst)) ** (1 / h["years"]) - 1) * 100
                rows[k].append({"code": c, "ann": a["annual"], "dd": a["dd"], "hAnn": hold_ann, "hDd": hold_dd})
        win[wk] = {}
        for k, rs in rows.items():
            ex = [r["ann"] - r["hAnn"] for r in rs]
            win[wk][k] = {
                "n": len(rs),
                "annMed": float(np.median([r["ann"] for r in rs])),
                "holdAnnMed": float(np.median([r["hAnn"] for r in rs])),
                "ddMed": float(np.median([r["dd"] for r in rs])),
                "holdDdMed": float(np.median([r["hDd"] for r in rs])),
                "excessMed": float(np.median(ex)),
                "excessMean": float(np.mean(ex)),
                "beat": int(sum(x > 0 for x in ex)),
                "ddBetter": int(sum(r["dd"] > r["hDd"] for r in rs)),
                "dMddMed": float(np.median([r["dd"] - r["hDd"] for r in rs])),
            }
    # 成交统计（2015 年起的成交）
    tstat = {}
    for k in ("S1", "S2"):
        tr = [x for x in trades[k] if x[1] >= "2015-01-01"]
        tstat[k] = {
            "n": len(tr),
            "avgCostBp": float(np.mean([x[3] for x in tr]) * 1e4) if tr else None,
            "medCostBp": float(np.median([x[3] for x in tr]) * 1e4) if tr else None,
            "deferred": int(sum(1 for x in tr if x[4] > 0)),
            "deferDaysAvg": float(np.mean([x[4] for x in tr if x[4] > 0])) if any(x[4] > 0 for x in tr) else 0.0,
        }
    # 参与率（S1 规模）
    part = []
    for x in trades["S1"]:
        if x[1] < "2015-01-01":
            continue
        e = ETF[x[0]]
        i = e.idx[x[1]]
        part.append(SIZES["A1"][0] * per[x[0]]["S1"][i - 1] / e.amt[i] if e.amt[i] > 0 else np.inf)
    part = np.array(part)
    tstat["S1"]["over10pct"] = int((part > 0.10).sum())
    tstat["S1"]["over20pct"] = int((part > 0.20).sum())
    tstat["T1sameDay"] = t1_same_day
    # 溢价：S1 成交日（2015 年起）
    prem_b, prem_s, rt = [], [], []
    open_buy = {}
    for x in sorted(trades["S1"], key=lambda r: (r[0], r[1])):
        c, d, side = x[0], x[1], x[2]
        nv = nav_on(c).get(d)
        p = (ETF[c].c[ETF[c].idx[d]] / nv - 1) if nv else None
        if side == "buy":
            open_buy[c] = (d, p)
            if p is not None and d >= "2015-01-01":
                prem_b.append(p)
        else:
            if p is not None and d >= "2015-01-01":
                prem_s.append(p)
            b = open_buy.pop(c, None)
            if b and b[1] is not None and p is not None and b[0] >= "2015-01-01":
                rt.append(b[1] - p)
    allp = np.array(prem_b + prem_s)
    premium = {
        "nBuy": len(prem_b), "nSell": len(prem_s), "nRoundTrip": len(rt),
        "absMedPct": float(np.median(np.abs(allp)) * 100) if len(allp) else None,
        "over1pct": int((np.abs(allp) > 0.01).sum()), "over3pct": int((np.abs(allp) > 0.03).sum()),
        "rtMeanPct": float(np.mean(rt) * 100) if rt else None,
        "rtMedPct": float(np.median(rt) * 100) if rt else None,
        "buyMeanPct": float(np.mean(prem_b) * 100) if prem_b else None,
        "sellMeanPct": float(np.mean(prem_s) * 100) if prem_s else None,
    }
    return {"windows": win, "trades": tstat, "premium": premium, "nEtf": len(per)}


# ---------------------------------------------------------------- 指数拼接（与 L-096 / L-075 相同）
FAKE = {"2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"}


def splice(code):
    a = [tuple(r) for r in RAW["clean"]["series"][code]]
    L = RAW["l018"]
    src = (L["targets"].get(code) or L["timing"].get(code))["rows"]
    b = [(d, c) for d, c, *_ in src if "2004-12-31" <= d <= "2010-12-31" and d != "2008-01-01"]
    assert a == b, code
    mid = [(d, c) for d, c, *_ in src if "2010-12-31" < d <= "2026-11-25" and d not in FAKE]
    midm = dict(mid)
    tail = [tuple(r) for r in RAW["extra"]["tail"]["series"][code]]
    for d, c in tail:
        if d <= "2026-11-25":
            assert midm.get(d) == c, (code, d)
    rows = a + mid + [(d, c) for d, c in tail if "2026-11-25" < d <= END]
    return rows


H300 = [r for r in splice("H00300") if r[0] != "2018-06-18"]
CAL = [d for d, _ in H300]
N = len(CAL)
IDX = {d: i for i, d in enumerate(CAL)}
HPX = np.array([c for _, c in H300])
HRET = np.r_[0.0, HPX[1:] / HPX[:-1] - 1]
MONTH = np.array([int(d[5:7]) for d in CAL])

# Shibor 现金（L-096 写法）
sh = sorted((d, r) for d, r in RAW["l082"]["series"]["shibor_3m"]["rows"] if r is not None)
CASH_SH = np.zeros(N)
j, last = 0, None
for i, d in enumerate(CAL):
    while j < len(sh) and sh[j][0] < d:
        last = sh[j][1]
        j += 1
    if d < "2006-10-09" or last is None:
        rate = 1.71 if d <= "2006-08-18" else 1.80
    else:
        rate = last
    CASH_SH[i] = rate / 100 / 252
CASH_SH[0] = 0.0
CASH_15 = np.full(N, 0.015 / 252)

# A3 信号
ldm = {r[0]: r[1] for r in RAW["ld"]["rows"]}
TRIG = np.array([(ldm.get(d) is not None and ldm[d] >= 0.05) for d in CAL])
E_A3 = np.ones(N)
for t in np.where(TRIG)[0]:
    E_A3[t + 2:min(N, t + 22)] = 0.5
E_A4 = np.where(np.isin(MONTH, [5, 6, 7, 8, 9, 10]), 0.5, 1.0)


def orig_returns(e, R, cash, kappa=0.001, lo=1, hi=None):
    hi = N - 1 if hi is None else hi
    r = np.zeros(hi - lo + 1)
    for s in range(lo, hi + 1):
        r[s - lo] = e[s] * R[s] + (1 - e[s]) * cash[s] - kappa * abs(e[s] - e[s - 1])
    return r


def a3_a4_reproduce():
    out = {}
    lo, hi = IDX["2006-02-06"], IDX["2023-10-31"]
    r = orig_returns(E_A3, HRET, CASH_15, lo=lo, hi=hi)
    b = HRET[lo:hi + 1]
    nav, navb = np.cumprod(1 + r), np.cumprod(1 + b)
    mdd = lambda x: float((np.r_[1, x] / np.maximum.accumulate(np.r_[1, x]) - 1).min()) * 100
    out["A3"] = {"ann252": (nav[-1] ** (252 / len(r)) - 1) * 100, "mdd": mdd(nav),
                 "holdAnn252": (navb[-1] ** (252 / len(b)) - 1) * 100, "holdMdd": mdd(navb)}
    lo, hi = IDX["2015-01-05"], IDX[END]
    r = orig_returns(E_A4, HRET, CASH_SH, lo=lo, hi=hi)
    b = HRET[lo:hi + 1]
    nav, navb = np.cumprod(1 + r), np.cumprod(1 + b)
    days = (dt.date.fromisoformat(CAL[hi]) - dt.date.fromisoformat(CAL[lo - 1])).days
    out["A4"] = {"ann": (nav[-1] ** (365.25 / days) - 1) * 100, "mdd": mdd(nav),
                 "holdAnn": (navb[-1] ** (365.25 / days) - 1) * 100, "holdMdd": mdd(navb)}
    return out


# ---------------------------------------------------------------- 510300：净值总收益、场内价、对齐
E300 = ETF["510300"]


def nav_tr_510300():
    rows = SNAP["nav"]["510300"]
    nv = {d: v for d, v, _ in rows}
    divs = {x["ex"]: x["per10"] / 10 for x in L095["fhsp"]["510300"]["dividends"]}
    out, prev, lvl = {}, None, 1.0
    for d in E300.dates:
        v = nv.get(d)
        if v is None:
            v = prev
        if prev is not None:
            lvl *= (v + divs.get(d, 0.0)) / prev
        out[d] = lvl
        prev = v
    return out


NAVTR = nav_tr_510300()
NAV300 = nav_on("510300")
W0 = "2012-07-02"   # 审计窗口起点（510300 上市 2012-05-28，留 20 个交易日给成本模型）
i_w0 = IDX[W0]
ETF_CAL_OK = {"missingInEtf": [d for d in CAL[i_w0 - 1:] if d not in E300.idx],
              "missingInIndex": [d for d in E300.dates if d >= CAL[i_w0 - 1] and d not in IDX]}


def ret_series(kind):
    """返回 CAL 上的日收益数组（i_w0−1 之前为 nan）。kind: idx / nav / px"""
    R = np.full(N, np.nan)
    for i in range(i_w0, N):
        d, p = CAL[i], CAL[i - 1]
        if kind == "idx":
            R[i] = HRET[i]
        elif kind == "nav":
            R[i] = NAVTR[d] / NAVTR[p] - 1
        else:
            R[i] = E300.Pc[E300.idx[d]] / E300.Pc[E300.idx[p]] - 1
    return R


R_IDX, R_NAV, R_PX = ret_series("idx"), ret_series("nav"), ret_series("px")


def pos_engine(e_target, R, cash, mode, size, end_i=N - 1, log=None):
    """仓位型规则（A1b / A3 / A4）在 510300 上：e_target[s] 作用于收益日 s，在 s−1 收盘调仓。
    mode: fixed（0.1% / 单位）、real（现实成本）、realF（现实成本 + 可行性）、realF2（S2）。
    返回收益日 i_w0..end_i 的日收益数组，以及实际仓位。"""
    lo = i_w0
    r = np.zeros(end_i - lo + 1)
    cur = e_target[lo - 1]
    # 起点：按目标仓位建仓（现实成本口径扣一次买入成本）
    nav = 1.0
    if mode != "fixed" and cur > 0:
        k = E300.idx[CAL[lo - 1]]
        nav *= 1 - cur * E300.cost(k, cur * size, "close", mode == "realF2")
    first = nav
    pend_since = None
    for s in range(lo, end_i + 1):
        tgt = e_target[s]
        k = E300.idx[CAL[s - 1]]
        cst = 0.0
        new = cur
        if tgt != cur:
            if pend_since is None:
                pend_since = s - 1
            side = "buy" if tgt > cur else "sell"
            if mode in ("realF", "realF2") and not E300.can(k, side):
                new = cur
            else:
                dlt = abs(tgt - cur)
                if mode == "fixed":
                    cst = 0.001 * dlt
                else:
                    cst = dlt * E300.cost(k, dlt * size * nav, "close", mode == "realF2")
                if log is not None:
                    log.append([CAL[s - 1], side, cst / dlt, s - 1 - pend_since])
                new = tgt
                pend_since = None
        else:
            pend_since = None
        rr = new * R[s] + (1 - new) * cash[s] - cst
        r[s - lo] = rr
        nav *= 1 + rr
        cur = new
    return r, first


def seg_stats(r, first, frm, to, end_i):
    """r 为收益日 i_w0..end_i；窗口 [frm 首个收益日, to]。first 为起点建仓成本后的净值（只在全期窗口计入）。"""
    a = IDX[frm] if frm in IDX else int(np.searchsorted(CAL, frm))
    b = IDX[to] if to in IDX else int(np.searchsorted(CAL, to, side="right")) - 1
    b = min(b, end_i)
    seg = r[a - i_w0:b - i_w0 + 1]
    base = first if a == i_w0 else 1.0
    nav = np.r_[1.0, base * np.cumprod(1 + seg)]
    return stats_nav([CAL[a - 1]] + CAL[a:b + 1], nav)


def pos_rule(name, e_target, cash, end_d, idx_fixed=True):
    end_i = IDX[end_d]
    lo_s, hi_s = SIZES[name]
    steps = {
        "S0": (R_IDX, "fixed", lo_s), "D1": (R_NAV, "fixed", lo_s), "D2": (R_PX, "fixed", lo_s),
        "D3": (R_PX, "real", lo_s), "S1": (R_PX, "realF", lo_s), "S2": (R_PX, "realF2", hi_s),
    }
    ones = np.ones(N)
    wins = {"full": W0, "y2015": "2015-01-05", "y2020": "2020-01-02", "y2023": "2023-01-03"}
    out = {"windows": {w: {} for w in wins}, "trades": {}}
    for st, (R, mode, size) in steps.items():
        log = [] if st in ("S1", "S2") else None
        r, first = pos_engine(e_target, R, cash, mode, size, end_i, log)
        rc, firstc = pos_engine(ones, R, cash, mode, size, end_i)
        # 对照「一直持有」：S0 / D1 / D2 不计成本
        for w, frm in wins.items():
            s = seg_stats(r, first, frm, end_d, end_i)
            c = seg_stats(rc, firstc, frm, end_d, end_i)
            out["windows"][w][st] = {"ann": s["ann"], "mdd": s["mdd"], "ctrlAnn": c["ann"], "ctrlMdd": c["mdd"],
                                     "dAnn": s["ann"] - c["ann"], "dMdd": s["mdd"] - c["mdd"], "years": s["years"]}
        if log is not None:
            out["trades"][st] = {"n": len(log), "avgCostBp": float(np.mean([x[2] for x in log]) * 1e4) if log else None,
                                 "deferred": int(sum(1 for x in log if x[3] > 0)),
                                 "deferDays": [x[3] for x in log if x[3] > 0],
                                 "deferredDates": [x[0] for x in log if x[3] > 0]}
    # 调仓日溢价
    pr = []
    for s in range(i_w0, end_i + 1):
        if e_target[s] != e_target[s - 1]:
            d = CAL[s - 1]
            nv = NAV300.get(d)
            if nv:
                pr.append(E300.c[E300.idx[d]] / nv - 1)
    pr = np.array(pr)
    out["premium"] = {"n": len(pr), "meanPct": float(pr.mean() * 100) if len(pr) else None,
                      "absMaxPct": float(np.abs(pr).max() * 100) if len(pr) else None,
                      "absMedPct": float(np.median(np.abs(pr)) * 100) if len(pr) else None}
    return out


# ---- A1b：沪深 300 指数择时（L-004 / L-056 口径）→ 510300
def a1b_exposure():
    P000300 = dict(splice("000300"))
    P000922 = dict(splice("000922"))
    a_d = [d for d in CAL if d in P000300]
    b_d = [d for d in CAL if d in P000922]
    bull = ratio_timing(a_d, [P000300[d] for d in a_d], b_d, [P000922[d] for d in b_d])
    # timingGold(fill='close') 在 H00300 上；返回收益日仓位 e[s] = 第 s−1 日收盘持仓
    gold, dead = macd_cross(HPX)
    pos = np.zeros(N)
    units, pend, buy_idx, last_bull = 0, None, -1, None
    eq = np.ones(N)
    cash = 1.0
    unitsv = 0.0
    for i in range(N):
        t = bull.get(CAL[i])
        if t is not None:
            last_bull = t
        is_bull = last_bull is not False
        if pend == "buy":
            unitsv = cash * (1 - 0.001) / HPX[i]
            cash = 0.0
            buy_idx = i
        elif pend == "sellOpen":
            cash = unitsv * HPX[i] * (1 - 0.001)
            unitsv = 0.0
        pend = None
        if i >= 120:
            if not unitsv and gold[i] and is_bull:
                pend = "buy"
            elif unitsv and dead[i]:
                if buy_idx == i:
                    pend = "sellOpen"
                else:
                    cash = unitsv * HPX[i] * (1 - 0.001)
                    unitsv = 0.0
        eq[i] = unitsv * HPX[i] if unitsv else cash
        pos[i] = 1.0 if unitsv else 0.0
    e = np.r_[pos[0], pos[:-1]]
    return e, eq


E_A1B, EQ_A1B_TG = a1b_exposure()


def a1b_check():
    """同一引擎两种写法互核：timingGold 权益 vs 仓位公式（收盘成交、0.1%、空仓现金 0）。"""
    lo = i_w0
    zero = np.zeros(N)
    r = orig_returns(E_A1B, HRET, zero, 0.001, lo, N - 1)
    nav = np.cumprod(1 + r)
    tg = EQ_A1B_TG[lo:] / EQ_A1B_TG[lo - 1]
    return {"maxRelDiff": float(np.max(np.abs(nav / tg - 1)))}


# ---------------------------------------------------------------- A2 可转债
sys.path.insert(0, str(ROOT / "docs/research/cbond-double-low-2026-11-30"))
from common_data import Data  # noqa: E402

D = Data()
CB_CAL = D.cal
CB_POS = D.pos
CB_START, CB_END = pd.Timestamp("2018-01-02"), pd.Timestamp(END)
KAPPA = 0.0015


def cb_points():
    s = pd.Series(range(len(CB_CAL)), index=CB_CAL)
    g = s.groupby(CB_CAL.to_period("M")).max()
    pts = []
    for t in g.values:
        t = int(t)
        if t + 1 >= len(CB_CAL):
            continue
        e = t + 1
        if CB_CAL[e] < CB_START or CB_CAL[e] > CB_END:
            continue
        pts.append((t, e))
    return pts


PTS = cb_points()
I_END = D.pos[CB_END]


def cb_pick(t):
    el = D.eligible(t)
    if len(el) == 0:
        return np.array([], dtype=int)
    sc = D.close[t, el] + D.prem[t, el]
    order = np.lexsort((np.array([D.codes[k] for k in el]), sc))
    return el[order[:20]]


SELS = [cb_pick(t) for t, _ in PTS]


def cb_backtest_orig(sels, kappa=KAPPA):
    """L-093 run.py backtest 原样。"""
    W = D.W
    nav = np.full(len(CB_CAL), np.nan)
    i0 = PTS[0][1]
    nav_val, prev_w = 1.0, None
    for p, (t, e) in enumerate(PTS):
        nxt = PTS[p + 1][1] if p + 1 < len(PTS) else I_END
        sel = sels[p]
        k = len(sel)
        new_w = {int(b): 1.0 / k for b in sel}
        if prev_w is None:
            tr = sum(new_w.values())
        else:
            keys = set(new_w) | set(prev_w)
            tr = sum(abs(new_w.get(b, 0.0) - prev_w.get(b, 0.0)) for b in keys)
        nav_val *= 1 - kappa * tr
        cols = np.array(sel, dtype=int)
        g = W[e:nxt + 1, cols] / W[e, cols]
        nav[e:nxt + 1] = nav_val * g.mean(axis=1)
        endg = g[-1]
        tot = endg.sum()
        alive = (D.last[cols] >= nxt) | D.alive_end[cols]
        prev_w = {int(b): float(endg[q] / tot) for q, b in enumerate(cols) if alive[q]}
        nav_val = nav[nxt]
    s = pd.Series(nav, index=CB_CAL).loc[CB_CAL[i0]:CB_END].ffill()
    return s / s.iloc[0]


# 新浪转债日线 → 日历矩阵
NB, ND = len(D.codes), len(CB_CAL)
CB_V = np.full((ND, NB), np.nan)
CB_H = np.full((ND, NB), np.nan)
CB_L = np.full((ND, NB), np.nan)
CB_C = np.full((ND, NB), np.nan)
CB_HAS = np.zeros(NB, bool)
COLIDX = {c: j for j, c in enumerate(D.codes)}
cb_close_check = {"rows": 0, "mismatch": 0}
for c, rows in SNAP["bond"].items():
    j = COLIDX.get(c)
    if j is None:
        continue
    CB_HAS[j] = True
    for d, o, h, l, cl, v in rows:
        ts = pd.Timestamp(d)
        if ts in CB_POS:
            i = CB_POS[ts]
            CB_V[i, j], CB_H[i, j], CB_L[i, j], CB_C[i, j] = v, h, l, cl
            if D.first[j] <= i <= D.last[j] and np.isfinite(D.close[i, j]):
                cb_close_check["rows"] += 1
                if abs(cl / D.close[i, j] - 1) > 0.002:
                    cb_close_check["mismatch"] += 1
CB_AMT = CB_V * (CB_H + CB_L + CB_C) / 3
# 成本模型输入：σ 用 L-093 收盘（全价）日收益；V 用新浪成交额
CB_RET = np.full((ND, NB), np.nan)
CB_RET[1:] = D.close[1:] / D.close[:-1] - 1
CB_SIG = pd.DataFrame(CB_RET).shift(1).rolling(20, min_periods=5).std(ddof=1).values
_amt = pd.DataFrame(np.where(CB_V > 0, CB_AMT, np.nan))
CB_ADV = _amt.shift(1).rolling(20, min_periods=1).mean().values
CB_AR = np.full((ND, NB), np.nan)
for j in range(NB):
    if CB_HAS[j]:
        h, l, cl = CB_H[:, j], CB_L[:, j], CB_C[:, j]
        ok = np.isfinite(cl)
        if ok.sum() > 25:
            idx = np.where(ok)[0]
            ar = abdi_ranaldo(h[idx], l[idx], cl[idx])
            CB_AR[idx, j] = ar
SINA_RET = np.full((ND, NB), np.nan)
SINA_RET[1:] = CB_C[1:] / CB_C[:-1] - 1
LIMIT_DAY = CB_POS[pd.Timestamp("2022-08-01")] if pd.Timestamp("2022-08-01") in CB_POS else int(np.searchsorted(CB_CAL, pd.Timestamp("2022-08-01")))


def cb_can(i, j, side):
    if not CB_HAS[j]:
        return True
    v = CB_V[i, j]
    if not (np.isfinite(v) and v > 0):
        return False
    if i >= LIMIT_DAY and CB_H[i, j] == CB_L[i, j] and np.isfinite(SINA_RET[i, j]):
        if side == "buy" and SINA_RET[i, j] >= 0.195:
            return False
        if side == "sell" and SINA_RET[i, j] <= -0.195:
            return False
    return True


def cb_cost(i, j, Q, s2=False):
    return cost_frac(Q, D.close[i, j], CB_SIG[i, j], CB_ADV[i, j], CB_AR[i, j], s2)


def cb_backtest_real(sels, size, feas=True, s2=False, fixed=None, log=None):
    """逐券、逐日记账的转债回测（SPEC 3.4）。fixed=κ 时用固定成本（内部一致性核对）。"""
    W = D.W
    nav = np.full(ND, np.nan)
    hold = {}            # j → 市值
    term = set()         # 已走到最后交易日、已转现金的（市值随 W 走，即现金）
    cash = 0.0
    pend_buy, pend_sell = {}, {}
    e0 = PTS[0][1]
    total = 1.0
    cash = 1.0

    def cf(i, j, Q):
        if fixed is not None:
            return fixed
        return cb_cost(i, j, Q * size, s2)

    for p, (t, e) in enumerate(PTS):
        nxt = PTS[p + 1][1] if p + 1 < len(PTS) else I_END
        # 作废未成交单
        for j, amt in pend_buy.items():
            cash += amt
        pend_buy.clear()
        pend_sell.clear()
        for j in list(term):
            cash += hold.pop(j)
        term.clear()
        navv = cash + sum(hold.values())
        sel = [int(b) for b in SELS[p]] if sels is None else [int(b) for b in sels[p]]
        k = len(sel)
        tgt0 = navv / k
        blocked_keep, blocked_buy, exec_tr = {}, [], []
        for j in set(hold) | set(sel):
            cur = hold.get(j, 0.0)
            tgt = tgt0 if j in sel else 0.0
            dlt = tgt - cur
            if abs(dlt) < 1e-15:
                continue
            side = "buy" if dlt > 0 else "sell"
            if feas and not cb_can(e, j, side):
                if j not in sel:
                    blocked_keep[j] = cur
                    pend_sell[j] = True
                elif cur == 0:
                    blocked_buy.append(j)
                else:
                    blocked_keep[j] = cur
                if log is not None:
                    log.append(["defer", str(CB_CAL[e].date()), D.codes[j], side])
                continue
            exec_tr.append((j, dlt))
        tc = sum(abs(d) * cf(e, j, abs(d)) for j, d in exec_tr)
        if log is not None:
            for j, d in exec_tr:
                log.append(["trade", str(CB_CAL[e].date()), D.codes[j], "buy" if d > 0 else "sell", cf(e, j, abs(d)), abs(d) * size / CB_AMT[e, j] if CB_HAS[j] and np.isfinite(CB_AMT[e, j]) and CB_AMT[e, j] > 0 else None, abs(d)])
        navv2 = navv - tc
        reserve = navv2 / k
        avail = navv2 - sum(blocked_keep.values()) - reserve * len(blocked_buy)
        exec_sel = [j for j in sel if j not in blocked_keep and j not in blocked_buy]
        new_hold = dict(blocked_keep)
        if exec_sel:
            each = avail / len(exec_sel)
            for j in exec_sel:
                new_hold[j] = each
            cash = 0.0
        else:
            cash = avail
        for j in blocked_buy:
            pend_buy[j] = reserve
        hold = new_hold
        nav[e] = cash + sum(hold.values()) + sum(pend_buy.values())
        for i in range(e + 1, nxt + 1):
            cr = D.cash_daily.values[i]
            cash *= 1 + cr
            for j in list(pend_buy):
                pend_buy[j] *= 1 + cr
            for j in list(hold):
                hold[j] *= W[i, j] / W[i - 1, j]
            # 最后交易日：收盘卖出（计成本），之后随 W 为现金
            for j in list(hold):
                if j not in term and D.last[j] == i and not D.alive_end[j]:
                    c = 0.0 if fixed is not None else cf(i, j, hold[j])  # 原口径最后交易日不计卖出成本
                    hold[j] *= 1 - c
                    term.add(j)
                    pend_sell.pop(j, None)
                    if log is not None:
                        log.append(["final", str(CB_CAL[i].date()), D.codes[j], "sell", c, None])
            # 顺延单
            if i < nxt:
                for j in list(pend_sell):
                    if j in term:
                        pend_sell.pop(j)
                        continue
                    if cb_can(i, j, "sell"):
                        v = hold.pop(j)
                        c = cf(i, j, v)
                        cash += v * (1 - c)
                        pend_sell.pop(j)
                        if log is not None:
                            log.append(["late", str(CB_CAL[i].date()), D.codes[j], "sell", c, None])
                for j in list(pend_buy):
                    if D.last[j] <= i and not D.alive_end[j]:
                        cash += pend_buy.pop(j)
                        continue
                    if cb_can(i, j, "buy"):
                        amt = pend_buy.pop(j)
                        c = cf(i, j, amt)
                        hold[j] = amt * (1 - c)
                        if log is not None:
                            log.append(["late", str(CB_CAL[i].date()), D.codes[j], "buy", c, None])
            nav[i] = cash + sum(hold.values()) + sum(pend_buy.values())
    s = pd.Series(nav, index=CB_CAL).loc[CB_CAL[e0]:CB_END].ffill()
    return s / s.iloc[0]


H_NAV = D.h832.loc[CB_START:CB_END] / D.h832.loc[CB_START]


def cb_stats(nav, frm):
    s = nav.loc[pd.Timestamp(frm):]
    s = s / s.iloc[0]
    days = (s.index[-1] - s.index[0]).days
    return {"ann": 100 * (s.iloc[-1] ** (365.25 / days) - 1), "mdd": 100 * float((s / s.cummax() - 1).min()), "years": days / 365.25}


def run_a2():
    lo, hi = SIZES["A2"]
    navs = {"S0": cb_backtest_orig(SELS)}
    navs["S0_engine"] = cb_backtest_real(None, lo, feas=False, fixed=KAPPA)
    navs["D3"] = cb_backtest_real(None, lo, feas=False)
    log1, log2 = [], []
    navs["S1"] = cb_backtest_real(None, lo, feas=True, log=log1)
    navs["S2"] = cb_backtest_real(None, hi, feas=True, s2=True, log=log2)
    wins = {"full": "2018-01-02", "y2020": "2020-01-02", "y2023": "2023-01-03"}
    out = {"windows": {w: {} for w in wins}}
    for w, frm in wins.items():
        h = cb_stats(H_NAV, frm)
        for k, nv in navs.items():
            s = cb_stats(nv, frm)
            out["windows"][w][k] = {"ann": s["ann"], "mdd": s["mdd"], "ctrlAnn": h["ann"], "ctrlMdd": h["mdd"],
                                    "dAnn": s["ann"] - h["ann"], "dMdd": s["mdd"] - h["mdd"], "years": s["years"]}

    def tstats(log, size_for_log):
        tr = [x for x in log if x[0] == "trade"]
        fin = [x for x in log if x[0] == "final"]
        late = [x for x in log if x[0] == "late"]
        dfr = [x for x in log if x[0] == "defer"]
        part = np.array([x[5] for x in tr if x[5] is not None])
        costs = np.array([x[4] for x in tr])
        wq = np.array([x[6] for x in tr])
        return {"trades": len(tr), "finalSells": len(fin), "deferred": len(dfr), "lateFilled": len(late),
                "avgCostBp": float(costs.mean() * 1e4), "wAvgCostBp": float((costs * wq).sum() / wq.sum() * 1e4),
                "tinyTrades": int((wq * size_for_log < 20000).sum()), "medCostBp": float(np.median(costs) * 1e4),
                "p90CostBp": float(np.percentile(costs, 90) * 1e4),
                "avgFinalCostBp": float(np.mean([x[4] for x in fin]) * 1e4) if fin else None,
                "over10pct": int((part > 0.10).sum()), "over20pct": int((part > 0.20).sum()),
                "partMedPct": float(np.median(part) * 100) if len(part) else None,
                "noSina": int(sum(1 for x in tr if x[5] is None))}

    out["trades"] = {"S1": tstats(log1, lo), "S2": tstats(log2, hi)}
    out["yearsS1"] = {}
    for y in range(2018, 2027):
        def yr(nv):
            s = nv.loc[:f"{y}-12-31"]
            prev = nv.loc[:f"{y - 1}-12-31"]
            base = prev.iloc[-1] if len(prev) else nv.iloc[0]
            return 100 * (s.iloc[-1] / base - 1)
        out["yearsS1"][y] = {"S0": yr(navs["S0"]), "S1": yr(navs["S1"]), "H": yr(H_NAV)}
    out["navMonthly"] = {k: [[str(d.date()), r6(v)] for d, v in navs[k].resample("ME").last().items()] for k in ("S0", "S1")}
    out["navMonthly"]["H"] = [[str(d.date()), r6(v)] for d, v in H_NAV.resample("ME").last().items()]
    return out


# ---------------------------------------------------------------- 读法（SPEC 第 7 节）
def size_label(x):
    if x < 0:
        return "现实成本低于原假设"
    if x < 0.3:
        return "可忽略"
    if x < 1:
        return "小"
    if x < 2:
        return "中"
    return "大"


def sign(x):
    return 0 if abs(x) < 1e-12 else (1 if x > 0 else -1)


def flips(name, win, defensive):
    out = []
    for w, st in win.items():
        s0 = st["S0"]
        for sc in ("S1", "S2"):
            s = st[sc]
            if "dAnn" in s0:
                fa = sign(s0["dAnn"]) != 0 and sign(s["dAnn"]) != 0 and sign(s0["dAnn"]) != sign(s["dAnn"])
                fm = defensive and sign(s0["dMdd"]) != 0 and sign(s["dMdd"]) != 0 and sign(s0["dMdd"]) != sign(s["dMdd"])
            else:  # A1
                fa = sign(s0["excessMed"]) != sign(s["excessMed"]) or ((s0["beat"] * 2 > s0["n"]) != (s["beat"] * 2 > s["n"]))
                fm = sign(s0["dMddMed"]) != sign(s["dMddMed"])
            if fa or fm:
                out.append({"rule": name, "window": w, "scenario": sc, "ann": bool(fa), "mdd": bool(fm)})
    return out


def main():
    res = {"study": "L-108", "kind": "audit", "end": END, "inputs": SHA, "params": {
        "commission": COMM, "minCommission": MINC, "tick": TICK, "impactK": KIMP, "impactCap": CAP, "sizes": SIZES}}
    rep = {"A1": a1_reproduce(), **a3_a4_reproduce(), "A1bEngine": a1b_check()}
    res["dataChecks"] = {"etfSinaVsL095": etf_crosscheck(), "cbSinaVsL093": cb_close_check,
                         "cbBondsWithSina": int(CB_HAS.sum()), "etfCalendar": ETF_CAL_OK}
    print("复现", json.dumps(rep, ensure_ascii=False))
    a2 = run_a2()
    rep["A2"] = {"cagr": a2["windows"]["full"]["S0"]["ann"], "mdd": a2["windows"]["full"]["S0"]["mdd"],
                 "engineFixedCagr": a2["windows"]["full"]["S0_engine"]["ann"]}
    res["reproduction"] = rep
    a1 = run_a1()
    a1b = pos_rule("A1b", E_A1B, np.zeros(N), END)
    a3 = pos_rule("A3", E_A3, CASH_15, "2023-10-31")
    a4 = pos_rule("A4", E_A4, CASH_SH, END)
    res["rules"] = {"A1": a1, "A1b": a1b, "A2": a2, "A3": a3, "A4": a4}
    fl = flips("A1", a1["windows"], True) + flips("A1b", a1b["windows"], True) + flips("A3", a3["windows"], True) \
        + flips("A4", a4["windows"], True) + flips("A2", {w: {k: v for k, v in x.items() if k in ("S0", "S1", "S2")} for w, x in a2["windows"].items()}, False)
    res["flips"] = fl
    summ = {}
    for name, r in res["rules"].items():
        summ[name] = {}
        for w, st in r["windows"].items():
            if name == "A1":
                summ[name][w] = {"discount": st["S0"]["annMed"] - st["S1"]["annMed"],
                                 "discountExcess": st["S0"]["excessMed"] - st["S1"]["excessMed"],
                                 "label": size_label(st["S0"]["annMed"] - st["S1"]["annMed"])}
            else:
                summ[name][w] = {"discount": st["S0"]["ann"] - st["S1"]["ann"],
                                 "discountDelta": st["S0"]["dAnn"] - st["S1"]["dAnn"],
                                 "label": size_label(st["S0"]["ann"] - st["S1"]["ann"])}
    res["summary"] = summ
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=lambda o: o.item() if hasattr(o, "item") else str(o)))
    for name, r in res["rules"].items():
        for w, st in r["windows"].items():
            print(name, w, {k: {kk: round(vv, 2) for kk, vv in v.items() if isinstance(vv, (int, float))} for k, v in st.items()})
    print("翻转", fl)
    print("A1 成交", json.dumps(a1["trades"], ensure_ascii=False), json.dumps(a1["premium"], ensure_ascii=False))
    print("A2 成交", json.dumps(a2["trades"], ensure_ascii=False))
    for n in ("A1b", "A3", "A4"):
        print(n, "成交", {k: {kk: vv for kk, vv in v.items() if kk not in ("deferDays",)} for k, v in res["rules"][n]["trades"].items()}, res["rules"][n]["premium"])


if __name__ == "__main__":
    main()
