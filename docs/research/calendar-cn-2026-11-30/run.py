"""L-096 主实现：A 股日历效应作仓位规则 → 同目录 results.json（确定性）。

严格按冻结的 SPEC.md（预注册提交 3df065fc）。
用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/calendar-cn-2026-11-30/run.py
"""
import datetime as dt
import hashlib
import itertools
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]

FILES = {
    "clean": ("docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json", "353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0"),
    "l018": ("docs/research/etf-volume-2026-11-25/inputs.json", "3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5"),
    "extra": ("docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json", "8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df"),
    "l082": ("docs/research/money-credit-cn-2026-11-30/inputs.json", "fe85adf5a53137c461045bcb4f6a9eafeecd4a1d12d4e9df8003ae5c6de946f5"),
    "own": ("docs/research/calendar-cn-2026-11-30/inputs.json", None),
}
RAW, SHA = {}, {}
for k, (f, want) in FILES.items():
    b = (ROOT / f).read_bytes()
    got = hashlib.sha256(b).hexdigest()
    if want is not None:
        assert got == want, f"{f} SHA 不符 {got}"
    SHA[f] = got
    RAW[k] = json.loads(b)

ASSETS = ["H00300", "H00905", "H00852"]
FAKE = {"2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"}
KAPPA = 0.001

# ---------------- 拼接 ----------------
closes = {}
for code in ASSETS:
    a = [tuple(r) for r in RAW["clean"]["series"][code]]
    src = RAW["l018"]["targets"][code]["rows"]
    b = [(d, c) for d, c, *_ in src if "2004-12-31" <= d <= "2010-12-31" and d != "2008-01-01"]
    assert a == b, f"{code} inputs-clean 与 L-018 不一致"
    mid = [(d, c) for d, c, *_ in src if "2010-12-31" < d <= "2026-11-25" and d not in FAKE]
    midm = dict(mid)
    tail = [tuple(r) for r in RAW["extra"]["tail"]["series"][code]]
    for d, c in tail:
        if d <= "2026-11-25":
            assert midm.get(d) == c, f"{code} 尾段 {d} 不一致"
    rows = a + mid + [(d, c) for d, c in tail if "2026-11-25" < d <= "2026-11-27"]
    rows = [r for r in rows if r[0] != "2018-06-18"]
    for x, y in zip(rows, rows[1:]):
        assert y[0] > x[0]
    closes[code] = rows
CAL = [d for d, _ in closes["H00300"]]
for c in ASSETS:
    assert [d for d, _ in closes[c]] == CAL, c
N = len(CAL)
assert CAL[0] == "2004-12-31" and CAL[-1] == "2026-11-27"
PX = np.array([[c for _, c in closes[a]] for a in ASSETS]).T  # N×3
R = np.zeros_like(PX)
R[1:] = PX[1:] / PX[:-1] - 1
DATES = [dt.date.fromisoformat(d) for d in CAL]
MONTH = np.array([d.month for d in DATES])
YEAR = np.array([d.year for d in DATES])
IDX = {d: i for i, d in enumerate(CAL)}

# 与 L-082 中证官网 H00300 核对
off = {d: c for d, c in RAW["l082"]["series"]["idx_H00300"]["rows"]}
rel = [abs(off[d] / c - 1) for d, c in closes["H00300"] if d in off]
CHECK_H300 = {"common": len(rel), "max_rel": max(rel)}

# 现金
sh = sorted((d, r) for d, r in RAW["l082"]["series"]["shibor_3m"]["rows"] if r is not None)
CASH = np.zeros(N)
j, last = 0, None
for i, d in enumerate(CAL):
    # 前一个有值日（严格早于 d）
    while j < len(sh) and sh[j][0] < d:
        last = sh[j][1]
        j += 1
    if d < "2006-10-09" or last is None:
        rate = 1.71 if d <= "2006-08-18" else 1.80
    else:
        rate = last
    CASH[i] = rate / 100 / 252
CASH[0] = 0.0

# ---------------- 引擎 ----------------
START_W = np.array([1.0, 0.0, 0.0])


def run(W, kappa=KAPPA, lo=1, hi=None):
    """W: N×3 目标权重（第 s 行作用于收益日 s）。返回 lo..hi 的日收益与现金。"""
    hi = N - 1 if hi is None else hi
    Ws = W[lo:hi + 1]
    prev = np.vstack([START_W, Ws[:-1]])
    turn = np.abs(Ws - prev).sum(axis=1)
    r = (Ws * R[lo:hi + 1]).sum(axis=1) + (1 - Ws.sum(axis=1)) * CASH[lo:hi + 1] - kappa * turn
    return r


def metrics(r, lo, hi=None):
    hi = N - 1 if hi is None else hi
    nav = np.cumprod(1 + r)
    days = (DATES[hi] - DATES[lo - 1]).days
    cagr = nav[-1] ** (365.25 / days) - 1
    full = np.concatenate([[1.0], nav])
    mdd = float((full / np.maximum.accumulate(full) - 1).min())
    ex = r - CASH[lo:hi + 1]
    sharpe = float(ex.mean() / ex.std(ddof=1) * math.sqrt(252))
    vol = float(r.std(ddof=1) * math.sqrt(252))
    return {"cagr": float(cagr), "mdd": mdd, "sharpe": sharpe, "vol": vol}


def seg(r_full, a, b):
    """从主窗口日收益（索引 1..N-1）切出收益日 a..b（日期字符串，含端点）。"""
    lo = next(i for i in range(1, N) if CAL[i] >= a)
    hi = max(i for i in range(1, N) if CAL[i] <= b)
    return r_full[lo - 1:hi], lo, hi


MAIN = ("2005-01-04", "2026-11-27")
HALVES = [("2005-01-04", "2015-12-31"), ("2016-01-04", "2026-11-27")]
R6 = ("2015-01-05", "2026-11-27")
REPORT = {"2020": ("2020-01-02", "2026-11-27"), "2023": ("2023-01-03", "2026-11-27")}


def periods(r):
    out = {}
    for name, (a, b) in [("main", MAIN), ("h1", HALVES[0]), ("h2", HALVES[1]), ("r6", R6), ("y2020", REPORT["2020"]), ("y2023", REPORT["2023"])]:
        s, lo, hi = seg(r, a, b)
        out[name] = metrics(s, lo, hi)
    return out


def W_single(asset_idx, frac):
    """frac: 长度 N 的仓位，作用于单一资产。"""
    W = np.zeros((N, 3))
    W[:, asset_idx] = frac
    return W


def months_frac(months, low=0.5):
    return np.where(np.isin(MONTH, list(months)), low, 1.0)


# ---------------- 春节等窗口 ----------------
CNY = RAW["own"]["cny"]["dates"]


def holiday_ab(date_str):
    t = dt.date.fromisoformat(date_str)
    assert date_str not in IDX
    b = max(i for i in range(N) if DATES[i] < t)
    a = b + 1
    return b, a


CNY_AB = {}
for d in CNY:
    if "2005-01-01" <= d <= "2026-11-27":
        CNY_AB[d] = holiday_ab(d)
assert len(CNY_AB) == 22


def window_days(pre, post, shift=0):
    days = set()
    for b, a in CNY_AB.values():
        for k in range(pre):
            days.add(b - k + shift)
        for k in range(post):
            days.add(a + k + shift)
    return {i for i in days if 1 <= i <= N - 1}


def W_switch(days, to=2):
    W = np.zeros((N, 3))
    W[:, 0] = 1.0
    idx = np.array(sorted(days), dtype=int)
    W[idx, 0] = 0.0
    W[idx, to] = 1.0
    return W


# 两会、国庆
def two_sessions_days():
    days = set()
    for y in range(2005, 2027):
        m = next(i for i in range(N) if DATES[i] >= dt.date(y, 3, 5))
        days |= set(range(m - 22, m + 22))
    return {i for i in days if 1 <= i <= N - 1}


def national_day_ab():
    out = []
    for y in range(2005, 2026 + 1):
        cand = [i for i in range(N - 1) if DATES[i].year == y and dt.date(y, 9, 25) <= DATES[i] <= dt.date(y, 10, 10)]
        if not cand:
            continue
        b = max(cand, key=lambda i: ((DATES[i + 1] - DATES[i]).days, -i))
        if DATES[b + 1] > dt.date(y, 10, 20):
            continue
        out.append((b, b + 1))
    return out


ND_AB = national_day_ab()


def nd_days():
    days = set()
    for b, a in ND_AB:
        days |= {b - 2, b - 1, b, a, a + 1, a + 2}
    return {i for i in days if 1 <= i <= N - 1}


def april_last10():
    days = set()
    for y in range(2005, 2027):
        ap = [i for i in range(N) if DATES[i].year == y and DATES[i].month == 4]
        days |= set(ap[-10:])
    return days


# ---------------- 基础序列 ----------------
H = {a: R[1:, i] for i, a in enumerate(ASSETS)}  # 持有，无成本
r_H = H["H00300"]
P_H = periods(r_H)


def bavg_r(asset_idx, wbar, lo=1, hi=None):
    hi = N - 1 if hi is None else hi
    return wbar * R[lo:hi + 1, asset_idx] + (1 - wbar) * CASH[lo:hi + 1]


def crisis_segments(r):
    nav = np.concatenate([[1.0], np.cumprod(1 + r)])  # nav[k] 对应日期索引 k（0 = 起点）
    segs, peak, trough = [], 0, 0
    for k in range(1, len(nav)):
        if nav[k] >= nav[peak]:
            if nav[trough] / nav[peak] - 1 <= -0.20:
                segs.append((peak, trough))
            peak = trough = k
        elif nav[k] < nav[trough]:
            trough = k
    if trough > peak and nav[trough] / nav[peak] - 1 <= -0.20:
        segs.append((peak, trough))
    return segs  # 净值点序号 p<q；收益日索引为 p+1..q（= CAL 索引）


SEGS = crisis_segments(r_H)


def mdd_of(r):
    full = np.concatenate([[1.0], np.cumprod(1 + r)])
    return float((full / np.maximum.accumulate(full) - 1).min())


def cagr_days(r, days):
    return float(np.prod(1 + r) ** (365.25 / days) - 1)


# ---------------- C1 ----------------
def evaluate_defensive(asset_idx, months=(5, 6, 7, 8, 9, 10), with_r3=True):
    rH = H[ASSETS[asset_idx]]
    PHa = periods(rH)
    frac = months_frac(months)
    W = W_single(asset_idx, frac)
    r = run(W)
    P = periods(r)
    wbar = float(frac[1:].mean())
    rB = bavg_r(asset_idx, wbar)
    PB = metrics(rB, 1)
    m, mh = P["main"], PHa["main"]
    out = {"periods": P, "hold": PHa, "bavg": PB, "wbar": wbar}
    g = {}
    g["D1"] = {"value": m["mdd"] - mh["mdd"], "pass": m["mdd"] - mh["mdd"] >= 0.10}
    g["D2"] = {"value": m["cagr"] - mh["cagr"], "pass": m["cagr"] - mh["cagr"] >= -0.01}
    g["D3"] = {"value": m["cagr"] - PB["cagr"], "pass": m["cagr"] > PB["cagr"]}
    hv = []
    for h in ("h1", "h2"):
        hv.append({"mdd_diff": P[h]["mdd"] - PHa[h]["mdd"], "cagr_diff": P[h]["cagr"] - PHa[h]["cagr"]})
    g["R1"] = {"value": hv, "pass": all(x["mdd_diff"] > 0 and x["cagr_diff"] >= -0.02 for x in hv)}
    late = tuple(((mm % 12) + 1) for mm in months)
    rl = run(W_single(asset_idx, months_frac(late)))
    ml = metrics(rl, 1)
    g["R2"] = {"value": {"mdd_diff": ml["mdd"] - mh["mdd"], "cagr_diff": ml["cagr"] - mh["cagr"], "months": list(late)},
               "pass": ml["mdd"] - mh["mdd"] >= 0.10 and ml["cagr"] - mh["cagr"] >= -0.01}
    if with_r3:
        stats = []
        for S in itertools.combinations(range(1, 13), 6):
            rs = run(W_single(asset_idx, months_frac(S)))
            stats.append((S, mdd_of(rs)))
        actual = m["mdd"]
        ge = sum(1 for _, v in stats if v >= actual - 1e-15)
        vals = np.array([v for _, v in stats])
        rank = int(1 + sum(1 for v in vals if v > actual + 1e-15))
        g["R3"] = {"value": {"p": ge / 924, "rank": rank, "n": 924, "median_mdd": float(np.median(vals)),
                             "best": list(stats[int(np.argmax(vals))][0]), "best_mdd": float(vals.max())}, "pass": None}
        # 循环平移（报告）
        cyc = []
        for k in range(12):
            S = tuple(((mm - 1 + k) % 12) + 1 for mm in months)
            rs = run(W_single(asset_idx, months_frac(S)))
            cyc.append({"k": k, "months": sorted(S), "mdd": mdd_of(rs), "cagr": metrics(rs, 1)["cagr"]})
        out["cyclic"] = cyc
    # R4
    contrib = []
    for p, q in SEGS:
        c = float(np.log1p(r[p:q]).sum() - np.log1p(rH[p:q]).sum())
        contrib.append({"peak": CAL[p], "trough": CAL[q], "h_loss": float(np.prod(1 + rH[p:q]) - 1),
                        "c_loss": float(np.prod(1 + r[p:q]) - 1), "contrib": c})
    # 注：SEGS 按沪深 300 持有划定；对其他资产用该资产自己的危机段
    if asset_idx != 0:
        segs_a = crisis_segments(rH)
        contrib = []
        for p, q in segs_a:
            c = float(np.log1p(r[p:q]).sum() - np.log1p(rH[p:q]).sum())
            contrib.append({"peak": CAL[p], "trough": CAL[q], "h_loss": float(np.prod(1 + rH[p:q]) - 1),
                            "c_loss": float(np.prod(1 + r[p:q]) - 1), "contrib": c})
    best = max(contrib, key=lambda x: x["contrib"])
    p, q = IDX[best["peak"]], IDX[best["trough"]]
    keep = np.ones(N - 1, bool)
    keep[p:q] = False
    g["R4"] = {"value": {"removed": [best["peak"], best["trough"]], "mdd_diff": mdd_of(r[keep]) - mdd_of(rH[keep])},
               "pass": mdd_of(r[keep]) - mdd_of(rH[keep]) > 0}
    out["crisis"] = contrib
    r2 = run(W, kappa=0.002)
    m2 = metrics(r2, 1)
    g["R5"] = {"value": {"mdd_diff": m2["mdd"] - mh["mdd"], "cagr_diff": m2["cagr"] - mh["cagr"]},
               "pass": m2["mdd"] - mh["mdd"] >= 0.10 and m2["cagr"] - mh["cagr"] >= -0.01}
    g["R6"] = {"value": {"mdd_diff": P["r6"]["mdd"] - PHa["r6"]["mdd"], "cagr_diff": P["r6"]["cagr"] - PHa["r6"]["cagr"]},
               "pass": P["r6"]["mdd"] - PHa["r6"]["mdd"] > 0 and P["r6"]["cagr"] - PHa["r6"]["cagr"] >= -0.02}
    out["gates"] = g
    return out, r


# ---------------- C2 ----------------
def evaluate_offensive(to=2):
    days = window_days(3, 3)
    assert len(days) == 22 * 6
    W = W_switch(days, to)
    r = run(W)
    P = periods(r)
    m, mh = P["main"], P_H["main"]
    g = {}
    g["O1"] = {"value": m["cagr"] - mh["cagr"], "pass": m["cagr"] - mh["cagr"] >= 0.02}
    g["O2"] = {"value": m["mdd"] - mh["mdd"], "pass": m["mdd"] - mh["mdd"] >= -0.03}
    g["O3"] = {"value": m["sharpe"] - mh["sharpe"], "pass": m["sharpe"] >= mh["sharpe"]}
    hv = [{"cagr_diff": P[h]["cagr"] - P_H[h]["cagr"], "mdd_diff": P[h]["mdd"] - P_H[h]["mdd"]} for h in ("h1", "h2")]
    g["R1"] = {"value": hv, "pass": all(x["cagr_diff"] > 0 and x["mdd_diff"] >= -0.06 for x in hv)}
    rl = run(W_switch(window_days(3, 3, shift=1), to))
    ml = metrics(rl, 1)
    g["R2"] = {"value": {"cagr_diff": ml["cagr"] - mh["cagr"], "mdd_diff": ml["mdd"] - mh["mdd"]},
               "pass": ml["cagr"] - mh["cagr"] >= 0.02 and ml["mdd"] - mh["mdd"] >= -0.03}
    shifts = [k for k in range(-125, 126) if abs(k) >= 7]
    assert len(shifts) == 238
    sv = []
    for k in shifts:
        rk = run(W_switch(window_days(3, 3, shift=k), to))
        sv.append(metrics(rk, 1)["cagr"])
    sv = np.array(sv)
    p = (1 + int((sv >= m["cagr"] - 1e-15).sum())) / (len(sv) + 1)
    g["R3"] = {"value": {"p": p, "K": len(sv), "median_cagr": float(np.median(sv)), "q90": float(np.quantile(sv, 0.9)),
                         "rank": int(1 + (sv > m["cagr"]).sum())}, "pass": None}
    # R4 最好一年
    years = sorted(set(YEAR[1:]))
    yd = []
    for y in years:
        mask = YEAR[1:] == y
        yd.append({"year": int(y), "c": float(np.prod(1 + r[mask]) - 1), "h": float(np.prod(1 + r_H[mask]) - 1),
                   "diff_log": float(np.log1p(r[mask]).sum() - np.log1p(r_H[mask]).sum())})
    best = max(yd, key=lambda x: x["diff_log"])
    keep = YEAR[1:] != best["year"]
    days_total = (DATES[-1] - DATES[0]).days
    kept_days = days_total - sum(((DATES[np.where(YEAR == best["year"])[0][-1]] - DATES[np.where(YEAR == best["year"])[0][0] - 1]).days,))
    cdiff = cagr_days(r[keep], kept_days) - cagr_days(r_H[keep], kept_days)
    g["R4"] = {"value": {"removed_year": best["year"], "cagr_diff": cdiff}, "pass": cdiff > 0}
    r2 = run(W, kappa=0.002)
    m2 = metrics(r2, 1)
    g["R5"] = {"value": {"cagr_diff": m2["cagr"] - mh["cagr"], "mdd_diff": m2["mdd"] - mh["mdd"]},
               "pass": m2["cagr"] - mh["cagr"] >= 0.02 and m2["mdd"] - mh["mdd"] >= -0.03}
    g["R6"] = {"value": {"cagr_diff": P["r6"]["cagr"] - P_H["r6"]["cagr"], "mdd_diff": P["r6"]["mdd"] - P_H["r6"]["mdd"]},
               "pass": P["r6"]["cagr"] - P_H["r6"]["cagr"] > 0 and P["r6"]["mdd"] - P_H["r6"]["mdd"] >= -0.06}
    # 逐年窗口差额
    per_year = []
    for d, (b, a) in CNY_AB.items():
        idx = [b - 2, b - 1, b, a, a + 1, a + 2]
        c1000 = float(np.prod(1 + R[idx, to]) - 1)
        c300 = float(np.prod(1 + R[idx, 0]) - 1)
        per_year.append({"cny": d, "small": c1000, "h300": c300, "diff": c1000 - c300})
    post = {}
    for name, a0 in [("post2012_04", "2012-04-01"), ("post2014_10_17", "2014-10-17")]:
        s, lo, hi = seg(r, a0, MAIN[1])
        sh_, _, _ = seg(r_H, a0, MAIN[1])
        post[name] = {"c": metrics(s, lo, hi), "h": metrics(sh_, lo, hi)}
    return {"periods": P, "gates": g, "per_year": per_year, "years": yd, "post": post}, r


def holm(p1, p2):
    ps = sorted([(p1, 0), (p2, 1)])
    adj = [None, None]
    a1 = min(1.0, ps[0][0] * 2)
    a2 = max(a1, min(1.0, ps[1][0]))
    adj[ps[0][1]] = a1
    adj[ps[1][1]] = a2
    return adj


def verdict(g, main_keys):
    main_ok = all(g[k]["pass"] for k in main_keys)
    rob = [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not g[k]["pass"]]
    if not main_ok:
        return "不通过", rob
    return ("历史未证伪" if not rob else "部分成立（历史）"), rob


# ---------------- 描述统计 ----------------
def welch(x, y):
    x, y = np.asarray(x), np.asarray(y)
    mx, my = x.mean(), y.mean()
    vx, vy = x.var(ddof=1) / len(x), y.var(ddof=1) / len(y)
    return float(mx), float(my), float(mx - my), float((mx - my) / math.sqrt(vx + vy))


def monthly_excess(asset_idx, lo_date="2005-01-01"):
    out = {}
    keys = sorted(set((DATES[i].year, DATES[i].month) for i in range(1, N) if CAL[i] >= lo_date))
    for y, mth in keys:
        mask = np.array([False] + [(DATES[i].year == y and DATES[i].month == mth) for i in range(1, N)])
        out[(y, mth)] = float(np.prod(1 + R[mask, asset_idx]) - np.prod(1 + CASH[mask]))
    return out


def seasonality(asset_idx, lo_date):
    me = monthly_excess(asset_idx, lo_date)
    by_m = {m: [v for (y, mm), v in me.items() if mm == m] for m in range(1, 13)}
    winter = [v for (y, mm), v in me.items() if mm in (11, 12, 1, 2, 3, 4)]
    summer = [v for (y, mm), v in me.items() if mm in (5, 6, 7, 8, 9, 10)]
    w = welch(winter, summer)
    return {"month_mean": {m: float(np.mean(v)) for m, v in by_m.items()},
            "month_n": {m: len(v) for m, v in by_m.items()},
            "winter_mean": w[0], "summer_mean": w[1], "diff": w[2], "t": w[3]}


def window_stats(asset_idx, days, lo_date):
    lo = IDX[next(d for d in CAL if d >= lo_date)]
    ex = R[:, asset_idx] - CASH
    ins = [ex[i] for i in sorted(days) if i >= lo]
    outs = [ex[i] for i in range(max(lo, 1), N) if i not in days]
    a, b, d, t = welch(ins, outs)
    return {"in_mean": a, "out_mean": b, "diff": d, "t": t, "n_in": len(ins)}


WIN = {
    "cny_pre3": window_days(3, 0),
    "cny_post3": window_days(0, 3),
    "two_sessions": two_sessions_days(),
    "national_day": nd_days(),
    "april_last10": april_last10(),
}


# ---------------- 早期报告段（上证综指价格） ----------------
def early_segment():
    rows = [r for r in RAW["own"]["sse_em"]["rows"] if r[0] >= "1990-12-31"]
    cal = [r[0] for r in rows]
    px = np.array([r[1] for r in rows])
    ret = px[1:] / px[:-1] - 1
    ds = [dt.date.fromisoformat(d) for d in cal]
    dep = RAW["own"]["deposit_1y"]["rows"]
    cash = np.array([[v for d0, v in dep if d0 <= d][-1] / 100 / 252 for d in cal[1:]])
    start = next(i for i, d in enumerate(cal) if d >= "1991-01-02")  # 1991-01-02 起的收益日
    ret, cash, ds2 = ret[start - 1:], cash[start - 1:], ds[start:]
    months = np.array([d.month for d in ds2])
    e = np.where((months >= 5) & (months <= 10), 0.5, 1.0)
    prev = np.concatenate([[1.0], e[:-1]])
    rc = e * ret + (1 - e) * cash - KAPPA * np.abs(e - prev)
    days = (ds2[-1] - ds[start - 1]).days

    def mm(r):
        nav = np.concatenate([[1.0], np.cumprod(1 + r)])
        return {"cagr": float(nav[-1] ** (365.25 / days) - 1), "mdd": float((nav / np.maximum.accumulate(nav) - 1).min())}
    wbar = float(e.mean())
    rb = wbar * ret + (1 - wbar) * cash
    # 春节前后 3 日（早期）
    pre, post = [], []
    cal2 = cal[start:]
    for d in RAW["own"]["cny"]["dates"]:
        if "1991-01-01" <= d <= "2004-12-31":
            t = dt.date.fromisoformat(d)
            b = max(i for i in range(len(ds2)) if ds2[i] < t)
            pre += [b - 2, b - 1, b]
            post += [b + 1, b + 2, b + 3]
    ex = ret - cash
    other = [ex[i] for i in range(len(ex)) if i not in set(pre) | set(post)]
    return {"window": [cal2[0], cal2[-1]], "hold": mm(ret), "c1": mm(rc), "bavg": mm(rb), "wbar": wbar,
            "cny_pre3": welch([ex[i] for i in pre], other), "cny_post3": welch([ex[i] for i in post], other)}


# ---------------- 探索 ----------------
def explore():
    res = {}

    def add(name, W, hold_idx=0, desc=""):
        r = run(W)
        P = periods(r)
        Ph = periods(H[ASSETS[hold_idx]])
        res[name] = {"desc": desc, "main": P["main"], "r6": P["r6"], "hold_main": Ph["main"], "hold_r6": Ph["r6"],
                     "d_cagr": P["main"]["cagr"] - Ph["main"]["cagr"], "d_mdd": P["main"]["mdd"] - Ph["main"]["mdd"],
                     "d_cagr_r6": P["r6"]["cagr"] - Ph["r6"]["cagr"], "d_mdd_r6": P["r6"]["mdd"] - Ph["r6"]["mdd"]}
    for i, a in enumerate(ASSETS):
        add(f"E1_{a}", W_single(i, months_frac((4,))), i, f"四月半仓（{a}）")
    # E1 单月排名
    single = {}
    for i, a in enumerate(ASSETS):
        lst = []
        for mth in range(1, 13):
            r = run(W_single(i, months_frac((mth,))))
            lst.append({"month": mth, "cagr": metrics(r, 1)["cagr"], "mdd": mdd_of(r)})
        single[a] = lst
    res["E1_single_month_rank"] = single
    fr = np.ones(N)
    fr[sorted(april_last10())] = 0.5
    add("E2", W_single(2, fr), 2, "中证 1000：4 月最后 10 个交易日半仓")
    win = sorted(window_days(3, 3))
    for nm, base in [("E3a", 0.85), ("E3b", 0.5)]:
        f = np.full(N, base)
        f[win] = 1.0
        add(nm, W_single(0, f), 0, f"春节窗口满仓、其余 {int(base * 100)}%")
    d4 = set()
    for b, a in CNY_AB.values():
        d4 |= {b - 2, b - 1, b} | set(range(a, a + 20))
    add("E4", W_switch({i for i in d4 if 1 <= i < N}), 0, "节前 3 日 + 正月 20 个交易日换中证 1000")
    add("E5a", W_switch(window_days(3, 0)), 0, "只节前 3 日换中证 1000")
    add("E5b", W_switch(window_days(5, 0)), 0, "只节前 5 日换中证 1000")
    add("E6", W_single(0, months_frac((5, 6, 7, 8, 9, 10), 0.0)), 0, "5–10 月全清")
    add("E7", W_single(0, months_frac((5, 6, 7, 8, 9, 10), 0.7)), 0, "5–10 月 70%")
    add("E8", W_switch(two_sessions_days()), 0, "两会前后 22 日换中证 1000")
    add("E9", W_switch(nd_days()), 0, "国庆前后 3 日换中证 1000")
    W10 = W_single(0, months_frac((5, 6, 7, 8, 9, 10)))
    idx = np.array(win)
    W10[idx, 0] = 0.0
    W10[idx, 2] = 1.0
    add("E10", W10, 0, "C1 + C2 合并")
    add("E11", W_single(2, months_frac((1,))), 2, "中证 1000 一月半仓")
    return res


def main():
    c1, r_c1 = evaluate_defensive(0)
    c2, r_c2 = evaluate_offensive(2)
    adj = holm(c1["gates"]["R3"]["value"]["p"], c2["gates"]["R3"]["value"]["p"])
    c1["gates"]["R3"]["value"]["holm"] = adj[0]
    c1["gates"]["R3"]["pass"] = adj[0] <= 0.10
    c2["gates"]["R3"]["value"]["holm"] = adj[1]
    c2["gates"]["R3"]["pass"] = adj[1] <= 0.10
    c1["verdict"], c1["failed"] = verdict(c1["gates"], ("D1", "D2", "D3"))
    c2["verdict"], c2["failed"] = verdict(c2["gates"], ("O1", "O2", "O3"))

    rep = {}
    for i in (1, 2):
        o, _ = evaluate_defensive(i)
        # 报告：R3 不做 Holm，按原始 p ≤ 0.10 标注
        o["gates"]["R3"]["pass"] = o["gates"]["R3"]["value"]["p"] <= 0.10
        o["verdict_if_judged"], o["failed"] = verdict(o["gates"], ("D1", "D2", "D3"))
        rep[f"C1_{ASSETS[i]}"] = o
    c2_500, _ = evaluate_offensive(1)
    c2_500["gates"]["R3"]["pass"] = c2_500["gates"]["R3"]["value"]["p"] <= 0.10
    c2_500["verdict_if_judged"], c2_500["failed"] = verdict(c2_500["gates"], ("O1", "O2", "O3"))
    rep["C2_H00905"] = c2_500

    seas = {}
    for i, a in enumerate(ASSETS):
        seas[a] = {"main": seasonality(i, "2005-01-01"), "r6": seasonality(i, "2015-01-01"),
                   "windows": {k: {"main": window_stats(i, v, "2005-01-04"), "r6": window_stats(i, v, "2015-01-05")} for k, v in WIN.items()}}

    out = {
        "id": "L-096",
        "prereg": "3df065fc",
        "inputs_sha256": SHA,
        "check_h300_vs_l082": CHECK_H300,
        "n_days": N - 1,
        "window": [CAL[1], CAL[-1]],
        "cny_windows": {d: [CAL[b - 2], CAL[a + 2]] for d, (b, a) in CNY_AB.items()},
        "national_day": [[CAL[b], CAL[a]] for b, a in ND_AB],
        "crisis_segments_h300": [[CAL[p], CAL[q]] for p, q in SEGS],
        "hold": {a: periods(H[a]) for a in ASSETS},
        "C1": c1,
        "C2": c2,
        "reports": rep,
        "seasonality": seas,
        "early": early_segment(),
        "explore": explore(),
    }
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=lambda x: int(x) if isinstance(x, np.integer) else str(x)))
    for k in ("C1", "C2"):
        c = out[k]
        print(k, c["verdict"], c["failed"], {g: (v["pass"]) for g, v in c["gates"].items()})
        print("  main", c["periods"]["main"])
    print("H", out["hold"]["H00300"]["main"])


if __name__ == "__main__":
    main()
