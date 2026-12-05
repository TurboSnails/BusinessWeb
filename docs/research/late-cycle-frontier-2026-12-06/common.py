#!/usr/bin/env python3
"""L-130 共用：读冻结输入（核对 SHA）、按 SPEC 第 1–2 节构造信号。

本文件随预注册一起冻结：只取数、构造信号（R 区、行业泡沫排除名单、趋势破位），
**不算任何组合收益**。组合与门槛在 run.py（主实现）；replicate.py（第二实现）不 import 本文件。

记号：信号月 m 的读数 = 月末 m 已能拿到的值；收益月 t 用信号月 t−1 的读数。
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
INP = HERE / "inputs"
FF = R / "trend-1871-2026-11-26/inputs/ff-factors.json"
TIERS = R / "robustness-2026-11-25/inputs.json"
IND = R / "defensive-tilt-2026-11-26/inputs/industry.json"
GW = R / "predictor-zoo-us-2026-11-30/inputs/gw-monthly-2025.csv"
NDX = R / "nasdaq-semis-heat-2026-11-26/inputs/processed/nasdaq_daily.csv"
SOX = R / "nasdaq-semis-heat-2026-11-26/inputs/processed/sox_daily.csv"
SHA = {
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "ind": "074a415e19d01ecdc4f0cbfb6dcbbff4d3bc87bcaab0e51b7eb201d231b60d64",
    "gw": "e1b203c0919f2bf6a339fff3f24e57bcf6e4ae30db0cfd3ef027c3f275b4443f",
}

# ---- SPEC 第 2 节写死的常数
LAG_Q = 3                 # 季度数据：季末月 + 3 个月的月末才可用（Z.1 约季末后 10 周发布）
TH_BIZ = 0.0899           # GHSS 2022 表 1：三年企业债务 / GDP 变化前 20%（面板）
TH_HH = 0.0760            # 三年住户债务 / GDP 变化前 20%
TH_EQ = 0.2656            # 三年实际股价对数变化前 1/3
TH_HP = 0.1267            # 三年实际房价对数变化前 1/3
GSY_R2, GSY_NET, GSY_R5, GSY_ACC, GSY_HOLD = 1.0, 1.0, 0.5, 1.228, 24
MAIN = ("1973-02", "2026-09")
LADDER = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def check_sha():
    for k, p in (("ff", FF), ("tiers", TIERS), ("ind", IND), ("gw", GW)):
        if sha256(p) != SHA[k]:
            stop(f"{k} SHA 不符")
    man = json.loads((INP / "manifest.json").read_text())
    for s, v in man["files"].items():
        if sha256(INP / f"{s}.csv") != v["sha256"]:
            stop(f"{s} SHA 不符")


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


def shift_tier(tier, k):
    return LADDER[min(max(LADDER.index(tier) + k, 0), len(LADDER) - 1)]


# ---------------------------------------------------------------- 读数据
def fred(name):
    """→ {起始月 'YYYY-MM': 值}（季度序列的键是季度第一个月）。"""
    out = {}
    with open(INP / f"{name}.csv") as f:
        for r in csv.DictReader(f):
            v = r[name]
            if v not in ("", "."):
                out[r["observation_date"][:7]] = float(v)
    return out


def load_portfolio():
    ff = json.loads(FF.read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    rt = json.loads(TIERS.read_text())["realtime"]
    TIER = {r["d"]: r["pageFinal"] for r in rt}
    BELOW = {r["d"]: bool(r["below"]) for r in rt}
    return MKT, RF, TIER, BELOW


def load_gw():
    with open(GW) as f:
        return {r["month"]: r for r in csv.DictReader(f)}


def spx_close():
    """月末标普 500 指数：GW Index（1925–2025-12），2026 年起接 industry.json 的 spxClose。"""
    gw = load_gw()
    P = {m: float(r["Index"]) for m, r in gw.items() if r["Index"]}
    for m, v in json.loads(IND.read_text())["spxClose"]:
        if m > "2025-12":
            P[m] = float(v)
    return P


# ---------------------------------------------------------------- R 区（GHSS 2022）
def avail_month(q0, lag=LAG_Q):
    """季度（键 = 季度第一个月）在哪个月末可用：季末月 + lag。"""
    return add_month(q0, 2 + lag)


def latest_q(series, m, lag=LAG_Q):
    ks = [q for q in series if avail_month(q, lag) <= m]
    return max(ks) if ks else None


def q_back(q0, n):
    return add_month(q0, -3 * n)


def credit_d3(debt, gdp):
    """三年（12 个季度）债务 / GDP 变化（小数，如 0.09 = 9 个百分点）。债务百万美元、GDP 十亿美元年率。"""
    ratio = {q: debt[q] / 1000.0 / gdp[q] for q in debt if q in gdp}
    return {q: ratio[q] - ratio[q_back(q, 12)] for q in ratio if q_back(q, 12) in ratio}


def logchg_q(x, n=12):
    return {q: math.log(x[q] / x[q_back(q, n)]) for q in x if q_back(q, n) in x}


def eq_d3(P, CPI):
    """信号月 m：ln(P[m]/CPI[m−1]) − ln(P[m−36]/CPI[m−37])（CPI 次月中旬公布，滞后 1 个月）。"""
    out = {}
    for m in P:
        a, b, c = add_month(m, -36), add_month(m, -1), add_month(m, -37)
        if a in P and b in CPI and c in CPI:
            out[m] = math.log(P[m] / CPI[b]) - math.log(P[a] / CPI[c])
    return out


def rzone(ms, lag=LAG_Q, mode="fixed"):
    """→ {信号月: {'biz','hh','rz', 读数…}}。mode='fixed' 用 GHSS 面板阈值（主）；
    'expanding' 用美国自身扩展窗口分位（探索 E13：债务 80%、价格 2/3 分位，≥ 40 个季度 / 120 个月才给读数）。"""
    debt_b, debt_h, gdp = fred("TBSDODNS"), fred("CMDEBT"), fred("GDP")
    hp, cpi = fred("QUSR628BIS"), fred("CPIAUCNS")
    P = spx_close()
    db, dh, d3hp, eq = credit_d3(debt_b, gdp), credit_d3(debt_h, gdp), logchg_q(hp), eq_d3(P, cpi)
    out = {}
    for m in ms:
        qb, qh = latest_q(db, m, lag), latest_q(dh, m, lag)
        qp = latest_q(d3hp, m, lag)
        e = eq.get(m)
        xb = db.get(qb) if qb else None
        xh = dh.get(qh) if qh else None
        xp = d3hp.get(qp) if qp else None
        if mode == "fixed":
            tb, th, te, tp = TH_BIZ, TH_HH, TH_EQ, TH_HP
        else:
            hb = [db[q] for q in db if q <= qb] if qb else []
            hh = [dh[q] for q in dh if q <= qh] if qh else []
            hpp = [d3hp[q] for q in d3hp if q <= qp] if qp else []
            he = [eq[k] for k in eq if k <= m]
            tb = quant(hb, 0.8) if len(hb) >= 40 else None
            th = quant(hh, 0.8) if len(hh) >= 40 else None
            tp = quant(hpp, 2 / 3) if len(hpp) >= 40 else None
            te = quant(he, 2 / 3) if len(he) >= 120 else None
        biz = (xb is not None and e is not None and tb is not None and te is not None and xb > tb and e > te)
        hh_ = (xh is not None and xp is not None and th is not None and tp is not None and xh > th and xp > tp)
        out[m] = {"biz": biz, "hh": hh_, "rz": biz or hh_, "credB": xb, "credH": xh, "eq3": e, "hp3": xp,
                  "qB": qb, "qH": qh, "qP": qp}
    return out


def quant(xs, p):
    s = sorted(xs)
    k = (len(s) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


# ---------------------------------------------------------------- 行业泡沫（GSY 2019）
def load_industry():
    ind = json.loads(IND.read_text())
    names = ind["industries"]
    Rr = {d: [None if v is None else v / 100 for v in r] for d, r in ind["returns"]}
    F, S0 = dict(ind["firms"]), dict(ind["size"])
    return names, Rr, F, S0


def cum(rs):
    w = 1.0
    for r in rs:
        w *= 1 + r
    return w - 1


def gsy_flags(Rr, MKT, use_acc=True):
    """信号月 m 的行业 i 是否满足 GSY 泡沫条件（全部用月末 m 之前的收益）：
    两年含息收益 ≥ 100%、两年超额（行业两年收益 − 大盘两年收益）≥ 100%、五年收益 ≥ 50%；
    use_acc 时另要求加速度（两年收益 − 前一年收益）≥ 1.228（GSY 表 4 崩盘组均值）。→ {m: set(i)}"""
    ms = sorted(Rr)
    out = {}
    n = len(next(iter(Rr.values())))
    for m in ms:
        hist60 = [add_month(m, -k) for k in range(60)]
        if any(h not in Rr for h in hist60) or any(h not in MKT for h in hist60[:24]):
            continue
        two = hist60[:24][::-1]
        first = two[:12]
        five = hist60[::-1]
        mk2 = cum([MKT[h] for h in two])
        s = set()
        for i in range(n):
            r2 = [Rr[h][i] for h in two]
            r5 = [Rr[h][i] for h in five]
            if any(v is None for v in r5):
                continue
            c2, c5 = cum(r2), cum(r5)
            if c2 >= GSY_R2 and c2 - mk2 >= GSY_NET and c5 >= GSY_R5:
                if not use_acc or c2 - cum([Rr[h][i] for h in first]) >= GSY_ACC:
                    s.add(i)
        out[m] = s
    return out


def exclusion_schedule(flags, hold=GSY_HOLD):
    """首次触发月 m → 收益月 m+1 … m+hold 排除；排除期内的再次触发不延长；期满后月末仍满足则重新触发。
    → ({收益月: set(i)}, [(i, 触发月)])"""
    until = {}
    X, events = {}, []
    for m in sorted(flags):
        for i in sorted(flags[m]):
            if until.get(i, "0000-00") < add_month(m, 1):
                until[i] = add_month(m, hold)
                events.append((i, m))
        t = add_month(m, 1)
        X[t] = {i for i, u in until.items() if u >= t}
    return X, events


def ind_weights(t, Rr, F, S0):
    """收益月 t 的行业市值权重（用 t−1 月的公司数 × 平均市值，与 L-061 _tilt 相同口径）。"""
    p = add_month(t, -1)
    f, z, r = F.get(p), S0.get(p), Rr.get(t)
    if not f or not z or r is None:
        return None
    caps = [f[i] * z[i] if (f[i] > 0 and z[i] > 0 and r[i] is not None) else 0.0 for i in range(len(r))]
    s = sum(caps)
    return [c / s for c in caps] if s > 0 else None


if __name__ == "__main__":
    # 冻结前只输出信号计数（不算任何收益）
    check_sha()
    MKT, RF, TIER, BELOW = load_portfolio()
    ms = months(add_month(MAIN[0], -1), add_month(MAIN[1], -1))
    rz = rzone(ms)
    names, Rr, F, S0 = load_industry()
    fl = gsy_flags(Rr, MKT)
    X, ev = exclusion_schedule({m: s for m, s in fl.items() if m <= add_month(MAIN[1], -1)})
    fl0 = gsy_flags(Rr, MKT, use_acc=False)
    X0, ev0 = exclusion_schedule({m: s for m, s in fl0.items() if m <= add_month(MAIN[1], -1)})
    main_ms = months(*MAIN)
    info = {
        "signalMonths": len(ms),
        "rzMonths": sum(rz[m]["rz"] for m in ms), "bizMonths": sum(rz[m]["biz"] for m in ms),
        "hhMonths": sum(rz[m]["hh"] for m in ms),
        "rzSpells": sum(1 for a, b in zip(ms, ms[1:]) if rz[b]["rz"] and not rz[a]["rz"]) + int(rz[ms[0]]["rz"]),
        "gsyEventsWithAccel_inMain": len([e for e in ev if e[1] >= add_month(MAIN[0], -1)]),
        "gsyEventsPriceOnly_inMain": len([e for e in ev0 if e[1] >= add_month(MAIN[0], -1)]),
        "monthsWithAnyExclusion_main": sum(1 for t in main_ms if X.get(t)),
    }
    print(json.dumps(info, ensure_ascii=False, indent=1))
    (INP / "signal_counts.json").write_text(json.dumps(info, ensure_ascii=False, indent=1))
