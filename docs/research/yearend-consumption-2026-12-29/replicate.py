"""美国上年四季度消费增速处于历史高位时，次年 7 月起一年改持现金：第二份独立计算。用法 python replicate.py <inputs 目录> <输出 json>

照 PLAN.md 从头再写一遍，只读输入目录，只用标准库、numpy、pandas、scipy；
不导入 labkit，也不看主实现——否则同一个错会出现两次。
输出的名字与 results.json 相同（小数，不是百分数）。在输出 json 旁边另写 nav.csv（date, nav）。

对规则的解释：
- 成交金额 = 股票比例变化的绝对值；费用在换仓日收益之后按 (1 - 费率 × 变化) 乘到净值上。
- 循环平移以「年」为单位平移 1967–2026 的决定序列，费用按平移后的序列重算。
- 贡献最大的离场 = 单独改成持股后「年化差 − 回撤加深」最低的那一年；并列取最早。
- 最新版本 = 两个文件里最右边有数据的版本列；revised 的年化差与回撤加深仍对基准。
"""

import io
import json
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

FEE = 0.001
FIRST_YEAR, LAST_YEAR = 1967, 2026
END_DATE = pd.Timestamp("2026-10-30")


def load_market(path: Path) -> pd.DataFrame:
    with zipfile.ZipFile(path) as archive:
        text = archive.read(archive.namelist()[0]).decode("latin1")
    rows = [line for line in text.splitlines() if re.match(r"\s*\d{8}\s*,", line)]
    frame = pd.read_csv(io.StringIO("\n".join(rows)), header=None,
                        names=["date", "mktrf", "smb", "hml", "rf"], skipinitialspace=True)
    frame["date"] = pd.to_datetime(frame["date"].astype(str), format="%Y%m%d")
    frame = frame.set_index("date").sort_index()
    if (frame[["mktrf", "rf"]] <= -99).any().any():
        raise ValueError("market data has missing-value codes")
    return pd.DataFrame({"mkt": (frame["mktrf"] + frame["rf"]) / 100, "rf": frame["rf"] / 100}).loc[:END_DATE]


def load_vintages(path: Path, prefix: str) -> pd.DataFrame:
    frame = pd.read_excel(path, sheet_name=prefix).set_index("DATE")
    return frame.apply(pd.to_numeric, errors="coerce")


def vintage_year(name: str) -> tuple[int, int]:
    match = re.fullmatch(r"[A-Z]+(\d\d)Q([1-4])", name)
    year = int(match.group(1))
    return (1900 if year >= 65 else 2000) + year, int(match.group(2))


def decide(nondurables: pd.Series, services: pd.Series, year: int) -> float:
    """第 year 年 6 月末的股票比例。"""
    total = (nondurables + services).dropna()
    growth = {}
    for y in range(1947, year):
        q3, q4 = f"{y}:Q3", f"{y}:Q4"
        if q3 in total.index and q4 in total.index:
            growth[y] = total[q4] / total[q3] - 1
    history = [g for y, g in growth.items() if y <= year - 2]
    if year - 1 not in growth or len(history) < 19:
        return 1.0
    return 0.0 if growth[year - 1] > np.percentile(history, 75) else 1.0


def trade_days(dates: pd.DatetimeIndex, month: int) -> dict[int, int]:
    """每年该月第一个交易日的位置。"""
    out = {}
    for year in range(FIRST_YEAR, LAST_YEAR + 1):
        position = dates.searchsorted(pd.Timestamp(year, month, 1))
        out[year] = int(position)
    return out


def simulate(market: pd.DataFrame, targets: dict[int, float], trades: dict[int, int],
             initial: float, fee: float) -> tuple[np.ndarray, np.ndarray]:
    """首日按 initial 建仓（不计费），之后在 trades 给出的日子收盘调到 targets；仓位随价格漂移。"""
    mkt = market["mkt"].to_numpy()
    rf = market["rf"].to_numpy()
    by_day = {position: targets[year] for year, position in trades.items() if position > 0}
    nav = np.empty(len(market))
    weight_after = np.empty(len(market))
    nav[0], weight = 1.0, initial
    weight_after[0] = weight
    for i in range(1, len(market)):
        stock = weight * (1 + mkt[i])
        cash = (1 - weight) * (1 + rf[i])
        value = nav[i - 1] * (stock + cash)
        weight = stock / (stock + cash)
        if i in by_day:
            value *= 1 - fee * abs(by_day[i] - weight)
            weight = by_day[i]
        nav[i] = value
        weight_after[i] = weight
    return nav, weight_after


def cagr(nav: np.ndarray, dates: pd.DatetimeIndex) -> float:
    days = (dates[-1] - dates[0]).days
    return float((nav[-1] / nav[0]) ** (365.25 / days) - 1)


def maxdd(nav: np.ndarray) -> float:
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def stats(nav: np.ndarray, market: pd.DataFrame) -> dict[str, float]:
    returns = nav[1:] / nav[:-1] - 1
    excess = returns - market["rf"].to_numpy()[1:]
    return {
        "cagr": cagr(nav, market.index),
        "maxdd": maxdd(nav),
        "vol": float(np.std(returns, ddof=1) * np.sqrt(252)),
        "sharpe": float(excess.mean() / np.std(excess, ddof=1) * np.sqrt(252)),
    }


def gaps(nav: np.ndarray, bench: np.ndarray, dates: pd.DatetimeIndex) -> tuple[float, float]:
    return (100 * (cagr(nav, dates) - cagr(bench, dates)),
            100 * (abs(maxdd(nav)) - abs(maxdd(bench))))


def main(inputs: Path, out: Path) -> None:
    full = load_market(inputs / "ff_daily.zip")
    start = full.index.searchsorted(pd.Timestamp(FIRST_YEAR, 7, 1))
    market = full.iloc[start:]
    dates = market.index

    nondurables = load_vintages(inputs / "rconnd.xlsx", "RCONND")
    services = load_vintages(inputs / "rcons.xlsx", "RCONS")

    def real_time(year: int) -> float:
        suffix = f"{year % 100:02d}Q2"
        return decide(nondurables[f"RCONND{suffix}"], services[f"RCONS{suffix}"], year)

    years = list(range(FIRST_YEAR, LAST_YEAR + 1))
    weights = {year: real_time(year) for year in years}

    july = trade_days(dates, 7)
    august = trade_days(dates, 8)

    def run(targets: dict[int, float], fee: float = FEE) -> np.ndarray:
        return simulate(market, targets, july, targets[FIRST_YEAR], fee)[0]

    bench = np.concatenate([[1.0], np.cumprod(1 + market["mkt"].to_numpy()[1:])])
    strategy, held = simulate(market, weights, july, weights[FIRST_YEAR], FEE)
    late, _ = simulate(market, weights, august, real_time(FIRST_YEAR - 1), FEE)
    costly = run(weights, 2 * FEE)

    metrics: dict[str, float] = {}
    s, b = stats(strategy, market), stats(bench, market)
    metrics.update({f"s.{k}": v for k, v in s.items()})
    metrics.update({f"b.{k}": v for k, v in b.items()})

    for suffix, nav in (("", strategy), ("@late", late), ("@cost2x", costly)):
        cagr_pp, dd_pp = gaps(nav, bench, dates)
        metrics[f"x.cagr_pp{suffix}"] = cagr_pp
        metrics[f"x.dd_worse_pp{suffix}"] = dd_pp
        metrics[f"x.sharpe{suffix}"] = stats(nav, market)["sharpe"] - b["sharpe"]

    def score(nav: np.ndarray) -> float:
        cagr_pp, dd_pp = gaps(nav, bench, dates)
        return cagr_pp - dd_pp

    actual = score(strategy)
    sequence = [weights[y] for y in years]
    shifted = [score(run(dict(zip(years, sequence[-k:] + sequence[:-k])))) for k in range(1, len(years))]
    metrics["p.shift"] = (1 + sum(v >= actual for v in shifted)) / (len(shifted) + 1)
    metrics["p.shift.n"] = len(shifted)

    exits = [y for y in years if weights[y] == 0.0]
    share = float(held.mean())
    metrics["e.exits"] = len(exits)
    metrics["e.decisions"] = len(years)
    metrics["e.stock_share"] = share

    def segment(name: str, first: int, last: int) -> None:
        cagr_pp, dd_pp = gaps(strategy[first:last], bench[first:last], dates[first:last])
        metrics[f"e.cagr_pp.{name}"] = cagr_pp
        metrics[f"e.dd_worse_pp.{name}"] = dd_pp

    segment("to2000", 0, int(dates.searchsorted(pd.Timestamp(2001, 1, 1))))
    for name, begin in (("from2001", "2001-01-01"), ("from2010h2", "2010-07-01"), ("from1976h2", "1976-07-01")):
        segment(name, int(dates.searchsorted(pd.Timestamp(begin))) - 1, len(dates))

    if exits:
        without = {y: run({**weights, y: 1.0}) for y in exits}
        best = min(exits, key=lambda y: score(without[y]))
        cagr_pp, dd_pp = gaps(without[best], bench, dates)
    else:
        best, (cagr_pp, dd_pp) = 0, gaps(strategy, bench, dates)
    metrics["e.cagr_pp.no_best_exit"] = cagr_pp
    metrics["e.dd_worse_pp.no_best_exit"] = dd_pp
    metrics["e.best_exit_year"] = best

    level, _ = simulate(market, {y: share for y in years}, july, share, FEE)
    metrics["e.level.cagr"] = cagr(level, dates)
    metrics["e.level.maxdd"] = maxdd(level)

    common = [c for c in nondurables.columns
              if nondurables[c].notna().any() and c.replace("RCONND", "RCONS") in services.columns
              and services[c.replace("RCONND", "RCONS")].notna().any()]
    latest = max(common, key=vintage_year)
    final_nd, final_sv = nondurables[latest], services[latest.replace("RCONND", "RCONS")]
    revised = {y: decide(final_nd, final_sv, y) for y in years}
    cagr_pp, dd_pp = gaps(run(revised), bench, dates)
    metrics["e.revised_changes"] = sum(revised[y] != weights[y] for y in years)
    metrics["e.cagr_pp.revised"] = cagr_pp
    metrics["e.dd_worse_pp.revised"] = dd_pp

    out.write_text(json.dumps(metrics, indent=2))
    pd.DataFrame({"date": dates.strftime("%Y-%m-%d"), "nav": strategy}).to_csv(
        out.parent / "nav.csv", index=False, float_format="%.17g")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
