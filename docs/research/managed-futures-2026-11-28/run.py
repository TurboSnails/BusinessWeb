#!/usr/bin/env python3
"""L-055 主实现：在 M13 之上加管理期货（时间序列动量）卫星。

严格按冻结预注册 `PREREG.md` v2（提交 7e19d8e2）计算；本文件自包含，不依赖仓库里的其他 Python 模块。
章节号均指 PREREG.md。

用法（需要 openpyxl，仓库的 research-py/.venv 里有）：
    research-py/.venv/bin/python -I docs/research/managed-futures-2026-11-28/run.py <仓库根目录>
输出：同目录 results.json（只有汇总统计，不含任何月度序列——AQR 条款，第四节）。

口径速查（第五节）：
- 收益月 t（月末到月末）。股票 R_m = (Mkt−RF + RF)/100，现金 RF/100（KF）。
- 档位：收益月 t 用信号月 t−1 的 realtime pageFinal（晚一个月用 t−2）。
- 卫星 r_MF(t) = RF(t) + k(t−1)·TSMOM(t) − φ/12；k = min(3, 0.10/σ̂)，σ̂ = 截至 t−1 的 TSMOM 月度样本标准差
  (ddof=1)×√12，至少 24 个月，不足 60 用扩张窗口、满 60 用最近 60 个月。φ 主 1.5%，压力 3.0%。
- 组合 R = w·R_m + s·r_MF + c·r_c，c = 1 − w − s；c ≥ 0 得 RF，c < 0 付 RF + 1.5%/12。每月初再平衡，不计成本。
- C1：w = min(1.3, 1.3·档位仓位)，s = min(0.15, 1.3 − w)。基准 M13：同 w，s = 0。
- 判定 G1–G4、降级 D1–D3、结论规则见第七节。
"""
import datetime as dt
import hashlib
import json
import math
import sys
from pathlib import Path

import openpyxl

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
RAW = ROOT / "data-raw/managed-futures/raw"

# ---------------------------------------------------------------- 常量（第五、七节）
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
CAP = 1.3            # 美股总暴露上限
SAT = 0.15           # 卫星比例
FEE_MAIN, FEE_STRESS = 0.015, 0.03
SPREAD_MAIN, SPREAD_HIGH = 0.015, 0.03
VOL_TARGET, K_CAP, K_MIN_N, K_WIN = 0.10, 3.0, 24, 60
NW_LAGS = 3
DELTA = 0.0030       # G2：ΔCAGR ≥ +0.30 个百分点
ALPHA = 0.05
MDD_TOL = 0.01       # G2 全期（裁定 3）、G3 子期、D2 的回撤容差
VETO_BAND = -0.0025  # D2：ΔCAGR < −0.25 个百分点
COST = 0.001         # 报告项：0.1% × 换手
MAIN = ("1987-01", "2026-05")
HALF1 = ("1987-01", "2009-12")
HALF2 = ("2010-01", "2026-05")
VETO = ("1929-07", "1972-12")
VETO_TIERS_FROM, VETO_CONST_W = "1959-10", 0.70
ETF_END = "2026-09"

EXPECTED_SHA = {
    "aqr-Time-Series-Momentum-Factors-Monthly.xlsx": "33470930e2269c0d97be4732ec2d9c27ddbc69ac8133b059a263e27400263eeb",
    "aqr-Time-Series-Momentum-Original-Paper-Data.xlsx": "91bdbae6366ccb0693581b690236dc14862562a98ee83052c4f440f8b6ae0db8",
    "aqr-Century-of-Factor-Premia-Monthly.xlsx": "0bf8ba978e64964282ead98a6a25691218d4517d07c98c89e2716706f6f0a127",
}
EXPECTED_SHA_REPO = {
    "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "docs/research/robustness-2026-11-25/inputs.json": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "docs/research/multi-asset-2026-11-25/holdout-tiers.json": "c7625f13fac5e08db1cd865eae496bef00c42ff27c61fa1e6c5fb06bfe3c14c8",
}
ETFS = {  # 代码 → 上市后第一个完整月份（第八节第 7 项）
    "AQMIX": "2010-02", "ASFYX": "2010-09", "WTMF": "2011-02", "RYMFX": "2007-03", "DBMF": "2019-06",
    "KMLM": "2021-01", "CTA": "2022-04", "FMF": "2013-09", "PQTIX": "2014-02",
}
ETF_SHA = {
    "DBMF": "0ba573751fec3d7413e4f7907a76d55ce574ac06851aa0027157350b0cfbeefa",
    "KMLM": "e006e5cbf3f6bba6934338541c656e76eff0dd6f9ff00f8392942f83fb58b2cb",
    "CTA": "25ca7b163cf19405b6936758c7dcc1e202c298dee54ba4195e448be8265e54ff",
    "AQMIX": "8be589aee984d748f7a1f377ef8d1b6aec1f1fd4f22f2c0230dde22f866979a3",
    "ASFYX": "915af141c8b5be2c5aaded03c984d62bb1a467d685a49e0ce0b96672d2fc0303",
    "PQTIX": "e3bc6fe588b2eee295de0f8cbcb0faa7f1ee6ed32b337e8d482c1ee81eed8544",
    "WTMF": "ba69e7b1577ded33431b7312872321812ee486354598b7d94f491c43ca0239e1",
    "FMF": "a6a13e069bd4113ef1526518189589c360e6197eb586d1a6f655c50b4bb68248",
    "RYMFX": "105b15ac9fbfce89f6593c10d1a699b0b2d3827593bd26e37c134ac6b7c5ca53",
}
EPISODES = [("1987-08", "1987-11"), ("1990-05", "1990-10"), ("1998-06", "1998-08"), ("2000-08", "2002-09"),
            ("2007-10", "2009-02"), ("2020-01", "2020-03"), ("2021-12", "2022-09")]
EPISODES_20 = {"1987-08", "2000-08", "2007-10", "2020-01", "2021-12"}


# ---------------------------------------------------------------- 工具
def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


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


def stop(msg):
    raise SystemExit(f"停止（须写 CLARIFY 请 manager 裁定）：{msg}")


def sd(xs):
    n = len(xs)
    mu = sum(xs) / n
    return math.sqrt(sum((x - mu) ** 2 for x in xs) / (n - 1))


def cagr(rs):
    return math.exp(sum(math.log1p(r) for r in rs) * 12 / len(rs)) - 1


def mdd(rs, ms=None):
    nav, peak, worst, pk, wpk, wtr = 1.0, 1.0, 0.0, "期初", None, None
    for i, r in enumerate(rs):
        nav *= 1 + r
        if nav > peak:
            peak, pk = nav, (ms[i] if ms else i)
        dd = nav / peak - 1
        if dd < worst:
            worst, wpk, wtr = dd, pk, (ms[i] if ms else i)
    return worst, wpk, wtr


def vol(rs):
    return sd(rs) * math.sqrt(12)


def sharpe(rs, rf):
    ex = [r - f for r, f in zip(rs, rf)]
    return sum(ex) / len(ex) / sd(ex) * math.sqrt(12)


def nw_p(diff):
    """单侧 p（均值 > 0）。5.3：γ_L = (1/T)Σ_{t>L} e_t e_{t−L}；V = γ0 + 2Σ(1 − L/4)γ_L；se = √(V/T)。"""
    T = len(diff)
    mu = sum(diff) / T
    e = [x - mu for x in diff]
    v = sum(x * x for x in e) / T
    for L in range(1, NW_LAGS + 1):
        g = sum(e[t] * e[t - L] for t in range(L, T)) / T
        v += 2 * (1 - L / (NW_LAGS + 1)) * g
    se = math.sqrt(v / T)
    t = mu / se
    return 0.5 * math.erfc(t / math.sqrt(2)), t, mu * 12


def corr(a, b):
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    cov = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    return cov / math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))


# ---------------------------------------------------------------- 读数据（第四节）
def check_inputs():
    got = {}
    for name, exp in EXPECTED_SHA.items():
        h = sha256(RAW / name)
        if h != exp:
            stop(f"{name} SHA-256 {h} ≠ {exp}")
        got[name] = h
    for rel, exp in EXPECTED_SHA_REPO.items():
        h = sha256(ROOT / rel)
        if h != exp:
            stop(f"{rel} SHA-256 {h} ≠ {exp}")
        got[rel] = h
    for code, exp in ETF_SHA.items():
        h = sha256(RAW / f"yahoo-{code}-1d.json")
        if h != exp:
            stop(f"yahoo-{code} SHA-256 {h} ≠ {exp}")
        got[f"yahoo-{code}-1d.json"] = h
    return got


def read_tsmom(name, expect_n, expect_first, expect_last):
    """表头含 'TSMOM' 的行之后，A 列为日期的行。按表头名取列（两份文件子因子列顺序不同），
    返回 {年月: (TSMOM, CM, EQ, FI, FX)}。"""
    want = ["TSMOM", "TSMOM^CM", "TSMOM^EQ", "TSMOM^FI", "TSMOM^FX"]
    wb = openpyxl.load_workbook(RAW / name, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    cols, out = None, {}
    for row in ws.iter_rows(values_only=True):
        if cols is None:
            if row and len(row) > 5 and row[1] == "TSMOM":
                hdr = list(row)
                if sorted(h for h in hdr[1:6]) != sorted(want):
                    stop(f"{name} 表头 {hdr[1:6]}")
                cols = [hdr.index(h) for h in want]
            continue
        if not row or row[0] is None:
            continue
        if not isinstance(row[0], dt.datetime):
            continue
        vals = [row[i] for i in cols]
        if any(v is None or not isinstance(v, (int, float)) for v in vals):
            stop(f"{name} {row[0]} 有空值或非数字")
        out[row[0].strftime("%Y-%m")] = tuple(float(v) for v in vals)
    if cols is None:
        stop(f"{name} 找不到表头")
    ms = sorted(out)
    if len(ms) != expect_n or ms[0] != expect_first or ms[-1] != expect_last or ms != months(ms[0], ms[-1]):
        stop(f"{name} 月份 {len(ms)} {ms[0]}–{ms[-1]} 不连续或不符")
    if any(abs(v) >= 0.5 for vals in out.values() for v in vals):
        stop(f"{name} 存在 |x| ≥ 0.5（单位不是小数收益？）")
    return out


def read_century():
    wb = openpyxl.load_workbook(RAW / "aqr-Century-of-Factor-Premia-Monthly.xlsx", read_only=True, data_only=True)
    ws = wb["Century of Factor Premia"]
    cols = ("Equity indices Market", "Fixed income Market", "Commodities Market")
    idx, out = None, {}
    for n, row in enumerate(ws.iter_rows(values_only=True), 1):
        if n == 19:
            hdr = list(row)
            idx = [hdr.index(c) for c in cols]
            if idx != [41, 42, 43]:
                stop(f"百年因子溢价列位置 {idx}")
            continue
        if n < 20 or not row or row[0] is None:
            continue
        d = row[0]
        if isinstance(d, dt.datetime):
            ym = d.strftime("%Y-%m")
        else:
            mm, dd, yy = str(d).split("/")
            ym = f"{yy}-{mm}"
        if ym > "1972-12":
            break
        vals = [row[i] for i in idx]
        if any(v is None or not isinstance(v, (int, float)) for v in vals):
            stop(f"百年因子溢价 {ym} 有空值")
        if any(abs(v) >= 0.5 for v in vals):
            stop(f"百年因子溢价 {ym} 存在 |x| ≥ 0.5")
        out[ym] = tuple(float(v) for v in vals)
    if sorted(out) != months("1926-07", "1972-12"):
        stop("百年因子溢价 1926-07 至 1972-12 不连续")
    return out


def read_etf(code):
    d = json.loads((RAW / f"yahoo-{code}-1d.json").read_text())
    r = d["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", 0)
    adj = r["indicators"]["adjclose"][0]["adjclose"]
    last = {}
    for ts, a in zip(r["timestamp"], adj):
        if a is None:
            continue
        day = dt.datetime.fromtimestamp(ts + off, dt.timezone.utc).strftime("%Y-%m-%d")
        last[day[:7]] = a  # 时间戳递增，最后写入的即该月最后一个有 adjclose 的交易日
    out = {}
    for m in months(add_month(ETFS[code], 0), ETF_END):
        p = add_month(m, -1)
        if m in last and p in last:
            out[m] = last[m] / last[p] - 1
    if sorted(out) != months(ETFS[code], ETF_END):
        stop(f"{code} 月收益不连续")
    return out


SHAS = check_inputs()
TS = read_tsmom("aqr-Time-Series-Momentum-Factors-Monthly.xlsx", 497, "1985-01", "2026-05")
TS_ORIG = read_tsmom("aqr-Time-Series-Momentum-Original-Paper-Data.xlsx", 300, "1985-01", "2009-12")
CEN = read_century()
kf = json.loads((ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in kf["rows"]}
RF = {m: rf / 100 for m, x, rf in kf["rows"]}
TIER_RT = {r["d"]: r["pageFinal"] for r in json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())["realtime"]}
TIER_HO = dict(json.loads((ROOT / "docs/research/multi-asset-2026-11-25/holdout-tiers.json").read_text())["tiers"])


# ---------------------------------------------------------------- 卫星（5.1、6.1）
def k_series(series, first_month):
    """{月: k(t−1)}，t 从 first_month 起；series 为 {月: 收益}，只用 t 之前的值。"""
    keys = sorted(series)
    out = {}
    for t in months(first_month, keys[-1]):
        hist = [series[m] for m in keys if m < t]
        if len(hist) < K_MIN_N:
            continue
        win = hist[-K_WIN:]
        out[t] = min(K_CAP, VOL_TARGET / (sd(win) * math.sqrt(12)))
    return out


def sat_excess_from_factor(col=0, scale=True):
    """{月: k(t−1)·因子(t)}（费前、未加 RF）。col：0=TSMOM，1–4=CM/EQ/FI/FX。"""
    f = {m: v[col] for m, v in TS.items()}
    if not scale:
        return {m: f[m] for m in months(*MAIN)}
    ks = k_series(f, "1985-01")
    return {m: ks[m] * f[m] for m in months(*MAIN)}


def hop_net_excess(gross):
    """HOP 式 2% 管理费 + 20% 业绩报酬（高水位，按月计提）。gross：{月: k·TSMOM}，按月份顺序。"""
    E, hwm, out = 1.0, 1.0, {}
    for m in sorted(gross):
        e_star = E * (1 + gross[m] - 0.02 / 12)
        if e_star > hwm:
            e_new = e_star - 0.2 * (e_star - hwm)
            hwm = e_new
        else:
            e_new = e_star
        out[m] = e_new / E - 1
        E = e_new
    return out


def proxy_excess():
    """6.1：三类资产代理，返回 {月: k_p(t−1)·q(t)}（费前、未加 RF），1929-07 起。"""
    keys = sorted(CEN)
    q = {}
    for t in months("1927-07", "1972-12"):
        hist_m = [m for m in keys if m < t]
        tot = 0.0
        for i in range(3):
            past12 = [CEN[m][i] for m in hist_m[-12:]]
            cum = 1.0
            for x in past12:
                cum *= 1 + x
            sgn = (cum - 1 > 0) - (cum - 1 < 0)
            hv = [CEN[m][i] for m in hist_m[-36:]]
            if len(hv) < 12:
                stop("代理单资产波动不足 12 个月")
            sig = sd(hv) * math.sqrt(12)
            tot += sgn * (VOL_TARGET / sig) * CEN[t][i]
        q[t] = tot / 3
    kp = k_series(q, "1927-07")
    out = {t: kp[t] * q[t] for t in months(*VETO)}
    if min(kp) != "1929-07":
        stop(f"代理第一个可用月 {min(kp)} ≠ 1929-07")
    return out


# ---------------------------------------------------------------- 组合（5.2）
def tier_w(t, lag, veto=False):
    if veto and t < VETO_TIERS_FROM:
        return VETO_CONST_W
    table = TIER_HO if veto else TIER_RT
    return SHARE[table[add_month(t, -lag)]]


def m13(w):
    return min(CAP, 1.3 * w)


# 候选：返回 (基准股票, 候选股票, 候选卫星)。第三节。
RULES = {
    "C1": lambda w, size=SAT: (m13(w), m13(w), min(size, CAP - m13(w))),
    "C2": lambda w, size=SAT: (m13(w), min(m13(w), CAP - size), size),
    "E1": lambda w, size=SAT: (w, w, min(size, 1.0 - w)),
}


def port_ret(weq, s, rm, rf, rmf, spread):
    c = 1.0 - weq - s
    rc = rf if c >= 0 else rf + spread / 12
    return weq * rm + s * rmf + c * rc


def simulate(rule, ms, sat_ex, fee, lag=1, spread=SPREAD_MAIN, size=SAT, veto=False, cost=0.0):
    """返回 (候选月收益, 基准月收益)。sat_ex：{月: 卫星超额（费前，未加 RF）}；None 表示卫星收益另给。"""
    rc_, rb_ = [], []
    prev = None
    for i, t in enumerate(ms):
        w = tier_w(t, lag, veto)
        wb, we, s = RULES[rule](w, size)
        rmf = RF[t] + sat_ex[t] - fee / 12
        rc = port_ret(we, s, MKT[t], RF[t], rmf, spread)
        rb = port_ret(wb, 0.0, MKT[t], RF[t], 0.0, spread)
        if cost and prev is not None:
            rc -= cost * (abs(we - prev[1]) + abs(s - prev[2]))
            rb -= cost * abs(wb - prev[0])
        prev = (wb, we, s)
        rc_.append(rc)
        rb_.append(rb)
    return rc_, rb_


def simple(weights_fn, ms, lag=1, spread=SPREAD_MAIN):
    return [port_ret(weights_fn(tier_w(t, lag)), 0.0, MKT[t], RF[t], 0.0, spread) for t in ms]


def summary(rs, ms, rf):
    d, pk, tr = mdd(rs, ms)
    return {"cagr": cagr(rs), "mdd": d, "mdd_peak": pk, "mdd_trough": tr, "vol": vol(rs), "sharpe": sharpe(rs, rf), "months": len(rs)}


# ---------------------------------------------------------------- 判定（第七节）
SAT_MAIN = sat_excess_from_factor()
MS = months(*MAIN)
RFM = [RF[t] for t in MS]
H = [MKT[t] for t in MS]
I2 = MS.index(HALF2[0])
VETO_EX = proxy_excess()
MSV = months(*VETO)


def drop_two_years(rc, rb, ms):
    years = sorted({t[:4] for t in ms})
    inc = {y: sum(math.log1p(rc[i]) - math.log1p(rb[i]) for i, t in enumerate(ms) if t[:4] == y) for y in years}
    top = sorted(years, key=lambda y: -inc[y])[:2]
    keep = [i for i, t in enumerate(ms) if t[:4] not in top]
    return cagr([rc[i] for i in keep]) - cagr([rb[i] for i in keep]), [(y, inc[y]) for y in top]


def evaluate(rule, sat_ex=SAT_MAIN):
    rc, rb = simulate(rule, MS, sat_ex, FEE_MAIN)
    sc, sb, sh = summary(rc, MS, RFM), summary(rb, MS, RFM), summary(H, MS, RFM)
    d = sc["cagr"] - sb["cagr"]
    p, tstat, ann_arith = nw_p([a - b for a, b in zip(rc, rb)])
    g1 = sc["cagr"] > sh["cagr"] and sc["mdd"] > sh["mdd"]
    g2_parts = {"delta": d >= DELTA, "p": p <= ALPHA, "mdd_tol1": sc["mdd"] >= sb["mdd"] - MDD_TOL}
    g2 = all(g2_parts.values())
    g2_tol0 = g2_parts["delta"] and g2_parts["p"] and sc["mdd"] >= sb["mdd"]
    halves = {}
    for name, (a, b) in {"half1": (0, I2), "half2": (I2, len(MS))}.items():
        c_, b_, h_ = rc[a:b], rb[a:b], H[a:b]
        cs, bs, hs = summary(c_, MS[a:b], RFM[a:b]), summary(b_, MS[a:b], RFM[a:b]), summary(h_, MS[a:b], RFM[a:b])
        halves[name] = {"window": [MS[a], MS[b - 1]], "cand": cs, "base": bs, "H": hs, "dcagr": cs["cagr"] - bs["cagr"],
                        "dmdd": cs["mdd"] - bs["mdd"], "ok": cs["cagr"] - bs["cagr"] > 0 and cs["mdd"] >= bs["mdd"] - MDD_TOL,
                        "vs_market": cs["cagr"] > hs["cagr"] and cs["mdd"] > hs["mdd"],
                        "base_vs_market": bs["cagr"] > hs["cagr"] and bs["mdd"] > hs["mdd"]}
    g3 = all(h["ok"] for h in halves.values())
    rcs, rbs = simulate(rule, MS, sat_ex, FEE_STRESS)
    scs = summary(rcs, MS, RFM)
    g4 = scs["cagr"] > sh["cagr"] and scs["mdd"] > sh["mdd"] and scs["cagr"] - cagr(rbs) > 0
    # D1 晚一个月
    rcl, rbl = simulate(rule, MS, sat_ex, FEE_MAIN, lag=2)
    scl, sbl = summary(rcl, MS, RFM), summary(rbl, MS, RFM)
    d1 = not (scl["cagr"] - sbl["cagr"] > 0 and scl["cagr"] > sh["cagr"] and scl["mdd"] > sh["mdd"])
    # D2 否决
    rcv, rbv = simulate(rule, MSV, VETO_EX, FEE_MAIN, veto=True)
    rfv = [RF[t] for t in MSV]
    scv, sbv = summary(rcv, MSV, rfv), summary(rbv, MSV, rfv)
    d2 = (scv["cagr"] - sbv["cagr"]) < VETO_BAND or (scv["mdd"] - sbv["mdd"]) < -MDD_TOL
    # D3 集中度
    d_drop, top2 = drop_two_years(rc, rb, MS)
    d3 = d_drop <= 0

    def tier_of(g2x):
        if g1 and g2x and g3 and g4 and not (d1 or d2 or d3):
            return "通过（历史）"
        if g2x:
            return "部分成立"
        if d <= 0:
            return "不起作用"
        return "未证实"

    return {
        "rule": rule, "cand": sc, "base": sb, "H": sh, "dcagr": d, "nw": {"p": p, "t": tstat, "ann_arith_diff": ann_arith},
        "G1": g1, "G2": g2, "G2_parts": g2_parts, "G3": g3, "G4": g4, "halves": halves,
        "stress": {"cand": scs, "dcagr": scs["cagr"] - cagr(rbs)},
        "D1": d1, "late": {"cand": scl, "base": sbl, "dcagr": scl["cagr"] - sbl["cagr"]},
        "D2": d2, "veto": {"cand": scv, "base": sbv, "dcagr": scv["cagr"] - sbv["cagr"], "dmdd": scv["mdd"] - sbv["mdd"]},
        "D3": d3, "concentration": {"dcagr_without_top2": d_drop, "top2_years": [{"year": y, "log_inc": v} for y, v in top2]},
        "tier": tier_of(g2), "tier_if_mdd_tol0_report": tier_of(g2_tol0), "G2_mdd_tol0": sc["mdd"] >= sb["mdd"],
        "_rc": rc, "_rb": rb,
    }


EV = {k: evaluate(k) for k in ("C1", "C2", "E1")}
C1 = EV["C1"]
rc1, rm13 = C1["_rc"], C1["_rb"]

# ---------------------------------------------------------------- 报告项（第八节）
rep = {}
b0 = simple(lambda w: w, MS)
rep["B0"] = summary(b0, MS, RFM)
rep["B0_halves"] = {"half1": summary(b0[:I2], MS[:I2], RFM[:I2]), "half2": summary(b0[I2:], MS[I2:], RFM[I2:])}
eplus = simple(lambda w: min(CAP, 1.3 * w + SAT), MS)
rep["E_plus"] = {**summary(eplus, MS, RFM), "c1_minus": C1["cand"]["cagr"] - cagr(eplus)}


def msigma_returns(c):
    return simple(lambda w: min(CAP, c * w), MS)


target = C1["cand"]["vol"]
lo, hi = 0.0, 4.34
for _ in range(200):
    mid = (lo + hi) / 2
    if vol(msigma_returns(mid)) < target:
        lo = mid
    else:
        hi = mid
    if hi - lo < 1e-12:
        break
c_sig = (lo + hi) / 2
ms_r = msigma_returns(c_sig)
rep["M_sigma"] = {**summary(ms_r, MS, RFM), "c": c_sig, "vol_gap": vol(ms_r) - target, "c1_minus": C1["cand"]["cagr"] - cagr(ms_r),
                  "halves_c1_minus": {"half1": cagr(rc1[:I2]) - cagr(ms_r[:I2]), "half2": cagr(rc1[I2:]) - cagr(ms_r[I2:])}}

# 危机指标
idx = {t: i for i, t in enumerate(MS)}
eps = []
for pk, tr in EPISODES:
    rng = [idx[t] for t in months(add_month(pk, 1), tr)]
    lc = sum(math.log1p(rc1[i]) for i in rng)
    lb = sum(math.log1p(rm13[i]) for i in rng)
    post = [idx[t] for t in months(add_month(tr, 1), add_month(tr, 6))]
    pc = math.exp(sum(math.log1p(rc1[i]) for i in post)) - 1
    pb = math.exp(sum(math.log1p(rm13[i]) for i in post)) - 1
    eps.append({"peak": pk, "trough": tr, "ge20": pk in EPISODES_20, "C1": math.expm1(lc), "M13": math.expm1(lb),
                "win": lc > lb, "post6_diff": pc - pb, "_lc": lc, "_lb": lb})


def L_of(es):
    return sum(e["_lc"] for e in es) / sum(e["_lb"] for e in es)


rep["crisis"] = {
    "L7": L_of(eps), "wins7": sum(e["win"] for e in eps),
    "L5_ge20": L_of([e for e in eps if e["ge20"]]), "wins5_ge20": sum(e["win"] for e in eps if e["ge20"]),
    "L7_leave_one_out_range": [min(L_of([x for x in eps if x is not e]) for e in eps), max(L_of([x for x in eps if x is not e]) for e in eps)],
    "episodes": [{k: v for k, v in e.items() if not k.startswith("_")} for e in eps],
}

# 口径敏感性
sens = {}
r1, r0 = simulate("C1", MS, SAT_MAIN, FEE_MAIN, spread=SPREAD_HIGH)
sens["borrow_rf_plus_3"] = {"dcagr": cagr(r1) - cagr(r0), "C1_cagr": cagr(r1), "M13_cagr": cagr(r0), "C1_mdd": mdd(r1)[0], "M13_mdd": mdd(r0)[0]}
r1, r0 = simulate("C1", MS, SAT_MAIN, FEE_MAIN, cost=COST)
sens["cost_0.1pct"] = {"dcagr": cagr(r1) - cagr(r0), "C1_cagr": cagr(r1), "M13_cagr": cagr(r0)}
for size in (0.10, 0.20):
    r1, r0 = simulate("C1", MS, SAT_MAIN, FEE_MAIN, size=size)
    sens[f"sat_{int(size * 100)}pct"] = {"dcagr": cagr(r1) - cagr(r0), "C1_mdd": mdd(r1)[0], "M13_mdd": mdd(r0)[0]}
hop = hop_net_excess(SAT_MAIN)
r1, r0 = simulate("C1", MS, hop, 0.0)
sens["hop_2_20"] = {"dcagr": cagr(r1) - cagr(r0), "C1_mdd": mdd(r1)[0]}
r1, r0 = simulate("C1", MS, sat_excess_from_factor(scale=False), FEE_MAIN)
sens["unscaled_k1"] = {"dcagr": cagr(r1) - cagr(r0), "C1_mdd": mdd(r1)[0]}
for col, name in [(1, "CM"), (2, "EQ"), (3, "FI"), (4, "FX")]:
    r1, r0 = simulate("C1", MS, sat_excess_from_factor(col), FEE_MAIN)
    sens[f"subfactor_{name}"] = {"dcagr": cagr(r1) - cagr(r0), "C1_mdd": mdd(r1)[0]}
rep["sensitivity"] = sens

# 卫星本身（汇总统计，供 RESULTS 叙述；不含序列）
sat_net = [RF[t] + SAT_MAIN[t] - FEE_MAIN / 12 for t in MS]
ks = k_series({m: v[0] for m, v in TS.items()}, "1985-01")
rep["satellite_itself"] = {
    "cagr": cagr(sat_net), "vol": vol(sat_net), "sharpe": sharpe(sat_net, RFM), "mdd": mdd(sat_net)[0],
    "corr_with_market": corr(sat_net, H), "k_min": min(ks[t] for t in MS), "k_max": max(ks[t] for t in MS),
    "k_capped_months": sum(1 for t in MS if ks[t] >= K_CAP),
    "half1_cagr": cagr(sat_net[:I2]), "half2_cagr": cagr(sat_net[I2:]),
}

# 版本核对
ov = months("1985-01", "2009-12")
a = [TS[m][0] for m in ov]
b = [TS_ORIG[m][0] for m in ov]
rep["version_check"] = {"months": len(ov), "corr": corr(a, b), "mean_abs_diff": sum(abs(x - y) for x, y in zip(a, b)) / len(ov)}

# ETF / 共同基金
etf = {}
for code, first in ETFS.items():
    er = read_etf(code)
    ms_e = months(first, ETF_END)
    rc_e, rb_e = simulate("C1", ms_e, {t: er[t] - RF[t] for t in ms_e}, 0.0)
    rf_e = [RF[t] for t in ms_e]
    ov_e = [t for t in ms_e if t <= MAIN[1]]
    etf[code] = {
        "window": [first, ETF_END], "months": len(ms_e), "product_cagr": cagr([er[t] for t in ms_e]),
        "product_mdd": mdd([er[t] for t in ms_e])[0],
        "C1": summary(rc_e, ms_e, rf_e), "M13": summary(rb_e, ms_e, rf_e), "dcagr": cagr(rc_e) - cagr(rb_e),
        "corr_with_aqr_satellite": corr([er[t] for t in ov_e], [RF[t] + SAT_MAIN[t] - FEE_MAIN / 12 for t in ov_e]),
        "corr_months": len(ov_e),
    }
common = months("2011-02", ETF_END)
common_res = {}
for code in ("AQMIX", "ASFYX", "WTMF", "RYMFX"):
    er = read_etf(code)
    rc_e, rb_e = simulate("C1", common, {t: er[t] - RF[t] for t in common}, 0.0)
    common_res[code] = {"dcagr": cagr(rc_e) - cagr(rb_e), "C1_mdd": mdd(rc_e)[0], "M13_mdd": mdd(rb_e)[0]}
rc_a, rb_a = simulate("C1", [t for t in common if t <= MAIN[1]], SAT_MAIN, FEE_MAIN)
common_res["AQR_same_window_to_2026-05"] = {"dcagr": cagr(rc_a) - cagr(rb_a)}
rep["etf"] = {"products": etf, "common_2011_02": common_res,
              "note": "ETF 为市价、共同基金为 NAV；adjclose 已含分配、已扣费，不再扣 φ；只报告"}


# ---------------------------------------------------------------- 输出
def clean(o):
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items() if not str(k).startswith("_")}
    if isinstance(o, list):
        return [clean(v) for v in o]
    return o


verdict_tier = C1["tier"]
out = {
    "study": "L-055", "prereg": "docs/research/managed-futures-2026-11-28/PREREG.md v2（冻结 7e19d8e2）",
    "attribution": "数据：AQR Capital Management, LLC.（TSMOM 因子、百年因子溢价）；Kenneth R. French Data Library；Yahoo Finance（ETF / 共同基金，只报告）",
    "note": "只含汇总统计，不含任何月度序列（AQR 条款）",
    "input_sha256": SHAS,
    "windows": {"main": MAIN, "half1": HALF1, "half2": HALF2, "veto": VETO},
    "params": {"sat": SAT, "cap": CAP, "fee_main": FEE_MAIN, "fee_stress": FEE_STRESS, "spread": SPREAD_MAIN,
               "vol_target": VOL_TARGET, "k_cap": K_CAP, "k_min_n": K_MIN_N, "k_win": K_WIN, "nw_lags": NW_LAGS,
               "delta": DELTA, "alpha": ALPHA, "mdd_tol": MDD_TOL, "veto_band": VETO_BAND},
    "verdict": {"C1_tier": verdict_tier, "page_status": "通过（历史）" if verdict_tier == "通过（历史）" else "不通过",
                "C1_tier_if_G2_mdd_tol0_report": C1["tier_if_mdd_tol0_report"]},
    "C1": clean(C1), "C2_report": clean(EV["C2"]), "E1_report": clean(EV["E1"]),
    "reports": clean(rep),
}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps({"tier": verdict_tier, "dcagr": C1["dcagr"], "p": C1["nw"]["p"], "G": [C1[g] for g in ("G1", "G2", "G3", "G4")],
                  "D": [C1[d] for d in ("D1", "D2", "D3")], "C1": C1["cand"], "M13": C1["base"], "H": C1["H"]}, ensure_ascii=False, indent=1))
