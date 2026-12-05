"""L-133 主实现：确认 C1 / C2（新一批国家「五月卖出半仓」）+ 探索 X1–X9。

按 SPEC.md（冻结提交见 RESULTS.md）。输出本目录 results.json。不写任何受许可限制的序列（MSCI、AQR）到仓库。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/options-calendar-frontier-2026-12-06/run.py
"""
import csv
import io
import itertools
import json
import math
import sys
import zipfile
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MAIN = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")  # 只读未入库数据
R = ROOT / "docs/research"
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
from modules import SHARE, add_month, build_mf, cagr, mdd, months, read_tsmom, run_portfolio  # noqa: E402

SPEC = json.loads((HERE / "spec-markets.json").read_text())
MARKETS = SPEC["markets"]  # [{code, name, zh}]
MSCI_DIR = ROOT / ".local/l133/msci"
if not MSCI_DIR.exists():
    MSCI_DIR = MAIN / ".local/l133/msci"
HALF = {5, 6, 7, 8, 9, 10}
MS = months("2001-01", "2026-10")
KAPPA = 0.001


# ------------------------------------------------------------------ 通用指标
def ann(rs):
    return cagr(rs)


def maxdd(rs):
    return mdd(rs)


def sharpe(rs, cs):
    ex = np.array(rs) - np.array(cs)
    return float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))


def st(rs, cs):
    return {"cagr": ann(rs) * 100, "mdd": maxdd(rs) * 100, "sharpe": sharpe(rs, cs)}


# ------------------------------------------------------------------ 数据
def msci_levels(code):
    j = json.loads((MSCI_DIR / f"{code}_GRTR_USD.json").read_text())
    return {f"{str(x['calc_date'])[:4]}-{str(x['calc_date'])[4:6]}": float(x["level_eod"]) for x in j["indexes"]["INDEX_LEVELS"]}


def load_intl():
    ret = {}
    for m in MARKETS:
        lv = msci_levels(m["code"])
        ret[m["code"]] = {t: lv[t] / lv[add_month(t, -1)] - 1 for t in MS}
    tb = json.loads((HERE / "inputs-fred.json").read_text())["TB3MS"]
    cash = {t: tb[add_month(t, -1)] / 100 / 12 for t in MS}
    return ret, cash


# ------------------------------------------------------------------ 万圣节引擎
def weights(ms, half):
    return {t: (0.5 if int(t[5:]) in half else 1.0) for t in ms}


def strat(R_, cash, ms, half, kappa=KAPPA):
    w = weights(ms, half)
    out, prev = [], 1.0
    for t in ms:
        out.append(w[t] * R_[t] + (1 - w[t]) * cash[t] - kappa * abs(w[t] - prev))
        prev = w[t]
    return out


def bavg(R_, cash, ms, half):
    wbar = sum(weights(ms, half).values()) / len(ms)
    return [wbar * R_[t] + (1 - wbar) * cash[t] for t in ms]


def ew(ret, ms):
    return {t: sum(ret[c][t] for c in ret) / len(ret) for t in ms}


def crisis_segments(h):
    """H 月末净值从前高到再创新高前最低点、跌幅 ≥ 20% 的区间；返回 (前高索引, 低点索引)，索引指 h 中的位置（段内 = (前高, 低点]）。"""
    nav = np.cumprod(1 + np.array(h))
    nav = np.concatenate([[1.0], nav])
    segs, i, n = [], 0, len(nav)
    while i < n:
        j = i + 1
        while j < n and nav[j] < nav[i]:
            j += 1
        if j > i + 1:
            low = i + 1 + int(np.argmin(nav[i + 1:j]))
            if nav[low] / nav[i] - 1 <= -0.20:
                segs.append((i, low))
        i = j
    return segs


def drop_best(h, s):
    segs = crisis_segments(h)
    if not segs:
        return h, s, None
    best, bc = None, -1e9
    for a, b in segs:
        c = sum(math.log(1 + x) for x in s[a:b]) - sum(math.log(1 + x) for x in h[a:b])
        if c > bc:
            best, bc = (a, b), c
    a, b = best
    return h[:a] + h[b:], s[:a] + s[b:], best


def market_pass(R_, cash, ms, half, kappa=KAPPA):
    h = [R_[t] for t in ms]
    c = [cash[t] for t in ms]
    s = strat(R_, cash, ms, half, kappa)
    ba = bavg(R_, cash, ms, half)
    d_mdd = (maxdd(s) - maxdd(h)) * 100
    d_cagr = (ann(s) - ann(h)) * 100
    d3 = ann(s) > ann(ba)
    return {"d_mdd": d_mdd, "d_cagr": d_cagr, "d3": d3, "P": d_mdd >= 10 and d_cagr >= -1.0 and d3,
            "s": st(s, c), "h": st(h, c), "bavg_cagr": ann(ba) * 100}


def sub(ms, a, b=None):
    return [t for t in ms if t >= a and (b is None or t <= b)]


def halloween(ret, cash):
    N = len(MARKETS)
    X = math.ceil(0.6 * N)
    codes = [m["code"] for m in MARKETS]
    res = {"N": N, "X": X}
    H1 = sub(MS, "2001-01", "2013-11")
    H2 = sub(MS, "2013-12")
    # ---- C2 逐市场
    per = {c: market_pass(ret[c], cash, MS, HALF) for c in codes}
    K = sum(per[c]["P"] for c in codes)
    halves = [sum(1 for c in codes if (lambda p: p["d_mdd"] > 0 and p["d_cagr"] >= -2.0)(market_pass(ret[c], cash, w, HALF))) for w in (H1, H2)]
    late = {7, 8, 9, 10, 11, 6}
    r2 = sum(1 for c in codes if (lambda p: p["d_mdd"] >= 10 and p["d_cagr"] >= -1.0)(market_pass(ret[c], cash, MS, late)))
    r5 = sum(1 for c in codes if (lambda p: p["d_mdd"] >= 10 and p["d_cagr"] >= -1.0)(market_pass(ret[c], cash, MS, HALF, 0.002)))
    r4 = 0
    for c in codes:
        h = [ret[c][t] for t in MS]
        s = strat(ret[c], cash, MS, HALF)
        h2, s2, _ = drop_best(h, s)
        r4 += (maxdd(s2) - maxdd(h2)) > 0
    rec = {}
    for a in ("2015-01", "2020-01", "2023-01", "2012-05", "2017-01"):
        w = sub(MS, a)
        rec[a] = sum(1 for c in codes if (lambda p: p["d_mdd"] > 0 and p["d_cagr"] >= -2.0)(market_pass(ret[c], cash, w, HALF)))
    # ---- C1 等权
    Hew = ew(ret, MS)
    hs = [Hew[t] for t in MS]
    cs = [cash[t] for t in MS]

    def c1(ms, half, kappa=KAPPA):
        return strat(Hew, cash, ms, half, kappa)

    s1 = c1(MS, HALF)
    ba1 = bavg(Hew, cash, MS, HALF)
    c1g = {"D1": (maxdd(s1) - maxdd(hs)) * 100, "D2": (ann(s1) - ann(hs)) * 100, "D3": (ann(s1) - ann(ba1)) * 100}
    c1h = []
    for w in (H1, H2):
        a = c1(w, HALF)
        hh = [Hew[t] for t in w]
        c1h.append({"d_mdd": (maxdd(a) - maxdd(hh)) * 100, "d_cagr": (ann(a) - ann(hh)) * 100})
    a = c1(MS, late)
    c1r2 = {"d_mdd": (maxdd(a) - maxdd(hs)) * 100, "d_cagr": (ann(a) - ann(hs)) * 100}
    a = c1(MS, HALF, 0.002)
    c1r5 = {"d_mdd": (maxdd(a) - maxdd(hs)) * 100, "d_cagr": (ann(a) - ann(hs)) * 100}
    h2, s2, seg = drop_best(hs, s1)
    c1r4 = {"d_mdd": (maxdd(s2) - maxdd(h2)) * 100, "segment": [MS[seg[0]] if seg else None, MS[seg[1] - 1] if seg else None]}
    c1rec = {}
    for a0 in ("2015-01", "2020-01", "2023-01", "2012-05", "2017-01"):
        w = sub(MS, a0)
        a = c1(w, HALF)
        hh = [Hew[t] for t in w]
        c1rec[a0] = {"d_mdd": (maxdd(a) - maxdd(hh)) * 100, "d_cagr": (ann(a) - ann(hh)) * 100,
                     "s": st(a, [cash[t] for t in w]), "h": st(hh, [cash[t] for t in w])}
    # ---- R3 同步标签置换（924 种）
    combos = list(itertools.combinations(range(1, 13), 6))
    mdd_s, k_s = [], []
    for S in combos:
        Sset = set(S)
        a = c1(MS, Sset)
        mdd_s.append(maxdd(a))
        k_s.append(sum(market_pass(ret[c], cash, MS, Sset)["P"] for c in codes))
    m0 = maxdd(s1)
    p1 = sum(1 for x in mdd_s if x >= m0 - 1e-12) / len(combos)
    p2 = sum(1 for x in k_s if x >= K) / len(combos)
    ps = sorted([("C2", p1), ("C1", p2)], key=lambda z: z[1])
    holm, run = {}, 0.0
    for i, (k, p) in enumerate(ps):
        run = max(run, min(1.0, p * (2 - i)))
        holm[k] = run
    rank_c1 = 1 + sum(1 for x in mdd_s if x > m0 + 1e-12)
    res["C1"] = {"K": K, "per": {c: per[c] for c in codes}, "R1": halves, "R2": r2, "R4": r4, "R5": r5, "R6": rec,
                 "R3": {"p": p2, "holm": holm["C1"], "median_K": float(np.median(k_s))}}
    res["C2"] = {"main": {"C2": st(s1, cs), "H": st(hs, cs), "Bavg": st(ba1, cs)}, "gates": c1g, "R1": c1h, "R2": c1r2,
                 "R4": c1r4, "R5": c1r5, "R6": c1rec, "R3": {"p": p1, "holm": holm["C2"], "rank": rank_c1}}
    # 结论
    g1 = res["C2"]
    pass1 = {"D1": c1g["D1"] >= 10, "D2": c1g["D2"] >= -1.0, "D3": c1g["D3"] > 0,
             "R1": all(x["d_mdd"] > 0 and x["d_cagr"] >= -2.0 for x in c1h),
             "R2": c1r2["d_mdd"] >= 10 and c1r2["d_cagr"] >= -1.0, "R3": holm["C2"] <= 0.10,
             "R4": c1r4["d_mdd"] > 0, "R5": c1r5["d_mdd"] >= 10 and c1r5["d_cagr"] >= -1.0,
             "R6": c1rec["2015-01"]["d_mdd"] > 0 and c1rec["2015-01"]["d_cagr"] >= -2.0}
    pass2 = {"main": K >= X, "R1": all(x >= X for x in halves), "R2": r2 >= X, "R3": holm["C1"] <= 0.10, "R4": r4 >= X,
             "R5": r5 >= X, "R6": rec["2015-01"] >= X}
    g1["pass"] = pass1
    res["C1"]["pass"] = pass2

    def verdict(p, main_keys):
        if not all(p[k] for k in main_keys):
            return "不通过"
        return "历史通过" if all(p.values()) else "部分成立（历史）"

    g1["verdict"] = verdict(pass1, ["D1", "D2", "D3"])
    res["C1"]["verdict"] = verdict(pass2, ["main"])
    return res


# ------------------------------------------------------------------ 美股共用
def kf_monthly():
    ff = json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    return MKT, RF


def tiers():
    return {r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]}


def cboe_month_end(cols):
    """option-hedge 日度文件取月末值。"""
    out = {c: {} for c in cols}
    with open(R / "option-hedge-2026-11-26/inputs/processed/cboe_daily.csv") as f:
        for r in csv.DictReader(f):
            for c in cols:
                if r[c]:
                    out[c][r["date"][:7]] = float(r[c])
    return out


def to_ret(lv):
    ks = sorted(lv)
    return {b: lv[b] / lv[a] - 1 for a, b in zip(ks, ks[1:]) if add_month(a, 1) == b}


def x1_x2(MKT, RF):
    lv = cboe_month_end(["PPUT", "sp500tr_yahoo", "VXTH"])
    P, S, V = to_ret(lv["PPUT"]), to_ret(lv["sp500tr_yahoo"]), to_ret(lv["VXTH"])
    out = {}
    for name, X_ in (("PPUT", P), ("VXTH", V)):
        full = sorted(set(X_) & set(S) & set(RF))
        full = [t for t in full if t <= "2026-09"]
        rows = {}
        for a in (full[0], "2015-01", "2020-01"):
            w = [t for t in full if t >= a]
            x = [X_[t] for t in w]
            s = [S[t] for t in w]
            c = [RF[t] for t in w]
            k = float(np.std(x, ddof=1) / np.std(s, ddof=1))
            stat = [k * S[t] + (1 - k) * RF[t] for t in w]
            rows[a] = {"n": len(w), "k": k, "X": st(x, c), "static": st(stat, c), "SPTR": st(s, c)}
        out[name] = rows
    # X2：标普全收益月末回撤 ≥ 15% 的段：PPUT − SPTR 与 管理期货（AQR TSMOM，扣 1.5%/年）的段内收益
    TS = read_tsmom(MAIN / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx")
    MF = build_mf(TS, RF)
    ms = [t for t in sorted(set(P) & set(S) & set(MF)) if t <= "2026-05"]
    s = [S[t] for t in ms]
    nav = np.concatenate([[1.0], np.cumprod(1 + np.array(s))])
    segs, i = [], 0
    while i < len(nav):
        j = i + 1
        while j < len(nav) and nav[j] < nav[i]:
            j += 1
        if j > i + 1:
            low = i + 1 + int(np.argmin(nav[i + 1:j]))
            if nav[low] / nav[i] - 1 <= -0.15:
                segs.append((i, low))
        i = j
    crises, inside = [], set()
    for a, b in segs:
        w = ms[a:b]
        inside |= set(w)
        crises.append({"from": ms[a], "to": ms[b - 1], "sptr": (np.prod([1 + S[t] for t in w]) - 1) * 100,
                       "pput_minus_sptr": (np.prod([1 + P[t] for t in w]) - np.prod([1 + S[t] for t in w])) * 100,
                       "mf": (np.prod([1 + MF[t] for t in w]) - 1) * 100})
    calm = [t for t in ms if t not in inside]
    out["X2"] = {"window": [ms[0], ms[-1]], "crises": crises,
                 "calm_pput_minus_sptr_ann": (np.mean([P[t] - S[t] for t in calm]) * 12) * 100,
                 "calm_mf_minus_rf_ann": (np.mean([MF[t] - RF[t] for t in calm]) * 12) * 100}
    return out


def ols(y, X):
    X = np.column_stack([np.ones(len(y))] + list(X))
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    return b


def nw_t(y, x, lag=3):
    y, x = np.asarray(y), np.asarray(x)
    X = np.column_stack([np.ones(len(y)), x])
    b = np.linalg.lstsq(X, y, rcond=None)[0]
    e = y - X @ b
    n = len(y)
    XtX = np.linalg.inv(X.T @ X)
    S = (X * e[:, None]).T @ (X * e[:, None])
    for L in range(1, lag + 1):
        w = 1 - L / (lag + 1)
        G = (X[L:] * e[L:, None]).T @ (X[:-L] * e[:-L, None])
        S += w * (G + G.T)
    V = XtX @ S @ XtX
    return float(b[1]), float(b[1] / math.sqrt(V[1, 1])), float(1 - np.var(e) / np.var(y))


def x3(RF):
    rows = {}
    # CLARIFY-1：`*_master` 列只到 2019-06，改用 L-091 冻结的拼接函数（现行 Cboe 文件优先、缺时用 2019 年主文件；毛收益）
    sys.path.insert(0, str(R / "option-income-us-2026-11-30"))
    import common as L091  # noqa: E402
    rr, _src = L091.cboe_returns()
    for k in ("PUT", "BXM", "BXMD"):
        ms_all = sorted(t for t in set(rr[k]) & set(rr["SPTR"]) & set(RF) if t <= "2026-09")
        out = {}
        for a, b in ((ms_all[0], "2006-12"), ("2007-01", "2014-12"), ("2015-01", None), ("2020-01", None), (ms_all[0], None)):
            w = [t for t in ms_all if t >= a and (b is None or t <= b)]
            y = np.array([rr[k][t] - RF[t] for t in w])
            x = np.array([rr["SPTR"][t] - RF[t] for t in w])
            beta = float(ols(y, [x])[1])
            mix = [beta * rr["SPTR"][t] + (1 - beta) * RF[t] for t in w]
            idx = [rr[k][t] for t in w]
            out[f"{a}~{b or w[-1]}"] = {"n": len(w), "beta": beta, "cagr": ann(idx) * 100, "mix_cagr": ann(mix) * 100,
                                        "resid": (ann(idx) - ann(mix)) * 100, "mdd": maxdd(idx) * 100, "mix_mdd": maxdd(mix) * 100}
        rows[k] = out
    return rows


def spx_daily():
    d = json.loads((R / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())["daily"]
    return d


def x4(MKT):
    d = spx_daily()
    spx = d["spx"]
    vix = dict(d["vix"])
    inp = json.loads((R / "option-sentiment-us-2026-11-30/inputs.json").read_text())
    v3 = dict(inp["daily"]["vix3m"])
    # 月末期限结构
    me = {}
    for dt, _ in spx:
        if dt in vix and dt in v3:
            me[dt[:7]] = vix[dt] / v3[dt]
    # 下月实现方差（标普日收益平方和 × 252 / n）
    rv, prev = {}, None
    bym = {}
    for dt, c in spx:
        if prev is not None:
            bym.setdefault(dt[:7], []).append(math.log(c / prev))
        prev = c
    for m, xs in bym.items():
        rv[m] = float(np.sum(np.square(xs)) * 252 / len(xs))
    out = {}
    for a in ("2009-10", "2015-01"):
        ms = [m for m in sorted(me) if m >= a and add_month(m, 1) in MKT and add_month(m, 1) <= "2026-09"]
        ts = [me[m] for m in ms]
        ret = [MKT[add_month(m, 1)] for m in ms]
        var = [rv[add_month(m, 1)] for m in ms]
        b1, t1, r1 = nw_t(ret, ts)
        b2, t2, r2 = nw_t(var, ts)
        inv = [i for i, m in enumerate(ms) if ts[i] >= 1]
        out[a] = {"n": len(ms), "ret_slope": b1, "ret_t": t1, "ret_r2": r1, "var_slope": b2, "var_t": t2, "var_r2": r2,
                  "inverted_months": len(inv), "ret_after_inverted": float(np.mean([ret[i] for i in inv]) * 100) if inv else None,
                  "ret_after_normal": float(np.mean([ret[i] for i in range(len(ms)) if i not in inv]) * 100)}
    return out


def x5():
    fd = json.loads((HERE / "fomc-dates.json").read_text())["dates"]
    spx = spx_daily()["spx"]
    dates = [d for d, _ in spx]
    rets = {}
    for i in range(1, len(spx)):
        rets[dates[i]] = spx[i][1] / spx[i - 1][1] - 1
    ann_days = set(d for d in fd if d in rets)
    pre_days = set()
    idx = {d: i for i, d in enumerate(dates)}
    for d in ann_days:
        pre_days.add(dates[idx[d] - 1])
    out = {"n_dates": len(fd), "matched": len(ann_days)}
    for a, b in (("1994-09-01", "2011-03-31"), ("2011-04-01", "2014-12-31"), ("2015-01-01", "2026-11-30")):
        A = [rets[d] for d in rets if a <= d <= b and d in ann_days]
        Pp = [rets[d] for d in rets if a <= d <= b and d in pre_days]
        O = [rets[d] for d in rets if a <= d <= b and d not in ann_days and d not in pre_days]
        se = math.sqrt(np.var(A, ddof=1) / len(A) + np.var(O, ddof=1) / len(O))
        out[f"{a[:7]}~{b[:7]}"] = {"n": len(A), "ann_mean_bp": float(np.mean(A) * 1e4), "pre_mean_bp": float(np.mean(Pp) * 1e4),
                                   "other_mean_bp": float(np.mean(O) * 1e4), "t_ann_vs_other": float((np.mean(A) - np.mean(O)) / se),
                                   "share_up": float(np.mean(np.array(A) > 0))}
    return out


def kf_daily():
    z = zipfile.ZipFile(R / "daily-recheck-2026-11-28/inputs/raw/F-F_Research_Data_Factors_daily_CSV.zip")
    txt = z.read(z.namelist()[0]).decode("latin-1")
    rows = []
    for line in txt.splitlines():
        p = [x.strip() for x in line.split(",")]
        if len(p) >= 5 and p[0].isdigit() and len(p[0]) == 8:
            rows.append((p[0], float(p[1]) / 100, float(p[4]) / 100))
    return rows


def x6():
    rows = kf_daily()
    n = len(rows)
    tom = [False] * n
    for i in range(n):
        m = rows[i][0][:6]
        last = i + 1 == n or rows[i + 1][0][:6] != m
        if last:
            tom[i] = True
            for k in range(1, 4):
                if i + k < n:
                    tom[i + k] = True
    out = {}
    for a, b in (("19260701", "19721231"), ("19730101", "20001231"), ("20010101", "20260930"), ("20150101", "20260930")):
        T = [rows[i][1] for i in range(n) if a <= rows[i][0] <= b and tom[i]]
        O = [rows[i][1] for i in range(n) if a <= rows[i][0] <= b and not tom[i]]
        se = math.sqrt(np.var(T, ddof=1) / len(T) + np.var(O, ddof=1) / len(O))
        out[f"{a[:4]}~{b[:4]}"] = {"tom_bp": float(np.mean(T) * 1e4), "other_bp": float(np.mean(O) * 1e4),
                                   "t": float((np.mean(T) - np.mean(O)) / se), "tom_share_days": len(T) / (len(T) + len(O)),
                                   "tom_share_of_excess": float(np.sum(T) / (np.sum(T) + np.sum(O)))}
    return out


def x7():
    inp = json.loads((R / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())
    daily = inp["daily"]
    gsr = [(d, g / s) for d, g, s in daily["gsrYahoo"] if g and s]
    silver = {d: s for d, g, s in daily["gsrYahoo"] if s}
    vix = dict(daily["vix"])
    spx = dict(daily["spx"])
    wb = sorted((m, g / s) for m, g, s in inp["monthly"]["wb"] if g and s)
    first = gsr[0][0]
    # 历史 = 世界银行月度金银比（2000-08 之前的月份，每月按 21 个读数展开）+ Yahoo 日读数
    pre = []
    for m, v in wb:
        if m < first[:7]:
            pre += [v] * 21
    hist = pre[-2520:]
    seq = []
    for d, v in gsr:
        hist.append(v)
        win = hist[-2520:]
        thr = np.quantile(win, 0.90)
        seq.append((d, v >= thr))
    sigs, state = [], False
    for d, hi in seq:
        if d > "2005-09-21":
            break
        on = hi and vix.get(d, 0) >= 30
        if on and not state:
            sigs.append(d)
        state = on
    sd = sorted(silver)
    sp = sorted(spx)
    trades, last_exit = [], ""
    for d in sigs:
        if d <= last_exit:
            continue
        i = sd.index(d) + 1 if d in sd else None
        if i is None or i >= len(sd):
            continue
        e = sd[i]
        y, mth = int(e[:4]), int(e[5:7]) + 2
        y += (mth - 1) // 12
        mth = (mth - 1) % 12 + 1
        tgt = f"{y}-{mth:02d}-{e[8:]}"
        x = next((k for k in sd if k >= tgt), None)
        if x is None:
            continue
        ps = next((k for k in sp if k >= e), None)
        px = next((k for k in sp if k >= x), None)
        trades.append({"signal": d, "entry": e, "exit": x, "silver": (silver[x] / silver[e] * (0.999 ** 2) - 1) * 100,
                       "spx_price": (spx[px] / spx[ps] * (0.999 ** 2) - 1) * 100})
        last_exit = x
    return {"signals_2000_2005": sigs, "trades": trades}


def x8(MKT, RF, T):
    sig = {}
    with open(R / "bofa-css-2026-12-01/signals.csv") as f:
        prev = 0
        for r in csv.DictReader(f):
            on = int(r["on"])
            if on and not prev:
                sig[r["date"][:7]] = True
            prev = on
    ms = months("1990-02", "2026-09")
    sleeves = {"MKT": MKT, "CASH": RF}

    def w(t):
        base = SHARE[T[add_month(t, -1)]]
        return 1.0 if sig.get(add_month(t, -1)) else base

    def bw(t):
        return SHARE[T[add_month(t, -1)]]

    x = run_portfolio(ms, lambda t: {"MKT": w(t), "CASH": 1 - w(t)} if w(t) < 1 else {"MKT": 1.0}, sleeves)
    b = run_portfolio(ms, lambda t: {"MKT": bw(t), "CASH": 1 - bw(t)} if bw(t) < 1 else {"MKT": 1.0}, sleeves)
    out = {"signal_months": sorted(sig), "n_fill_months": sum(1 for t in ms if sig.get(add_month(t, -1)) and bw(t) < 1)}
    for a in ("1990-02", "2015-01", "2020-01"):
        mm = [t for t in ms if t >= a]
        c = [RF[t] for t in mm]
        out[a] = {"X8": st([x[t] for t in mm], c), "B": st([b[t] for t in mm], c)}
    return out


def x9():
    spx = spx_daily()["spx"]
    c = np.array([v for _, v in spx])
    d = [k for k, _ in spx]
    n = len(c)
    hi = np.array([c[max(0, i - 251):i + 1].max() for i in range(n)])
    dd = c / hi - 1
    lo10 = np.array([c[max(0, i - 9):i + 1].min() for i in range(n)])
    ev, i = [], 252
    while i < n - 63:
        if dd[i] <= -0.20 and c[i] / lo10[i] - 1 >= 0.10:
            ev.append(i)
            i += 63
        else:
            i += 1
    base = [j for j in range(252, n - 63) if dd[j] <= -0.20]

    def fwd(js, h):
        return [c[j + h] / c[j] - 1 for j in js]

    out = {"events": [{"date": d[j], "dd": float(dd[j] * 100), "f21": float(fwd([j], 21)[0] * 100), "f63": float(fwd([j], 63)[0] * 100)} for j in ev]}
    for h in (21, 63):
        e = fwd(ev, h)
        bb = fwd(base, h)
        out[f"h{h}"] = {"event_mean": float(np.mean(e) * 100), "event_median": float(np.median(e) * 100), "event_up": float(np.mean(np.array(e) > 0)),
                        "base_mean": float(np.mean(bb) * 100), "base_median": float(np.median(bb) * 100), "base_up": float(np.mean(np.array(bb) > 0)),
                        "n_events": len(e), "n_base_days": len(bb)}
    return out


def main():
    ret, cash = load_intl()
    res = {"study": "L-133", "window": [MS[0], MS[-1]], "markets": MARKETS}
    res["halloween"] = halloween(ret, cash)
    MKT, RF = kf_monthly()
    T = tiers()
    res["X1_X2"] = x1_x2(MKT, RF)
    res["X3"] = x3(RF)
    res["X4"] = x4(MKT)
    res["X5"] = x5()
    res["X6"] = x6()
    res["X7"] = x7()
    res["X8"] = x8(MKT, RF, T)
    res["X9"] = x9()
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float))
    h = res["halloween"]
    print(json.dumps({"N": h["N"], "X": h["X"], "C1_K": h["C1"]["K"], "C1": h["C1"]["verdict"], "C2": h["C2"]["verdict"],
                      "C2main": h["C2"]["main"], "pass1": h["C1"]["pass"], "pass2": h["C2"]["pass"]}, ensure_ascii=False, default=float))


if __name__ == "__main__":
    main()
