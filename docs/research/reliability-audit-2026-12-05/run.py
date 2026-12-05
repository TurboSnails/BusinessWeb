#!/usr/bin/env python3
"""L-128：按 SPEC.md 冻结口径生成可靠度复核的 results.json 与 RESULTS.md。"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd
from scipy.stats import binom, norm

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RESEARCH = ROOT / "docs/research"
EULER = 0.5772156649015329
N_A = {"us": 100, "cn": 50, "global": 40, "hk": 15}
NAMES = {
    "L-007": "宏观攻守 v2.2",
    "SPEC-RETURN13": "美股各档 × 1.3",
    "SPEC-CAP80": "美股上限 80%",
    "L-027": "十个月均线（1872–1934）",
    "L-020": "波动率目标 VT3 确认",
    "L-029": "看跌期权保护",
    "L-026": "防守倾斜 P2",
    "L-012": "49 行业动量",
    "L-037": "板块轮动 S1",
    "L-042": "风格轮动 R2",
    "L-003": "朋友 ETF 名单与择时",
    "L-004": "A 股 ETF 择时",
    "L-047": "A 股跌停潮半仓",
    "L-117": "三地分仓位 C1",
    "L-078": "谷底回补 + 管理期货 R2",
    "L-078-INCR": "L-078 R2 对 E1（回补增量）",
    "L-078-HOLD": "L-078 R2 对持有标普",
    "L-092": "ETF 动量轮动 C1",
    "L-093": "可转债双低 C1",
    "L-096": "A 股五月卖出 C1",
    "L-104": "五月卖出多市场",
    "L-098": "港股高股息 C1",
    "L-055": "管理期货卫星 C1",
    "L-043": "A 股四合一因子",
    "L-044": "美国四因子",
    "L-045": "港股四合一因子",
    "L-110": "红利低波底仓 + 影子择时",
    "L-069": "金银比 + VIX 买白银",
}
SCOPE = [
    ("L-007", "adopted", "us"), ("SPEC-RETURN13", "conditional", "us"),
    ("SPEC-CAP80", "adopted", "us"), ("L-027", "conditional", "us"),
    ("L-020", "conditional", "global"), ("L-029", "conditional", "us"),
    ("L-026", "works", "us"), ("L-012", "conditional", "us"),
    ("L-037", "works", "us"), ("L-042", "works", "global"),
    ("L-003", "conditional", "cn"), ("L-004", "conditional", "cn"),
    ("L-047", "conditional", "cn"), ("L-117", "works", "global"),
    ("L-078", "works", "us"), ("L-092", "works", "cn"),
    ("L-093", "conditional", "cn"), ("L-096", "works", "cn"),
    ("L-104", "works", "global"), ("L-098", "works", "hk"),
    ("L-055", "works", "us"), ("L-043", "pending", "cn"),
    ("L-044", "pending", "us"), ("L-045", "pending", "hk"),
    ("L-110", "pending", "cn"), ("L-069", "pending", "us"),
]
TEST_ROWS = [*SCOPE, ("L-078-INCR", "works", "us"), ("L-078-HOLD", "works", "us")]


def load(directory: str, name: str = "results.json"):
    return json.loads((RESEARCH / directory / name).read_text())


def expected_max(n: float) -> float:
    if n <= 1:
        return 0.0
    return float((1 - EULER) * norm.ppf(1 - 1 / n) + EULER * norm.ppf(1 - 1 / (n * math.e)))


def sign_z(wins: int, n: int) -> float:
    return float(norm.isf(binom.sf(wins - 1, n, 0.5)))


def stat(z: float | None, source: str, placebo_tests: int | None = None):
    return {"z": z, "source": source, "placeboTests": placebo_tests}


def l078_nw_statistics():
    ff = load("trend-1871-2026-11-26", "inputs/ff-factors.json")
    ffd = pd.DataFrame(ff["rows"], columns=["m", "mktrf", "rf"]).set_index("m")
    mkt = (ffd["mktrf"] + ffd["rf"]) / 100
    rf = ffd["rf"] / 100
    share_map = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
    realtime = load("robustness-2026-11-25", "inputs.json")["realtime"]
    tier_share = pd.Series({r["d"]: share_map[r["pageFinal"]] for r in realtime})

    workbook = openpyxl.load_workbook(ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx", read_only=True, data_only=True)
    rows, started = [], False
    for row in workbook.worksheets[0].iter_rows(values_only=True):
        if not started:
            started = bool(row) and len(row) > 1 and row[1] == "TSMOM"
            continue
        if row and hasattr(row[0], "strftime") and isinstance(row[1], (int, float)):
            rows.append((row[0].strftime("%Y-%m"), float(row[1])))
    workbook.close()
    tsmom = pd.Series(dict(rows)).sort_index().loc["1985-01":"2026-05"]
    vol60 = tsmom.rolling(60, min_periods=1).std(ddof=1).shift(1) * np.sqrt(12)
    scaled = np.minimum(3.0, 0.10 / vol60)
    mf = (rf.reindex(tsmom.index) + scaled * tsmom - 0.015 / 12).loc["1987-01":"2026-05"]

    daily = load("gsr-vix-bottom-2026-11-29", "inputs.json")["daily"]["spx"]
    px = pd.DataFrame(daily, columns=["d", "c"])
    px["m"] = px["d"].str[:7]
    log_return = np.log(px["c"]).diff()
    px["s20"] = log_return.rolling(20).std(ddof=1) * np.sqrt(252) * 100
    px["dd"] = px["c"] / px["c"].rolling(252, min_periods=1).max() - 1
    month = px.groupby("m").agg(rv=("s20", "mean"), ddmin=("dd", "min"), close=("c", "last"),
                                s20last=("s20", "last"), s20max=("s20", "max"))
    rv = month["rv"].dropna()
    prv = {}
    values = rv.to_numpy()
    for k, m in enumerate(rv.index):
        window = values[max(0, k - 119):k + 1]
        if len(window) >= 60:
            prv[m] = float((window <= values[k]).mean())
    month["prv"] = pd.Series(prv)
    month["panic"] = (month["prv"].fillna(0) >= 0.90).astype(float).rolling(6, min_periods=1).max() > 0
    month["deep"] = (month["ddmin"].fillna(0) <= -0.15).astype(float).rolling(6, min_periods=1).max() > 0
    month["fade"] = month["s20last"] <= 0.60 * month["s20max"].rolling(6, min_periods=1).max()
    month["trend"] = month["close"] >= month["close"].rolling(10).mean()
    signal = month["panic"] & month["deep"] & month["fade"] & month["trend"]
    signal_months = [m for m in month.index[signal] if "1972-01" <= m <= "2026-10"]

    def shift(m, k):
        p = pd.Period(m, "M") + k
        return f"{p.year:04d}-{p.month:02d}"

    months = [f"{p.year:04d}-{p.month:02d}" for p in pd.period_range("1987-01", "2026-05", freq="M")]
    refill_months = {shift(s, k) for s in signal_months for k in range(1, 7)}
    refill = pd.Series({t: t in refill_months and bool(month.loc[shift(t, -1), "trend"]) for t in months})
    w = pd.Series({t: tier_share[shift(t, -1)] for t in months})
    e = w.where(~refill, 1.0)
    asset_returns = pd.DataFrame({"MKT": mkt.reindex(months), "MF": mf.reindex(months), "CASH": rf.reindex(months)})

    def portfolio(weights):
        weights, returns = weights.to_numpy(), asset_returns.to_numpy()
        gross = (weights * returns).sum(1)
        drift = weights * (1 + returns) / (1 + gross)[:, None]
        turnover = np.concatenate([[0.0], np.abs(weights[1:] - drift[:-1]).sum(1)])
        return pd.Series(gross - 0.0005 * turnover, index=months)

    b = np.minimum(0.15, 1 - w)
    s = np.minimum(0.15, 1 - e)
    r2 = portfolio(pd.DataFrame({"MKT": e, "MF": s, "CASH": 1 - e - s}))
    e1 = portfolio(pd.DataFrame({"MKT": w, "MF": b, "CASH": 1 - w - b}))
    hold = mkt.reindex(months)

    def nw_t(difference):
        x = np.asarray(difference)
        centered = x - x.mean()
        n = len(x)
        long_var = (centered * centered).mean()
        for lag in range(1, 13):
            long_var += 2 * (1 - lag / 13) * (centered[lag:] * centered[:-lag]).mean()
        return float(x.mean() / math.sqrt(long_var / n))

    return {"increment": nw_t(r2 - e1), "hold": nw_t(r2 - hold)}


def statistics():
    macro = load("macro-significance-2026-11-25")
    objective = load("return-objective-2026-11-28")
    tilt = load("defensive-tilt-2026-11-26")
    trend = load("trend-1871-2026-11-26")
    option = load("option-hedge-2026-11-26")
    sector = load("sector-rotation-2026-11-26")
    style = load("style-rotation-2026-11-28")
    etf_confirm = load("etf-timing-confirm-2005-2026-11-28")
    liquidity = load("liquidity-defense-2026-11-28")
    three = load("three-market-sizing-2026-12-01")
    refill = load("strategy-optimize-r2-2026-11-30")
    rotation = load("etf-rotation-cn-2026-11-30")
    cbond = load("cbond-double-low-2026-11-30")
    calendar = load("calendar-cn-2026-11-30")
    hk = load("hk-dividend-2026-11-30")
    mf = load("managed-futures-2026-11-28")
    l078_nw = l078_nw_statistics()
    cbond_r3 = next(r for r in cbond["gates"]["C1"]["rows"] if r["id"] == "R3")
    return {
        "L-007": stat(macro["comparisons"]["static70"]["hac"]["z"], "L-010：v2.2 对恒定 70% 的 HAC z", macro["placebo"]["runs"]),
        "SPEC-RETURN13": stat(objective["us"]["monthlyDiffVsBuyhold"]["M13"]["full"]["t"], "RETURN-OBJECTIVE：M13 对持有，全样本 t"),
        "SPEC-CAP80": stat(None, "固定上限的机械缩放，无检验统计量"),
        "L-027": stat(sign_z(8, 8), "L-027 C1：8/8 段少跌的单侧符号检验", trend["candidates"]["C1"]["placebo"]["draws"]),
        "L-020": stat(sign_z(6, 9), "L-020：海外 6/9 成立的单侧符号检验"),
        "L-029": stat(sign_z(option["confirm"]["PPUT"]["wins"], option["confirm"]["PPUT"]["n"]), "L-029 PPUT：17 段中 10 胜的单侧符号检验"),
        "L-026": stat(float(norm.isf(tilt["results"]["P2"]["boot"]["p"])), "L-026 P2：12 个月分块自助原始 p=0.0054", 10000),
        "L-012": stat(4.6, "L-012：1927 年以来超额年化 6.0%，t=4.6"),
        "L-037": stat(float(norm.isf(sector["main"]["S1"]["placebo"]["pUpper"])), "L-037 S1 对等权：循环平移原始 p=0.000873", sector["main"]["S1"]["placebo"]["shifts"]),
        "L-042": stat(float(norm.isf(style["candidates"]["R2"]["p"])), "L-042 R2：除美国发达市场时机检验原始 p=0.02210", style["markets"]["dxus"]["months"] - 24 + 1),
        "L-003": stat(None, "79 只 ETF 没有可对应的单一全样本统计量"),
        "L-004": stat(float(norm.isf(etf_confirm["main"]["placebo"]["pC"])), "同规则 L-056：2005–2010 时机检验 p=0.000824（不是 2011–2026 的独立 p）", etf_confirm["main"]["placebo"]["nShifts"]),
        "L-047": stat(float(norm.isf(liquidity["candidates"]["C1"]["p"])), "L-047 C1：循环平移原始 p=0.07065（不是 Holm p）", liquidity["candidates"]["C1"]["placebo_K"]),
        "L-117": stat(float(norm.isf(three["candidates"]["C1"]["R3"]["p"])), "L-117 C1：同步循环平移原始 p=0.02817", three["candidates"]["C1"]["R3"]["K"]),
        "L-078": stat(float(norm.isf(refill["gates"]["R2"]["placebo"]["p"])), "L-078 R2：信号平移原始 p=0.002193；静态管理期货部分未被平移", refill["gates"]["R2"]["placebo"]["shifts"]),
        "L-078-INCR": stat(round(l078_nw["increment"], 2), "L-128 从冻结原始输入正式重算：R2−E1 月差，Newey–West(12) t，按两位小数折减"),
        "L-078-HOLD": stat(round(l078_nw["hold"], 2), "L-128 从冻结原始输入正式重算：R2−持有标普月差，Newey–West(12) t，按两位小数折减"),
        "L-092": stat(float(norm.isf(rotation["C1"]["gates"]["R3"]["p"])), "L-092 C1：持仓循环平移原始 p=0.000203", rotation["C1"]["gates"]["R3"]["K"]),
        "L-093": stat(float(norm.isf(cbond_r3["p"])), "L-093 C1：同池随机 20 只原始 p=0.001998", 1000),
        "L-096": stat(calendar["seasonality"]["H00300"]["main"]["t"], "L-096 C1：沪深 300 冬夏月均差 t=1.461", 924),
        "L-104": stat(2.21, "L-104：20 市场等权冬夏月均差 t=2.21", 924),
        "L-098": stat(float(norm.isf(hk["candidates"]["C1"]["R3"]["p"])), "L-098 C1：平稳块自助原始 p=0.004300", hk["candidates"]["C1"]["R3"]["B"]),
        "L-055": stat(mf["C1"]["nw"]["t"], "L-055 C1 对 M13：Newey–West t=4.522"),
        "L-043": stat(3.19, "因子实验室验证区：cn_multi4 等权月超额 t=3.19；锁箱未判"),
        "L-044": stat(5.2, "因子实验室 R9：四因子等权全样本 α 的 t=5.2；锁箱未判"),
        "L-045": stat(2.90, "因子实验室验证区：hk_vqs52 等权月超额 t=2.90；锁箱未判"),
        "L-110": stat(None, "前推项；历史由多轮挑选得出，没有预注册检验统计量"),
        "L-069": stat(sign_z(7, 12), "L-069：历史 12 笔中 7 胜的单侧符号检验；事后选定"),
    }


def nav_returns(nav: list[float]) -> np.ndarray:
    a = np.asarray(nav, dtype=float)
    return np.diff(np.concatenate([[1.0], a])) / np.concatenate([[1.0], a[:-1]])


def paired_nav_returns(rows: list[list]) -> dict[str, float]:
    out = {}
    previous = 1.0
    for date, value in rows:
        out[date[:7]] = float(value) / previous - 1
        previous = float(value)
    return out


def monthly_series():
    sector = load("sector-rotation-2026-11-26")["series"]
    sector_months = sector["months"]
    rotation = load("etf-rotation-cn-2026-11-30")
    rotation_months = rotation["curves"]["dates"]
    rotation_c1 = dict(zip(rotation_months, nav_returns(rotation["curves"]["C1"])))
    rotation_h = dict(zip(rotation_months, nav_returns(rotation["curves"]["H"])))
    cbond = load("cbond-double-low-2026-11-30")["navMonthly"]
    three = load("three-market-sizing-2026-12-01")
    return {
        "L-037": {
            "candidate": dict(zip(sector_months, sector["S1"])),
            "benchmark": dict(zip(sector_months, sector["EW"])),
            "benchmarkName": "11 板块等权",
        },
        "L-092": {"candidate": rotation_c1, "benchmark": rotation_h, "benchmarkName": "沪深 300 全收益"},
        "L-093": {
            "candidate": paired_nav_returns(cbond["C1"]),
            "benchmark": paired_nav_returns(cbond["H"]),
            "benchmarkName": "中证转债",
        },
        "L-117": {
            "candidate": three["candidates"]["C1"]["returns"],
            "benchmark": three["B_returns"],
            "benchmarkName": "三地固定 43/36/21",
        },
    }


def aligned(series, keys):
    months = sorted(set.intersection(*(set(series[k][field]) for k in keys for field in ("candidate", "benchmark"))))
    candidate = {k: np.array([series[k]["candidate"][m] for m in months]) for k in keys}
    benchmark = {k: np.array([series[k]["benchmark"][m] for m in months]) for k in keys}
    return months, candidate, benchmark


def correlation_matrix(excess: dict[str, np.ndarray], keys):
    return np.atleast_2d(np.corrcoef(np.column_stack([excess[k] for k in keys]), rowvar=False))


def nyholt_n(corr: np.ndarray) -> float:
    m = len(corr)
    if m == 1:
        return 1.0
    eig = np.linalg.eigvalsh(corr)
    value = 1 + (m - 1) * (1 - np.var(eig, ddof=1) / m)
    return float(np.clip(value, 1, m))


def enb(corr: np.ndarray) -> float:
    eig = np.clip(np.linalg.eigvalsh(corr), 0, None)
    p = eig / eig.sum()
    return float(np.exp(-np.sum(p[p > 0] * np.log(p[p > 0]))))


def mdd(returns: np.ndarray) -> float:
    nav = np.concatenate([[1.0], np.cumprod(1 + returns)])
    return float(np.min(nav / np.maximum.accumulate(nav) - 1))


def cagr(returns: np.ndarray) -> float:
    return float(np.prod(1 + returns) ** (12 / len(returns)) - 1)


def crisis_segments(benchmark: np.ndarray):
    nav = np.concatenate([[1.0], np.cumprod(1 + benchmark)])
    episodes, peak, trough = [], 0, 0
    for i in range(1, len(nav)):
        if nav[i] >= nav[peak]:
            if trough > peak and nav[trough] / nav[peak] - 1 <= -0.20:
                episodes.append((peak, trough, float(nav[trough] / nav[peak] - 1)))
            peak = trough = i
        elif trough <= peak or nav[i] < nav[trough]:
            trough = i
    if trough > peak and nav[trough] / nav[peak] - 1 <= -0.20:
        episodes.append((peak, trough, float(nav[trough] / nav[peak] - 1)))
    return episodes


def drop_best_crisis(candidate: np.ndarray, benchmark: np.ndarray, months: list[str]):
    episodes = crisis_segments(benchmark)
    if not episodes:
        return None
    contributions = [float(np.log1p(candidate[p:t]).sum() - np.log1p(benchmark[p:t]).sum()) for p, t, _ in episodes]
    p, t, depth = episodes[int(np.argmax(contributions))]
    keep = np.ones(len(candidate), dtype=bool)
    keep[p:t] = False
    return {
        "removed": {"peak": months[p - 1] if p else "起点", "trough": months[t - 1], "benchmarkDrawdown": depth,
                    "returnMonths": [months[p], months[t - 1]]},
        "annualDiffPp": (cagr(candidate[keep]) - cagr(benchmark[keep])) * 100,
        "mddDiffPp": (mdd(candidate[keep]) - mdd(benchmark[keep])) * 100,
        "candidateAnnualAfter": cagr(candidate[keep]),
        "benchmarkAnnualAfter": cagr(benchmark[keep]),
        "candidateMddAfter": mdd(candidate[keep]),
        "benchmarkMddAfter": mdd(benchmark[keep]),
        "method": "从 results.json 逐月总收益按 L-104 R4 重算",
    }


def empty_crisis(note: str):
    return {"status": "未计算", "note": note, "removed": None, "annualDiffPp": None, "mddDiffPp": None}


def build_crisis_exclusion(series):
    out = {}
    notes = {
        "L-007": "宏观显著性 results.json 只有汇总，未保存逐月策略与基准序列。",
        "SPEC-RETURN13": "RETURN-OBJECTIVE results.json 只有分段汇总。",
        "SPEC-CAP80": "cap-table 只有不同上限的汇总，未保存逐月序列。",
        "L-027": "原研究给出 Lm29，但不是本表要求的年化差与回撤差；不用比率冒充。",
        "L-020": "海外确认 results.json 只有逐指数汇总。",
        "L-029": "原有留一法是 17 次急跌事件损失比，不是基准 ≥20% 月度危机段。",
        "L-026": "防守倾斜 results.json 只有事件与汇总，无逐月序列。",
        "L-012": "原研究只有 t 与分段汇总，无可重算的逐月序列。",
        "L-042": "风格轮动 results.json 只有汇总；不在本审计另读锁箱输入。",
        "L-003": "79 只 ETF 的结果没有统一逐月策略序列。",
        "L-004": "15 指数结果只有逐指数汇总；不把 15 个不同基准混成一条序列。",
        "L-047": "原研究按日危机段，results.json 无逐月策略与基准序列。",
        "L-078": "AQR 条款下 results.json 不保存月度序列；原 G6 删最好回补段，不是本表口径。",
        "L-096": "原研究直接给出删去 2007-10-16 至 2008-11-04 后回撤差；年化差未列出。",
        "L-104": "原研究直接给出删去 2007-10 至 2009-02 后回撤差；年化差未列出，输入未入库。",
        "L-098": "原 R4 删除最好年份，不是本表危机段；results.json 无逐月序列。",
        "L-055": "原危机留一法只给损失比范围，未给删段后的年化差与回撤差。",
        "L-043": "锁箱待判，范围内 results.json 无可用逐月组合与基准序列。",
        "L-044": "尚未预注册与解封，范围内 results.json 无可用逐月组合与基准序列。",
        "L-045": "锁箱待判，范围内 results.json 无可用逐月组合与基准序列。",
        "L-110": "前推项；历史为事后挑选，results.json 无逐月序列。",
        "L-069": "只有 12 个事件窗口，没有连续月度基准危机段。",
    }
    for item, _, _ in SCOPE:
        out[item] = empty_crisis(notes[item]) if item in notes else None
    out["L-093"] = empty_crisis("navMonthly 的中证转债月末回撤只有约 17.47%，未达到 20%；原研究 −21.85% 是日度口径，不能混用。")
    for item in ("L-037", "L-092", "L-117"):
        months, candidates, benchmarks = aligned(series, [item])
        computed = drop_best_crisis(candidates[item], benchmarks[item], months)
        out[item] = {"status": "已计算", **computed} if computed else empty_crisis("逐月基准没有 ≥20% 回撤段。")
    calendar = load("calendar-cn-2026-11-30")["C1"]["gates"]["R4"]["value"]
    out["L-096"].update({"removed": {"peak": calendar["removed"][0], "trough": calendar["removed"][1]},
                         "mddDiffPp": calendar["mdd_diff"] * 100, "method": "直接引用 L-096 R4"})
    intl = load("sell-in-may-intl-2026-11-30")["C1"]["r4"]
    out["L-104"].update({"removed": {"peak": intl["dropped"]["peak"], "trough": intl["dropped"]["trough"]},
                         "mddDiffPp": intl["mdd_diff"], "method": "直接引用 L-104 R4"})
    return out


def build_independent_bets(series):
    keys = ["L-037", "L-092", "L-117"]
    months, candidates, benchmarks = aligned(series, keys)
    excess = {k: candidates[k] - benchmarks[k] for k in keys}
    corr = correlation_matrix(excess, keys)
    crisis = []
    windows = [("2008", "2007-11", "2009-02"), ("2020", "2020-02", "2020-03"), ("2022", "2022-01", "2022-09")]
    for name, start, end in windows:
        idx = [i for i, m in enumerate(months) if start <= m <= end]
        row = {"period": name, "from": start, "to": end, "months": len(idx), "coverage": keys}
        for k in keys:
            row[k] = {"cumulativeReturn": float(np.prod(1 + candidates[k][idx]) - 1), "mdd": mdd(candidates[k][idx])}
        combined = np.mean(np.column_stack([candidates[k][idx] for k in keys]), axis=1)
        row["combined"] = {"cumulativeReturn": float(np.prod(1 + combined) - 1), "mdd": mdd(combined)}
        crisis.append(row)
    return {
        "included": keys,
        "excluded": [item for item, verdict, _ in SCOPE if verdict in ("adopted", "works") and item not in keys],
        "commonWindow": [months[0], months[-1]],
        "months": len(months),
        "benchmark": {"L-037": "11 板块等权", "L-092": "沪深 300 全收益", "L-117": "三地固定 43/36/21"},
        "correlation": corr.tolist(),
        "eigenvalues": np.linalg.eigvalsh(corr).tolist(),
        "enb": enb(corr),
        "crisis": crisis,
        "l061Reference": {"window": "1991-11 至 2026-05", "modules": 7, "enb": 6.27,
                          "note": "旧口径含 v2.2、板块、防守、风格、管理期货、国债、黄金；不是本次 12 项的全覆盖结果。"},
    }


def fmt(value, digits=3):
    if value is None:
        return "未纳入"
    return f"{value:.{digits}f}"


def pct(value):
    return "未计算" if value is None else f"{value * 100:.2f}%"


def pp(value):
    return "未计算" if value is None else f"{value:+.2f}"


def render(result):
    lines = [
        "# L-128 可靠度复核结果",
        "",
        "**性质：审计 / 描述，不设门槛、不改结论。** SPEC 冻结于 `127a6947b`。复核 21 个 adopted / works / conditional 条目及指定的 5 个 pending 条目；`verdict` 均不变。「高 / 中 / 低」只是 SPEC 要求的复核注记，综合多重检验、独立性、危机集中度、近期与锁箱证据，不是新的研究等级。",
        "",
        "## 方法与假设",
        "",
        "- DSR 近似 = `Φ(z − E[max N])`，`E[max N] = (1−γ)Φ⁻¹(1−1/N) + γΦ⁻¹(1−1/(Ne))`，N=1 时为 0。t 直接作 z；p 与符号检验换成单侧 z。Harvey–Liu–Zhu 列严格按 z>3；Holm 5% 列用方法 A 的第一步 `N·p≤0.05` 作统一描述，不替代原研究各自 Holm 判定。",
        "- 方法 A：美股 100、A 股 50、跨市场 40、港股 15。方法 B：仅取各研究 `results.json` 实际保存的逐月超额；Nyholt 有效试验数 `1+(M−1)(1−Var(λ)/M)`，截到 `[1,M]`。任一市场参与估计的序列少于 5 条时，N(B) 与 DSR(B) 一律写「样本不足，不报」；少量且只含通过项的相关性不能代表该市场全部试验。",
        "- ENB = 相关矩阵特征值归一化后的熵指数。危机合并例只含三条有完整逐月总收益的 adopted / works 项，逐月等权；不是可交易组合回测。危机剔除复刻 L-104 R4：基准净值自峰值回撤 ≥20%，以 log 财富差最大者为防守贡献最大段，删段后重算 CAGR 差与 MDD 差；正数表示候选更好 / 回撤更浅。",
        "- `results.json` 中 L-092、L-093 的月净值经过原研究四舍五入，重算结果为近似值；L-037、L-117 为所存收益序列。没有序列或原检验口径不同的项保留「未计算」。",
        "",
        "## 表 1：多重检验折扣",
        "",
        "| 条目 | 统计量来源 | z | N(A) | DSR(A) | N(B) | DSR(B) | t>3 | Holm 5%(A) | 安慰剂最小 p |",
        "|---|---|---:|---:|---:|---:|---:|---|---|---:|",
    ]
    for row in result["multipleTesting"]:
        lines.append(f"| {row['id']} {NAMES[row['id']]} | {row['source']} | {fmt(row['z'], 2) if row['z'] is not None else '—'} | {row['N_A']} | {fmt(row['DSR_A']) if row['DSR_A'] is not None else '未计算'} | {row['methodBStatus']} | {row['methodBStatus']} | {'是' if row['HLZ'] is True else '否' if row['HLZ'] is False else '—'} | {'是' if row['Holm_A_5pct'] is True else '否' if row['Holm_A_5pct'] is False else '—'} | {fmt(row['placeboMinP'], 6) if row['placeboMinP'] is not None else '—'} |")
    lines += [
        "",
        "方法 B 实际覆盖：美股仅 L-037 一条；A 股 L-092、L-093 两条；跨市场仅 L-117 一条；港股无可用序列。全部少于 5 条，因此所有 N(B) / DSR(B) 均为「样本不足，不报」。L-004 的 z 来自同规则 L-056 的另一时段，只作同规则证据，不冒充 L-004 主窗口的独立 p。L-078 另列两条正式重算的 NW 增量：R2−E1 只衡量回补，R2−持有标普对应「跑赢大盘」目标。",
        "",
        "### 方法 B 相关矩阵（仅诊断）",
        "",
        f"A 股共同窗口 {result['methodB']['groups']['cn']['window'][0]} 至 {result['methodB']['groups']['cn']['window'][1]}，L-092 与 L-093 超额相关 {result['methodB']['groups']['cn']['correlation'][0][1]:+.3f}；只有 2 条且均经筛选，不能据此估计市场试验数。",
        "",
        "## 表 2：真正独立的赌注",
        "",
        f"可得的 adopted / works 月度超额只有 L-037、L-092、L-117；共同窗口 {result['independentBets']['commonWindow'][0]} 至 {result['independentBets']['commonWindow'][1]}（{result['independentBets']['months']} 个月），ENB = **{result['independentBets']['enb']:.3f} / 3**。未纳入：{', '.join(result['independentBets']['excluded'])}。L-061 旧七模块口径 ENB 6.27 / 7 仅作参照，不能与本次三样本混为一谈。",
        "",
        "| 超额相关 | L-037 | L-092 | L-117 |",
        "|---|---:|---:|---:|",
    ]
    for i, item in enumerate(result["independentBets"]["included"]):
        lines.append(f"| {item} | " + " | ".join(f"{v:+.3f}" for v in result["independentBets"]["correlation"][i]) + " |")
    lines += [
        "",
        "下表为三条策略总收益及逐月等权合并例；段首净值记 1，同时列累计收益与段内最大回撤。",
        "",
        "| 时段 | L-037 累计 / MDD | L-092 累计 / MDD | L-117 累计 / MDD | 合并累计 / MDD |",
        "|---|---:|---:|---:|---:|",
    ]
    for row in result["independentBets"]["crisis"]:
        lines.append(f"| {row['period']}（{row['from']} 至 {row['to']}） | " + " | ".join(
            f"{pct(row[k]['cumulativeReturn'])} / {pct(row[k]['mdd'])}" for k in ["L-037", "L-092", "L-117", "combined"]) + " |")
    lines += [
        "",
        "## 表 3：去掉单次危机",
        "",
        "年化差、回撤差单位均为百分点；「未计算」表示原研究没有该口径数字且 `results.json` 无可重算序列。",
        "",
        "| 条目 | 删除段 | 年化差 | 回撤差 | 依据 / 未计算原因 |",
        "|---|---|---:|---:|---|",
    ]
    for item, _, _ in SCOPE:
        row = result["crisisExclusion"][item]
        removed = row.get("removed")
        period = f"{removed['peak']} → {removed['trough']}" if removed else "—"
        lines.append(f"| {item} {NAMES[item]} | {period} | {pp(row.get('annualDiffPp'))} | {pp(row.get('mddDiffPp'))} | {row.get('method') or row.get('note')} |")
    lines += [
        "",
        "## 表 4：日度回撤对照 25%",
        "",
        "| 项目 | 日度最大回撤 | 是否不超过 25% | 来源 / 限制 |",
        "|---|---:|---|---|",
    ]
    for row in result["dailyDrawdown"]:
        lines.append(f"| {row['id']} {row['name']} | {pct(row['dailyMdd'])} | {'是' if row['within25'] is True else '否' if row['within25'] is False else '未计算'} | {row['source']} |")
    lines += [
        "",
        "v2.2 与 80% 上限都超过 25%；70% 上限在原表为 −23.91%，只作既有敏感性参照，不是本次新增选择。L-078 R2 月末 MDD −20.55% 不能替代日度值。",
        "",
        "## 复核注记汇总",
        "",
        "| 条目 | 注记 | 关键数字 |",
        "|---|---|---|",
    ]
    for item, _, _ in SCOPE:
        note = result["annotations"][item]
        lines.append(f"| {item} {NAMES[item]} | {note['rating']} | {note['keyNumber']} |")
    lines += [
        "",
        "## 未纳入与偏离",
        "",
        "无参数、门槛、区域或结论调整。方法 B 各市场均少于 5 条序列，按复核决定不报 N(B) / DSR(B)，这是对 SPEC 方法 B 的披露性偏离；ENB 与危机剔除的未纳入项已逐行列出。表 4 直接引用 L-020 cap-table，未重算日度序列；L-078 R2 日度回撤因缺少管理期货日度序列记「未计算」。没有新建数据源，没有读取 factorlab 锁箱，没有改 SPEC。",
        "",
        "复现：`research-py/.venv/bin/python -I docs/research/reliability-audit-2026-12-05/run.py`。",
        "",
    ]
    return "\n".join(lines)


def main():
    stats = statistics()
    series = monthly_series()
    groups = {}
    method_b_members = {"us": ["L-037"], "cn": ["L-092", "L-093"], "global": ["L-117"], "hk": []}
    for market, keys in method_b_members.items():
        if not keys:
            groups[market] = {"included": [], "N": None, "degenerate": True, "status": "样本不足，不报"}
            continue
        months, candidates, benchmarks = aligned(series, keys)
        excess = {k: candidates[k] - benchmarks[k] for k in keys}
        corr = correlation_matrix(excess, keys)
        enough = len(keys) >= 5
        groups[market] = {"included": keys, "N": nyholt_n(corr) if enough else None,
                          "diagnosticNyholtN": nyholt_n(corr), "degenerate": not enough,
                          "status": None if enough else f"样本不足，不报（只有 {len(keys)} 条序列）",
                          "window": [months[0], months[-1]], "months": len(months), "correlation": corr.tolist()}
    rows = []
    for item, verdict, market in TEST_ROWS:
        s = stats[item]
        z = s["z"]
        n_a = N_A[market]
        n_b = groups[market]["N"] if item in groups[market]["included"] else None
        p = float(norm.sf(z)) if z is not None else None
        rows.append({
            "id": item, "verdictAtAudit": verdict, "market": market, **s,
            "pOneSided": p, "N_A": n_a,
            "expectedMax_A": expected_max(n_a) if z is not None else None,
            "DSR_A": float(norm.cdf(z - expected_max(n_a))) if z is not None else None,
            "N_B": n_b, "methodBStatus": "样本不足，不报",
            "expectedMax_B": expected_max(n_b) if z is not None and n_b is not None else None,
            "DSR_B": float(norm.cdf(z - expected_max(n_b))) if z is not None and n_b is not None else None,
            "HLZ": z > 3 if z is not None else None,
            "Holm_A_5pct": p * n_a <= 0.05 if p is not None else None,
            "placeboMinP": 1 / s["placeboTests"] if s["placeboTests"] else None,
        })
    cap = load("vol-target-confirm-2026-11-25", "cap-table.json")["1973–2026"]
    daily = [
        {"id": "L-007", "name": "v2.2", "dailyMdd": cap["1"]["dailyMaxDd"], "within25": cap["1"]["dailyMaxDd"] >= -0.25,
         "source": "直接引用 L-020 cap-table.json（未重算），1973–2026，按日净值。"},
        {"id": "SPEC-CAP80", "name": "美股上限 80%", "dailyMdd": cap["0.8"]["dailyMaxDd"], "within25": cap["0.8"]["dailyMaxDd"] >= -0.25,
         "source": "直接引用 L-020 cap-table.json（未重算），同一日度输入与成交口径。"},
        {"id": "L-078", "name": "R2", "dailyMdd": None, "within25": None,
         "source": "未计算：R2 含 AQR 管理期货月收益，仓库无该腿日度序列；月末 MDD −20.55% 不作替代。"},
    ]
    annotations = {
        "L-007": {"rating": "低", "keyNumber": f"DSR(A) {rows[0]['DSR_A']:.3f}；日度最大回撤 {cap['1']['dailyMaxDd'] * 100:.2f}%，仍深于 25%。"},
        "SPEC-RETURN13": {"rating": "低", "keyNumber": f"全样本对持有 t {stats['SPEC-RETURN13']['z']:.2f}，DSR(A) {next(r for r in rows if r['id'] == 'SPEC-RETURN13')['DSR_A']:.3f}。"},
        "SPEC-CAP80": {"rating": "高", "keyNumber": f"按日最大回撤由 {cap['1']['dailyMaxDd'] * 100:.2f}% 降至 {cap['0.8']['dailyMaxDd'] * 100:.2f}%；降回撤是缩小仓位的机械结果、各段历史都成立，但不声称超额（年化少约 1 个百分点），且 {cap['0.8']['dailyMaxDd'] * 100:.2f}% 仍超过可承受的 25%。"},
        "L-027": {"rating": "低", "keyNumber": f"8/8 少跌对应 DSR(A) {next(r for r in rows if r['id'] == 'L-027')['DSR_A']:.3f}；原安慰剂 Holm p 0.153。"},
        "L-020": {"rating": "低", "keyNumber": f"海外 6/9 的符号检验 DSR(A) {next(r for r in rows if r['id'] == 'L-020')['DSR_A']:.3f}。"},
        "L-029": {"rating": "低", "keyNumber": f"10/17 的符号检验 DSR(A) {next(r for r in rows if r['id'] == 'L-029')['DSR_A']:.3f}；逐事件留一损失比 0.747–0.811。"},
        "L-026": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-026')['DSR_A']:.3f}；2015 年起夏普 0.71 对 0.77。"},
        "L-012": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-012')['DSR_A']:.3f}；2000 年后 t 1.6。"},
        "L-037": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-037')['DSR_A']:.3f}；近期体检已失效。"},
        "L-042": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-042')['DSR_A']:.3f}；锁箱 35 个月 R2 达确认门槛。"},
        "L-003": {"rating": "中", "keyNumber": "无单一可折减统计量；L-095 复权更正后四条结论不变。"},
        "L-004": {"rating": "中", "keyNumber": f"同规则 L-056 p 0.000824 对应 DSR(A) {next(r for r in rows if r['id'] == 'L-004')['DSR_A']:.3f}；2015 年起 15/15 回撤更浅。"},
        "L-047": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-047')['DSR_A']:.3f}；原时机 p 0.0707、Holm 0.141。"},
        "L-117": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-117')['DSR_A']:.3f}；去掉 2008 段后回撤只浅 2.91 个百分点。"},
        "L-078": {"rating": "低", "keyNumber": f"信号时机检验 DSR(A) {next(r for r in rows if r['id'] == 'L-078')['DSR_A']:.2f}（只检验回补时机，不含管理期货部分）；回补增量 NW t {stats['L-078-INCR']['z']:.2f} → DSR(A) {next(r for r in rows if r['id'] == 'L-078-INCR')['DSR_A']:.2f}；R2 对持有标普的月度超额 NW t {stats['L-078-HOLD']['z']:.2f} → DSR(A) {next(r for r in rows if r['id'] == 'L-078-HOLD')['DSR_A']:.2f}，跑赢大盘统计上不成立。好处集中在 2000–02、2008 两段；月末回撤 −20.55%，日度未计算。"},
        "L-092": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-092')['DSR_A']:.3f}；但原池在 5,985 种中第 1，换池不成立。"},
        "L-093": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-093')['DSR_A']:.3f}；前半段回撤深 8.42 个百分点，R1 未过。"},
        "L-096": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-096')['DSR_A']:.3f}；去掉 2008 段后回撤仍浅 12.76 个百分点。"},
        "L-104": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-104')['DSR_A']:.3f}；C2 为 19/20，去掉最好危机后 C1 回撤仍浅 6.30 个百分点。"},
        "L-098": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-098')['DSR_A']:.3f}；3110 前半段每年只多 0.09 个百分点。"},
        "L-055": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-055')['DSR_A']:.3f}；2010 年后增量 0.34 个百分点 / 年。"},
        "L-043": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-043')['DSR_A']:.3f}；锁箱未判，成分事后挑选。"},
        "L-044": {"rating": "中", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-044')['DSR_A']:.3f}；锁箱未判。"},
        "L-045": {"rating": "低", "keyNumber": f"DSR(A) {next(r for r in rows if r['id'] == 'L-045')['DSR_A']:.3f}；缺退市股且锁箱未判。"},
        "L-110": {"rating": "低", "keyNumber": "无统计量；2014–2020 上半年年化低 2.8 个百分点，历史来自多轮挑选。"},
        "L-069": {"rating": "低", "keyNumber": f"12 笔 7 胜对应 DSR(A) {next(r for r in rows if r['id'] == 'L-069')['DSR_A']:.3f}；去掉最好一笔仍多 1.09 个百分点，但属事后选定。"},
    }
    result = {
        "study": "L-128", "spec": "docs/research/reliability-audit-2026-12-05/SPEC.md",
        "frozenCommit": "127a6947b4eb14ef2b2a0296aac7f0ae9287e122", "nature": "审计 / 描述；不改 verdict",
        "scope": [{"id": item, "verdict": verdict, "market": market} for item, verdict, market in SCOPE],
        "method": {"DSR": "Φ(z − E[max N])；独立标准正态近似", "N_A": N_A,
                   "N_B": "少于 5 条序列时报「样本不足，不报」；诊断相关仍保留", "crisis": "L-104 R4", "ENB": "Meucci 特征值熵"},
        "multipleTesting": rows, "methodB": {"groups": groups},
        "independentBets": build_independent_bets(series),
        "crisisExclusion": build_crisis_exclusion(series), "dailyDrawdown": daily,
        "annotations": annotations,
        "notComputed": {"methodB": [r["id"] for r in rows if r["N_B"] is None],
                        "dailyDrawdown": ["L-078"], "crisisExclusion": []},
    }
    result["notComputed"]["crisisExclusion"] = [item for item, _, _ in SCOPE if result["crisisExclusion"][item]["annualDiffPp"] is None or result["crisisExclusion"][item]["mddDiffPp"] is None]
    (HERE / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    (HERE / "RESULTS.md").write_text(render(result))
    print(json.dumps({"scope": len(SCOPE), "testingRows": len(rows), "methodB": {k: v["status"] for k, v in groups.items()},
                      "ENB": result["independentBets"]["enb"],
                      "dailyMdd": {r["id"]: r["dailyMdd"] for r in daily}}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
