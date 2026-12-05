"""L-137 主实现：C1 转债 BS 定价偏离、C2 商品截面 carry 与探索网格。口径见 SPEC.md（冻结后不改）。

C1 直接 import L-093 的数据层与回测引擎（common_data.py / run.py），保证成交、成本、退市处理与 L-093 一致。
输出：本目录 results.json。
"""
import gzip
import importlib.util
import json
import math
import pathlib
import sys

import numpy as np
import pandas as pd
from scipy.special import ndtr

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
L093_DIR = ROOT / "docs/research/cbond-double-low-2026-11-30"
sys.path.insert(0, str(L093_DIR))
sys.path.insert(0, str(HERE))
_spec = importlib.util.spec_from_file_location("l093run", L093_DIR / "run.py")
L = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(L)
import cb_terms  # noqa: E402
import fut_data  # noqa: E402

SEED = 20261206
D = L.D
CAL = L.CAL

# =====================================================================================
# C1 转债 BS 理论价
# =====================================================================================
TERMS = cb_terms.load_terms()
NB = len(D.codes)
VD = np.array([pd.Timestamp(TERMS[c]["value_date"]) if c in TERMS and TERMS[c]["value_date"] else pd.NaT for c in D.codes])
YRS = np.array([TERMS[c]["years"] if c in TERMS else 0 for c in D.codes])
RED = np.array([TERMS[c]["redeem"] if c in TERMS else np.nan for c in D.codes])
TRIG = np.array([TERMS[c]["trigger"] if c in TERMS else 130.0 for c in D.codes])
RATES = [TERMS[c]["rates"] if c in TERMS else [] for c in D.codes]
def add_years(vd, k):
    try:
        return vd.replace(year=vd.year + k)
    except ValueError:
        return vd.replace(year=vd.year + k, day=28)


MATURITY = np.array([add_years(vd, int(y)) if (not pd.isna(vd) and y >= 3) else pd.NaT
                     for vd, y in zip(VD, YRS)], dtype="datetime64[ns]")

# 波动率：转股价不变日的 CV 日对数变化，120 日窗口至少 60 个
_cv = pd.DataFrame(D.cval)
_cp = pd.DataFrame(L.CONVP).ffill()  # 快照里转股价只在部分行有值，沿用最近一次公布值
_lr = np.log(_cv / _cv.shift(1))
_lr[(_cp != _cp.shift(1)) | _cp.isna() | _cp.shift(1).isna()] = np.nan
SIGMA = (_lr.rolling(120, min_periods=60).std() * np.sqrt(252)).values


def bs_theory(i, e):
    """第 i 日、列 e 的 BS 理论价与资格掩码（条款 / 剩余期限 / 波动率可用）。"""
    d = CAL[i]
    r = float(D.cash_rate.iloc[i])
    y = r + 0.02
    V = np.full(len(e), np.nan)
    for q, j in enumerate(e):
        mat = MATURITY[j]
        if pd.isna(mat):
            continue
        T = (pd.Timestamp(mat) - d).days / 365.25
        sig = SIGMA[i, j]
        cv = D.cval[i, j]
        R = RED[j]
        if T < 0.25 or not np.isfinite(sig) or sig <= 0 or not np.isfinite(cv) or not np.isfinite(R):
            continue
        vd = VD[j]
        pv = 0.0
        for k, c in enumerate(RATES[j][: int(YRS[j]) - 1], start=1):
            t = (add_years(vd, k) - d).days / 365.25
            if t > 0:
                pv += c * math.exp(-y * t)
        pv += R * math.exp(-y * T)
        sT = sig * math.sqrt(T)
        d1 = (math.log(cv / R) + (r + 0.5 * sig * sig) * T) / sT
        call = cv * ndtr(d1) - R * math.exp(-r * T) * ndtr(d1 - sT)
        V[q] = pv + call
    return V


def c1_pool(i, trigger=True):
    e = D.eligible(i)
    if len(e) == 0:
        return e, np.array([])
    V = bs_theory(i, e)
    ok = np.isfinite(V)
    if trigger:
        ok &= D.cval[i, e] < TRIG[e]
    e2 = e[ok]
    dev = D.close[i, e2] / V[ok] - 1
    return e2, dev


_POOL_CACHE = {}


def pool_cached(i, trigger=True):
    k = (i, trigger)
    if k not in _POOL_CACHE:
        _POOL_CACHE[k] = c1_pool(i, trigger)
    return _POOL_CACHE[k]


def pick_low(e, s, n):
    if len(e) == 0:
        return np.array([], dtype=int)
    order = np.lexsort((np.array([D.codes[k] for k in e]), s))
    return e[order[:n]]


def rule_bs(i, n=20, trigger=True):
    e, dev = pool_cached(i, trigger)
    return pick_low(e, dev, n)


def rule_mix(i, n=20):
    """X4：BS 偏离排名与双低排名取平均（在 C1 资格池内）。"""
    e, dev = pool_cached(i, True)
    if len(e) == 0:
        return e
    dl = D.close[i, e] + D.prem[i, e]
    r1 = pd.Series(dev).rank().values
    r2 = pd.Series(dl).rank().values
    return pick_low(e, (r1 + r2) / 2, n)


def gates_c1(navs, H, lag_nav, cost2_nav, p_adj, nav_key="C1"):
    st = L.stats(navs[nav_key])
    hs = L.stats(H)
    g = {}
    g["O1"] = {"value": st["cagr"] - hs["cagr"], "pass": st["cagr"] - hs["cagr"] >= 2.0}
    g["O2"] = {"value": st["mdd"] - hs["mdd"], "pass": st["mdd"] - hs["mdd"] >= -3.0}
    g["O3"] = {"value": st["sharpe"] - hs["sharpe"], "pass": st["sharpe"] >= hs["sharpe"]}
    halves = []
    for a, b in ((L.START, L.HALF), (L.HALF, L.END)):
        s1, h1 = L.stats(navs[nav_key], a, b), L.stats(H, a, b)
        halves.append({"cagrDiff": s1["cagr"] - h1["cagr"], "mddDiff": s1["mdd"] - h1["mdd"]})
    g["R1"] = {"halves": halves, "pass": all(x["cagrDiff"] > 0 and x["mddDiff"] >= -6.0 for x in halves)}
    sl = L.stats(lag_nav)
    g["R2"] = {"cagrDiff": sl["cagr"] - hs["cagr"], "mddDiff": sl["mdd"] - hs["mdd"],
               "pass": sl["cagr"] - hs["cagr"] >= 2.0 and sl["mdd"] - hs["mdd"] >= -3.0}
    g["R3"] = {"pHolm": p_adj, "pass": p_adj <= 0.10}
    yc, yh = L.year_rets(navs[nav_key]), L.year_rets(H)
    best = max(yc, key=lambda y: math.log(1 + yc[y] / 100) - math.log(1 + yh[y] / 100))
    a, b = L.drop_year_cagr(navs[nav_key], H, best)
    g["R4"] = {"year": int(best), "cagrDiff": a - b, "pass": a - b > 0}
    s5 = L.stats(cost2_nav)
    g["R5"] = {"cagrDiff": s5["cagr"] - hs["cagr"], "mddDiff": s5["mdd"] - hs["mdd"],
               "pass": s5["cagr"] - hs["cagr"] >= 2.0 and s5["mdd"] - hs["mdd"] >= -3.0}
    s6, h6 = L.stats(navs[nav_key], "2020-01-02"), L.stats(H, "2020-01-02")
    g["R6"] = {"cagrDiff": s6["cagr"] - h6["cagr"], "mddDiff": s6["mdd"] - h6["mdd"],
               "pass": s6["cagr"] - h6["cagr"] > 0 and s6["mdd"] - h6["mdd"] >= -6.0}
    return g


def cb_part():
    pts = L.PTS_M
    out = {}
    sels = {
        "C1": [rule_bs(t) for t, _ in pts],
        "DL": [L.rule_c1(t) for t, _ in pts],
        "X1": [rule_bs(t, 10) for t, _ in pts],
        "X2": [rule_bs(t, 30) for t, _ in pts],
        "X3": [rule_bs(t, 20, False) for t, _ in pts],
        "X4": [rule_mix(t) for t, _ in pts],
        "POOL": [pool_cached(t)[0] for t, _ in pts],
    }
    navs, turns = {}, {}
    for k, s in sels.items():
        navs[k], turns[k] = L.backtest(s)
    navs["H"] = L.H_NAV
    stats = {}
    for k, v in navs.items():
        s = L.stats(v)
        for a, lab in (("2020-01-02", "from2020"), ("2023-01-03", "from2023"), ("2025-01-02", "from2025")):
            ss = L.stats(v, a)
            s[lab] = ss["cagr"]
            s[lab + "Mdd"] = ss["mdd"]
        s["firstHalf"] = L.stats(v, L.START, L.HALF)["cagr"]
        s["secondHalf"] = L.stats(v, L.HALF, L.END)["cagr"]
        s["firstHalfMdd"] = L.stats(v, L.START, L.HALF)["mdd"]
        if k in turns:
            s["turnover"] = 100 * turns[k]
        stats[k] = s
    c1s = sels["C1"]
    stats["C1"]["avgHold"] = float(np.mean([len(x) for x in c1s]))
    stats["C1"]["avgPool"] = float(np.mean([len(x) for x in sels["POOL"]]))
    stats["C1"]["avgPrice"] = float(np.mean([np.mean(D.close[t, s]) for (t, _), s in zip(pts, c1s) if len(s)]))
    stats["C1"]["avgPremium"] = float(np.mean([np.mean(D.prem[t, s]) for (t, _), s in zip(pts, c1s) if len(s)]))
    devs = []
    for (t, _), s in zip(pts, c1s):
        e, dv = pool_cached(t)
        m = dict(zip(e.tolist(), dv.tolist()))
        devs += [m[int(b)] for b in s]
    stats["C1"]["avgDev"] = 100 * float(np.mean(devs))
    pool_dev = [float(np.median(pool_cached(t)[1])) for t, _ in pts if len(pool_cached(t)[1])]
    stats["C1"]["poolMedianDev"] = 100 * float(np.mean(pool_dev))
    overlap = [len(set(a.tolist()) & set(b.tolist())) / max(1, len(a)) for a, b in zip(c1s, sels["DL"])]
    stats["C1"]["overlapWithDL"] = 100 * float(np.mean(overlap))
    out["stats"] = stats
    out["years"] = {k: L.year_rets(navs[k]) for k in ("C1", "DL", "H")}
    # 2020-10 至 2021-02 踩踏段（L-093 R1 卡住的段）
    out["crash2021"] = {k: {"ret": L.seg_ret(navs[k], "2020-09-30", "2021-02-26"), "mdd": L.stats(navs[k], "2020-09-30", "2021-02-26")["mdd"]}
                        for k in ("C1", "DL", "H")}
    # 门槛所需
    lag_nav = L.backtest(L.lagged(c1s))[0]
    cost2_nav = L.backtest(c1s, kappa=2 * L.KAPPA)[0]
    p, vals = L.placebo(lambda t: pool_cached(t)[0], stats["C1"]["cagr"], draws=1000, seed=SEED)
    out["placebo"] = {"p": p, "median": float(np.median(vals)), "p90": float(np.percentile(vals, 90))}
    out["_navs"] = navs
    out["_lag"] = lag_nav
    out["_cost2"] = cost2_nav
    # X5 五分组多空（不计成本）
    q_sels = {q: [] for q in range(5)}
    for t, _ in pts:
        e, dv = pool_cached(t)
        if len(e) < 10:
            for q in range(5):
                q_sels[q].append(np.array([], dtype=int))
            continue
        order = np.lexsort((np.array([D.codes[k] for k in e]), dv))
        for q, chunk in enumerate(np.array_split(e[order], 5)):
            q_sels[q].append(chunk)
    qnav = {q: L.backtest(q_sels[q], kappa=0.0)[0] for q in range(5)}
    pnav = L.backtest(sels["POOL"], kappa=0.0)[0]

    def mret(nav):
        ex = [CAL[e] for _, e in pts] + [L.END]
        s = nav.reindex(pd.DatetimeIndex(ex), method="ffill")
        return s.pct_change().dropna()

    mq = {q: mret(qnav[q]) for q in range(5)}
    mp = mret(pnav)
    ls = mq[0] - mq[4]
    lm = mq[0] - mp

    def tstat(x):
        return float(x.mean() / (x.std(ddof=1) / math.sqrt(len(x))))

    out["X5"] = {
        "quintileCagr": [L.stats(qnav[q])["cagr"] for q in range(5)],
        "lsMonthly": 100 * float(ls.mean()), "lsT": tstat(ls),
        "q1MinusPoolMonthly": 100 * float(lm.mean()), "q1MinusPoolT": tstat(lm),
        "lsMonthlyFrom2020": 100 * float(ls[ls.index >= "2020-01-01"].mean()),
        "lsMonthlyFrom2023": 100 * float(ls[ls.index >= "2023-01-01"].mean()),
        "months": int(len(ls)),
    }
    return out


# =====================================================================================
# C2 商品截面 carry
# =====================================================================================
KF, KS, KB = 0.0005, 0.0010, 0.0005
L092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
L082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())


def on_date(rows, dates):
    src = sorted((d, float(v)) for d, v, *_ in rows)
    out, j, last = [], 0, None
    for d in dates:
        while j < len(src) and src[j][0] <= d:
            last = src[j][1]
            j += 1
        out.append(last)
    return out


DAYCAL = sorted(d for d, *_ in L092["csi_H00300"] if d != "2018-06-18")
SHIB = sorted((d, float(v)) for d, v in L082["series"]["shibor_3m"]["rows"])


def cash_growth(a, b):
    """(a, b] 交易日按前一日 Shibor 3M / 252 复利。"""
    g, j, last = 1.0, 0, None
    for d in DAYCAL:
        if d <= a:
            continue
        if d > b:
            break
        while j < len(SHIB) and SHIB[j][0] < d:
            last = SHIB[j][1]
            j += 1
        rate = last if last is not None else 1.80
        g *= 1 + rate / 100 / 252
    return g - 1


def month_stats(r, cash):
    """r、cash：月收益数组。年化、回撤（月末净值）、夏普（月超额 / 标准差 × √12）。"""
    r = np.asarray(r, dtype=float)
    nav = np.cumprod(1 + r)
    n = len(r)
    cagr = nav[-1] ** (12 / n) - 1
    full = np.concatenate([[1.0], nav])
    mdd = (full / np.maximum.accumulate(full) - 1).min()
    ex = r - np.asarray(cash)
    sh = ex.mean() / r.std(ddof=1) * math.sqrt(12)
    return {"cagr": 100 * cagr, "mdd": 100 * mdd, "sharpe": float(sh), "vol": 100 * float(r.std(ddof=1) * math.sqrt(12)), "months": n}


class Fut:
    def __init__(self):
        self.res, self.missing = fut_data.build()
        self.months = [m for m, *_ in self.res]
        E = [x[2] for x in self.res]
        self.E = E
        h = on_date(L092["csi_H00300"], E)
        b = on_date(L092["em_000012"], E)
        self.rS = [h[k + 1] / h[k] - 1 for k in range(len(E) - 1)]
        self.rB = [b[k + 1] / b[k] - 1 for k in range(len(E) - 1)]
        self.rC = [cash_growth(E[k], E[k + 1]) for k in range(len(E) - 1)]
        self.n = [len(x[3]) for x in self.res]
        self.k0 = next(k for k, n in enumerate(self.n) if n >= fut_data.MIN_N)

    def leg(self, score_fn, kf=KF, long_only=False, lag=False, vol_target=None, rng=None):
        """期货腿逐月收益（持有月 k：E_k → E_{k+1}），从 k0 起。score_fn(k) → {品种: 分数}，高 = 做多。"""
        out, prev_w, ls_hist = [], {}, []
        for k in range(self.k0, len(self.res) - 1):
            sig = self.res[k][3]
            sc = score_fn(k)
            if lag:
                prev = score_fn(k - 1) if k - 1 >= 0 else {}
                sc = {v: prev[v] for v in sc if v in prev}
            sc = {v: s for v, s in sc.items() if v in sig and s is not None and np.isfinite(s)}
            if rng is not None:
                vs = list(sc)
                vals = rng.permutation([sc[v] for v in vs])
                sc = dict(zip(vs, vals))
            n = len(sc)
            w = {}
            rl = rs = 0.0
            if n >= fut_data.MIN_N:
                order = sorted(sc, key=lambda v: (sc[v], v))
                q = n // 3
                longs, shorts = order[-q:], order[:q]
                scale = 1.0
                if vol_target is not None and len(ls_hist) >= 6:
                    vol = np.std(ls_hist[-6:], ddof=1) * math.sqrt(12)
                    scale = min(1.0, vol_target / vol) if vol > 0 else 1.0
                if long_only:
                    for v in longs:
                        w[(v, sig[v]["H"], 1)] = scale / q
                    rl = np.mean([sig[v]["rH"] for v in longs])
                else:
                    for v in longs:
                        w[(v, sig[v]["H"], 1)] = 0.5 * scale / q
                    for v in shorts:
                        w[(v, sig[v]["H"], -1)] = 0.5 * scale / q
                    rl = np.mean([sig[v]["rH"] for v in longs])
                    rs = np.mean([sig[v]["rH"] for v in shorts])
                ls_hist.append(rl - rs if not long_only else rl)
                gross = sum(w.values())
                spread = (scale * rl) if long_only else 0.5 * scale * (rl - rs)
            else:
                gross, spread = 0.0, 0.0
            keys = set(w) | set(prev_w)
            turn = sum(abs(w.get(x, 0.0) - prev_w.get(x, 0.0)) for x in keys)
            cash_share = 1 - 0.2 * gross
            out.append(cash_share * self.rC[k] + spread - kf * turn)
            prev_w = w
        return out

    def portfolio(self, leg, other=None, ks=KS, kb=KB, w_s=0.7):
        """70% 沪深 300 + 30% 另一腿（leg 为期货腿收益，或 other='bond' / 'cash'），每月调回。"""
        rs = self.rS[self.k0:]
        if other == "bond":
            ro, ko = self.rB[self.k0:], kb
        elif other == "cash":
            ro, ko = self.rC[self.k0:], 0.0
        else:
            ro, ko = leg, 0.0
        out = []
        for k in range(len(rs)):
            if k == 0:
                cost = w_s * ks + (1 - w_s) * ko
            else:
                a = w_s * (1 + rs[k - 1])
                b = (1 - w_s) * (1 + ro[k - 1])
                ds = abs(a / (a + b) - w_s)
                cost = ds * ks + ds * ko
            out.append((1 - cost) * (1 + w_s * rs[k] + (1 - w_s) * ro[k]) - 1)
        return out

    def window(self, start_month=None):
        ms = self.months[self.k0:len(self.res) - 1]
        if start_month is None:
            return 0
        return next(i for i, m in enumerate(ms) if m >= start_month)

    def stats(self, r, a=0, b=None):
        cash = self.rC[self.k0:]
        return month_stats(r[a:b], cash[a:b])


def score_carry(F):
    return lambda k: {v: s["carry"] for v, s in F.res[k][3].items()}


def chain_sum(F, key, k, look=12):
    """品种 v 在月 k−look…k−1 的 key 合约链累计对数收益（缺月不足 look 个则 None）。"""
    out = {}
    for v in F.res[k][3]:
        tot, cnt = 0.0, 0
        for j in range(k - look, k):
            if j < 0:
                continue
            s = F.res[j][3].get(v)
            if s is None or s.get("r" + key) is None:
                continue
            tot += math.log(1 + s["r" + key])
            cnt += 1
        out[v] = tot if cnt >= look - 1 else None
    return out


def gates_c2(F, rC2, rB, lag_r, cost2_c, cost2_b, p_adj):
    st, bs = F.stats(rC2), F.stats(rB)
    g = {"O1": {"value": st["cagr"] - bs["cagr"], "pass": st["cagr"] - bs["cagr"] >= 1.0},
         "O2": {"value": st["mdd"] - bs["mdd"], "pass": st["mdd"] - bs["mdd"] >= -3.0},
         "O3": {"value": st["sharpe"] - bs["sharpe"], "pass": st["sharpe"] >= bs["sharpe"]}}
    n = len(rC2)
    h = n // 2
    halves = []
    for a, b in ((0, h), (h, n)):
        s1, b1 = F.stats(rC2, a, b), F.stats(rB, a, b)
        halves.append({"cagrDiff": s1["cagr"] - b1["cagr"], "mddDiff": s1["mdd"] - b1["mdd"]})
    g["R1"] = {"halves": halves, "split": F.months[F.k0 + h], "pass": all(x["cagrDiff"] > 0 and x["mddDiff"] >= -6.0 for x in halves)}
    sl = F.stats(lag_r)
    g["R2"] = {"cagrDiff": sl["cagr"] - bs["cagr"], "mddDiff": sl["mdd"] - bs["mdd"],
               "pass": sl["cagr"] - bs["cagr"] >= 1.0 and sl["mdd"] - bs["mdd"] >= -3.0}
    g["R3"] = {"pHolm": p_adj, "pass": p_adj <= 0.10}
    ms = F.months[F.k0:F.k0 + n]
    years = sorted({m[:4] for m in ms})
    diff = {}
    for y in years:
        idx = [i for i, m in enumerate(ms) if m[:4] == y]
        diff[y] = sum(math.log(1 + rC2[i]) - math.log(1 + rB[i]) for i in idx)
    best = max(diff, key=diff.get)
    keep = [i for i, m in enumerate(ms) if m[:4] != best]
    gc = np.prod([1 + rC2[i] for i in keep]) ** (12 / len(keep)) - 1
    gb = np.prod([1 + rB[i] for i in keep]) ** (12 / len(keep)) - 1
    g["R4"] = {"year": int(best), "cagrDiff": 100 * (gc - gb), "pass": gc - gb > 0}
    s5, b5 = F.stats(cost2_c), F.stats(cost2_b)
    g["R5"] = {"cagrDiff": s5["cagr"] - b5["cagr"], "mddDiff": s5["mdd"] - b5["mdd"],
               "pass": s5["cagr"] - b5["cagr"] >= 1.0 and s5["mdd"] - b5["mdd"] >= -3.0}
    a = F.window("2015-01")
    s6, b6 = F.stats(rC2, a), F.stats(rB, a)
    g["R6"] = {"cagrDiff": s6["cagr"] - b6["cagr"], "mddDiff": s6["mdd"] - b6["mdd"],
               "pass": s6["cagr"] - b6["cagr"] > 0 and s6["mdd"] - b6["mdd"] >= -6.0}
    return g


def fut_part():
    F = Fut()
    out = {"startMonth": F.months[F.k0], "startE": F.E[F.k0], "endE": F.E[-1], "missingHoldReturns": F.missing,
           "nVarieties": {"min": int(min(F.n[F.k0:-1])), "median": int(np.median(F.n[F.k0:-1])), "max": int(max(F.n[F.k0:-1]))}}
    car = score_carry(F)
    legs = {
        "C2": F.leg(car),
        "X6": F.leg(lambda k: chain_sum(F, "H", k)),
        "X8": F.leg(lambda k: {v: (a - b) if (a is not None and b is not None) else None
                               for (v, a), b in zip(chain_sum(F, "N1", k).items(), chain_sum(F, "N2", k).values())}),
        "X9": F.leg(car, vol_target=0.10),
        "X10": F.leg(car, long_only=True),
    }

    def mix(k):
        c = {v: s for v, s in car(k).items()}
        m = {v: s for v, s in chain_sum(F, "H", k).items() if s is not None}
        vs = [v for v in c if v in m]
        if not vs:
            return {}
        rc = pd.Series({v: c[v] for v in vs}).rank()
        rm = pd.Series({v: m[v] for v in vs}).rank()
        return ((rc + rm) / 2).to_dict()

    legs["X7"] = F.leg(mix)
    port = {k: F.portfolio(v) for k, v in legs.items()}
    port["B"] = F.portfolio(None, "bond")
    port["K"] = F.portfolio(None, "cash")
    port["H"] = F.portfolio(None, "bond", w_s=1.0)
    stats = {}
    for k, r in port.items():
        s = F.stats(r)
        for lab, m in (("from2015", "2015-01"), ("from2020", "2020-01"), ("from2023", "2023-01"), ("from2020May", "2020-05")):
            ss = F.stats(r, F.window(m))
            s[lab] = ss["cagr"]
            s[lab + "Mdd"] = ss["mdd"]
        stats[k] = s
    legstats = {k: F.stats(v) for k, v in legs.items()}
    legstats["bond"] = F.stats(F.rB[F.k0:])
    n = len(legs["C2"])
    h = n // 2
    for k in ("C2",):
        legstats[k]["firstHalf"] = F.stats(legs[k], 0, h)["cagr"]
        legstats[k]["secondHalf"] = F.stats(legs[k], h, n)["cagr"]
        legstats[k]["from2015"] = F.stats(legs[k], F.window("2015-01"))["cagr"]
        legstats[k]["from2020"] = F.stats(legs[k], F.window("2020-01"))["cagr"]
        legstats[k]["from2023"] = F.stats(legs[k], F.window("2023-01"))["cagr"]
    legstats["bond"]["from2015"] = F.stats(F.rB[F.k0:], F.window("2015-01"))["cagr"]
    stats_corr = float(np.corrcoef(legs["C2"], F.rS[F.k0:])[0, 1])
    rs = np.array(F.rS[F.k0:])
    worst = np.argsort(rs)[:12]
    out["legCorrWithStocks"] = stats_corr
    out["legInWorstStockMonths"] = {"leg": 100 * float(np.mean(np.array(legs["C2"])[worst])),
                                    "bond": 100 * float(np.mean(np.array(F.rB[F.k0:])[worst])),
                                    "stocks": 100 * float(np.mean(rs[worst]))}
    # 门槛
    lag_leg = F.leg(car, lag=True)
    lag_r = F.portfolio(lag_leg)
    cost2_c = F.portfolio(F.leg(car, kf=2 * KF), ks=2 * KS)
    cost2_b = F.portfolio(None, "bond", ks=2 * KS, kb=2 * KB)
    rng = np.random.default_rng(SEED)
    base = stats["C2"]["cagr"]
    hits, vals = 0, []
    for _ in range(1000):
        r = F.portfolio(F.leg(car, rng=rng))
        c = F.stats(r)["cagr"]
        vals.append(c)
        hits += c >= base
    p = (1 + hits) / 1001
    out["placebo"] = {"p": p, "median": float(np.median(vals)), "p90": float(np.percentile(vals, 90))}
    out["stats"] = stats
    out["legStats"] = legstats
    out["_port"] = port
    out["_lag"] = lag_r
    out["_cost2"] = (cost2_c, cost2_b)
    out["_F"] = F
    ms = F.months[F.k0:F.k0 + n]
    out["years"] = {}
    for y in sorted({m[:4] for m in ms}):
        idx = [i for i, m in enumerate(ms) if m[:4] == y]
        out["years"][y] = {k: 100 * (np.prod([1 + port[k][i] for i in idx]) - 1) for k in ("C2", "B", "H")}
        out["years"][y]["leg"] = 100 * (np.prod([1 + legs["C2"][i] for i in idx]) - 1)
    out["navMonthly"] = {"months": ms, **{k: [round(float(x), 6) for x in np.cumprod(1 + np.array(port[k]))] for k in ("C2", "B", "H")}}
    return out


# =====================================================================================
# X11 黄金 10 个月均线开关（月末，2005-01 起）
# =====================================================================================
def gold_part():
    me = {}
    for d in DAYCAL:
        me[d[:7]] = d
    E = [me[m] for m in sorted(me) if "2004-12" <= m <= "2026-11"]
    h = on_date(L092["csi_H00300"], E)
    b = on_date(L092["em_000012"], E)
    au = on_date(L092["em_au9999"], E)
    au_all_me = on_date(L092["em_au9999"], [me[m] for m in sorted(me) if m <= "2026-11"])
    allE = [me[m] for m in sorted(me) if m <= "2026-11"]
    pos = {d: i for i, d in enumerate(allE)}
    rS = [h[k + 1] / h[k] - 1 for k in range(len(E) - 1)]
    rB = [b[k + 1] / b[k] - 1 for k in range(len(E) - 1)]
    rA = [au[k + 1] / au[k] - 1 for k in range(len(E) - 1)]
    rC = [cash_growth(E[k], E[k + 1]) for k in range(len(E) - 1)]
    fee = 0.005 / 12

    def run(wfn):
        out, prev = [], None
        for k in range(len(rS)):
            w = wfn(k)
            if prev is None:
                cost = w[0] * KS + w[1] * KB + w[2] * 0.001
            else:
                g = [prev[0] * (1 + rS[k - 1]), prev[1] * (1 + rB[k - 1]), prev[2] * (1 + rA[k - 1])]
                t = sum(g)
                g = [x / t for x in g]
                cost = abs(g[0] - w[0]) * KS + abs(g[1] - w[1]) * KB + abs(g[2] - w[2]) * 0.001
            out.append((1 - cost) * (1 + w[0] * rS[k] + w[1] * rB[k] + w[2] * (rA[k] - fee)) - 1)
            prev = w
        return out

    def ma_on(k):
        i = pos[E[k]]
        if i < 9:
            return True
        return au_all_me[i] >= np.mean(au_all_me[i - 9:i + 1])

    r = {"B": run(lambda k: (0.7, 0.3, 0.0)), "L103C1": run(lambda k: (0.6, 0.25, 0.15)),
         "X11": run(lambda k: (0.6, 0.25, 0.15) if ma_on(k) else (0.6, 0.40, 0.0))}
    out = {}
    for k, v in r.items():
        s = month_stats(v, rC)
        i15 = next(i for i, d in enumerate(E[1:]) if d >= "2015-01")
        s15 = month_stats(v[i15:], rC[i15:])
        s["from2015"], s["from2015Mdd"] = s15["cagr"], s15["mdd"]
        out[k] = s
    out["goldOnShare"] = 100 * float(np.mean([ma_on(k) for k in range(len(rS))]))
    return out


def main():
    res = {"study": "L-137", "spec": "SPEC.md"}
    cb = cb_part()
    fut = fut_part()
    p_adj = L.holm([cb["placebo"]["p"], fut["placebo"]["p"]])
    res["holm"] = {"C1": p_adj[0], "C2": p_adj[1]}
    navs = cb.pop("_navs")
    g1 = gates_c1(navs, navs["H"], cb.pop("_lag"), cb.pop("_cost2"), p_adj[0])
    port = fut.pop("_port")
    F = fut.pop("_F")
    c2c, c2b = fut.pop("_cost2")
    g2 = gates_c2(F, port["C2"], port["B"], fut.pop("_lag"), c2c, c2b, p_adj[1])
    # 探索格对照（O1–O3 同口径，只报告）
    def light(stats, k, ref, o1):
        s, h = stats[k], stats[ref]
        return {"cagrDiff": s["cagr"] - h["cagr"], "mddDiff": s["mdd"] - h["mdd"], "sharpeDiff": s["sharpe"] - h["sharpe"],
                "o1o2o3": bool(s["cagr"] - h["cagr"] >= o1 and s["mdd"] - h["mdd"] >= -3 and s["sharpe"] >= h["sharpe"])}
    explore = {k: light(cb["stats"], k, "H", 2.0) for k in ("X1", "X2", "X3", "X4", "DL")}
    explore.update({k: light(fut["stats"], k, "B", 1.0) for k in ("X6", "X7", "X8", "X9", "X10")})
    gold = gold_part()
    explore["X11"] = {"cagrDiff": gold["X11"]["cagr"] - gold["B"]["cagr"], "mddDiff": gold["X11"]["mdd"] - gold["B"]["mdd"],
                      "sharpeDiff": gold["X11"]["sharpe"] - gold["B"]["sharpe"],
                      "vsL103C1": {"cagrDiff": gold["X11"]["cagr"] - gold["L103C1"]["cagr"], "mddDiff": gold["X11"]["mdd"] - gold["L103C1"]["mdd"]}}

    def verdict(g, data_new):
        main_ok = all(g[k]["pass"] for k in ("O1", "O2", "O3"))
        rob = [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not g[k]["pass"]]
        if not main_ok:
            return "不通过", [k for k in ("O1", "O2", "O3") if not g[k]["pass"]] + rob
        if rob:
            return "部分成立（历史）", rob
        return ("历史通过" if data_new else "历史未证伪"), []

    v1, f1 = verdict(g1, False)
    v2, f2 = verdict(g2, True)
    res["C1"] = {"gates": g1, "verdict": v1, "failed": f1}
    res["C2"] = {"gates": g2, "verdict": v2, "failed": f2}
    res["cb"] = cb
    res["fut"] = fut
    res["gold"] = gold
    res["explore"] = explore
    res["cbNavMonthly"] = {k: {str(d.date()): round(float(x), 6) for d, x in navs[k].resample("ME").last().items()} for k in ("C1", "DL", "H")}

    def clean(o):
        if isinstance(o, dict):
            return {str(k): clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (np.floating, float)):
            return None if not np.isfinite(o) else round(float(o), 6)
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, np.bool_):
            return bool(o)
        return o

    (HERE / "results.json").write_text(json.dumps(clean(res), ensure_ascii=False, indent=1))
    for k in ("C1", "C2"):
        print(k, res[k]["verdict"], res[k]["failed"])


if __name__ == "__main__":
    main()
