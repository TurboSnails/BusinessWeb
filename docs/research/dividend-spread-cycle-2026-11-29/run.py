"""L-064 股息差大周期 + 高位择时防守。按本目录 SPEC.md 计算。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / "data-raw/erp-timing-cn/raw"
L056 = ROOT / "docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json"
L018 = ROOT / "docs/research/etf-volume-2026-11-25/inputs.json"
EXTRA = ROOT / "docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json"
OFFICIAL = HERE / "official-dividend.json"

RF = 0.015 / 252
FEE = 0.002 / 252
COST = 0.001
FAKE = {"2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"}
CRASHES = {
    "2015–2016": ("2015-06-08", "2016-01-28"),
    "2018": ("2018-01-24", "2019-01-03"),
    "2021–2024": ("2021-02-10", "2024-02-02"),
}
INPUT_PATHS = [
    RAW / "asset_H00300.json",
    RAW / "asset_000300.json",
    RAW / "asset_H00985.json",
    RAW / "em_bond_10y.json",
    RAW / "lg_pe_csi300.json",
    L056,
    L018,
    EXTRA,
    OFFICIAL,
]


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def asset(code: str) -> pd.Series:
    rows = load_json(RAW / f"asset_{code}.json")["rows"]
    series = pd.Series([float(row["close"]) for row in rows], index=pd.to_datetime([row["date"] for row in rows]))
    return series[~series.index.duplicated(keep="last")].sort_index()


PX = asset("000300")
CAL = PX.index
TR = asset("H00300").reindex(CAL)
TR985 = asset("H00985").reindex(CAL)
assert TR.notna().all() and TR985.notna().all()
POS = {date: i for i, date in enumerate(CAL)}
N = len(CAL)
DECISION = pd.Series(CAL, index=CAL).groupby(CAL.to_period("M")).max()


def table(name: str) -> pd.DataFrame:
    data = load_json(RAW / name)
    return pd.DataFrame(data["rows"], columns=data["columns"])


def ratio_close_000922() -> pd.Series:
    clean = load_json(L056)["series"]["000922"]
    middle = load_json(L018)["timing"]["000922"]["rows"]
    tail = load_json(EXTRA)["tail"]["series"]["000922"]
    rows = list(clean)
    rows += [[date, close] for date, close, *_ in middle if "2010-12-31" < date <= "2026-11-25" and date not in FAKE]
    rows += [[date, close] for date, close in tail if date > "2026-11-25"]
    series = pd.Series([float(row[1]) for row in rows], index=pd.to_datetime([row[0] for row in rows]))
    series = series[~series.index.duplicated(keep="last")].sort_index().reindex(CAL)
    assert series.notna().all()
    return series


DIVIDEND = ratio_close_000922()
RATIO = PX / DIVIDEND
BULL = (RATIO > RATIO.rolling(20).mean()).reindex(CAL).ffill().fillna(True).to_numpy(bool)


def macd_cross(close: pd.Series) -> tuple[np.ndarray, np.ndarray]:
    values = close.to_numpy(float)
    fast = slow = values[0]
    dea = 0.0
    previous = None
    gold = np.zeros(len(values), dtype=bool)
    dead = np.zeros(len(values), dtype=bool)
    for i, price in enumerate(values):
        if i:
            fast += 2 / 13 * (price - fast)
            slow += 2 / 27 * (price - slow)
        dif = fast - slow
        dea += 0.2 * (dif - dea)
        if previous is not None:
            gold[i] = previous[0] <= previous[1] and dif > dea
            dead[i] = previous[0] >= previous[1] and dif < dea
        previous = (dif, dea)
    return gold, dead


def restored_dividend_yield() -> pd.Series:
    price = PX.reindex(CAL).ffill()
    tr_return = TR.pct_change()
    price_return = price.pct_change()
    dividend_event = (1 + tr_return) / (1 + price_return) - 1
    dividend_event.loc[pd.Timestamp("2005-12-30")] = 0.0
    dividend_event = dividend_event.clip(lower=0)
    return (dividend_event * price).rolling(252).sum() / price * 100


DY = restored_dividend_yield()
OFFICIAL_ROWS = load_json(OFFICIAL)["rows"]
official = pd.Series({pd.Timestamp(row["date"]): float(row["dy1"]) for row in OFFICIAL_ROWS})
common = DY.reindex(official.index).dropna()
official = official.reindex(common.index)
CHECK = {
    "days": int(len(common)),
    "maePp": float((common - official).abs().mean()),
    "maxAbsPp": float((common - official).abs().max()),
    "latestDate": str(common.index[-1].date()),
    "latestRestored": float(common.iloc[-1]),
    "latestOfficial": float(official.iloc[-1]),
    "latestDiffPp": float(common.iloc[-1] - official.iloc[-1]),
}
assert CHECK["days"] >= 20 and abs(CHECK["latestDiffPp"]) <= 0.30, CHECK

bond = table("em_bond_10y.json")
bond.index = pd.to_datetime(bond["日期"].str[:10])
Y10 = bond["中国国债收益率10年"].astype(float).dropna()
Y10M = Y10.groupby(Y10.index.to_period("M")).last()
DYM = DY.groupby(DY.index.to_period("M")).last()
DS = (DYM - Y10M.reindex(DYM.index)).dropna()
DS.name = "dividendSpread"

lg = table("lg_pe_csi300.json")
lg.index = pd.PeriodIndex(lg["日期"].str[:7], freq="M")
PE_LG = lg["滚动市盈率"].astype(float)
ERP = (100 / PE_LG - Y10M.reindex(PE_LG.index)).dropna()


def high_signal(spread: pd.Series, lookback: int = 60, trend: int = 12, quantile: float = 0.30,
                level_only: bool = False, min_history: int | None = None) -> pd.Series:
    threshold = spread.rolling(lookback, min_periods=min_history or lookback).quantile(quantile, interpolation="linear")
    average = spread.rolling(trend).mean()
    high = spread < threshold
    if not level_only:
        high &= spread < average
    return high[threshold.notna()].astype(bool)


def regime_schedule(signal: pd.Series) -> tuple[pd.Series, int]:
    scheduled = pd.Series(np.nan, index=CAL)
    first = None
    for month, high in signal.items():
        i = POS[DECISION[month]] + 1
        if i < N:
            scheduled.iloc[i] = float(high)
            if first is None:
                first = i
    assert first is not None
    return scheduled, first


def run_cycle(close: pd.Series, signal: pd.Series, cost: float = COST) -> dict:
    scheduled, first = regime_schedule(signal)
    gold, dead = macd_cross(close)
    values = close.to_numpy(float)
    nav = np.ones(N)
    position = np.zeros(N, dtype=int)
    regime = False
    held = False
    pending = None
    buy_idx = -1
    events = []
    for i in range(N):
        if i > first:
            nav[i] = nav[i - 1] * (values[i] / values[i - 1] - FEE if held else 1 + RF)
        elif i == first:
            nav[i] = nav[i - 1]
        if i < first:
            continue
        if not np.isnan(scheduled.iloc[i]):
            regime = bool(scheduled.iloc[i])
            if not regime and pending == "sell":
                pending = None
        if pending == "buy":
            nav[i] *= 1 - cost
            held = True
            buy_idx = i
            events.append({"date": str(CAL[i].date()), "side": "buy", "reason": "金叉次日", "price": values[i]})
        elif pending == "sell":
            nav[i] *= 1 - cost
            held = False
            events.append({"date": str(CAL[i].date()), "side": "sell", "reason": "买入日死叉次日", "price": values[i]})
        pending = None
        if not regime and not held:
            nav[i] *= 1 - cost
            held = True
            buy_idx = i
            events.append({"date": str(CAL[i].date()), "side": "buy", "reason": "正常持有", "price": values[i]})
        elif regime and held and dead[i]:
            if buy_idx == i:
                pending = "sell"
            else:
                nav[i] *= 1 - cost
                held = False
                events.append({"date": str(CAL[i].date()), "side": "sell", "reason": "死叉", "price": values[i]})
        elif regime and not held and i >= 120 and gold[i] and BULL[i]:
            pending = "buy"
        position[i] = int(held)
    return {"nav": nav, "position": position, "events": events, "first": first, "scheduled": scheduled}


def run_timing(close: pd.Series, style: bool = True, cost: float = COST) -> dict:
    gold, dead = macd_cross(close)
    values = close.to_numpy(float)
    nav = np.ones(N)
    position = np.zeros(N, dtype=int)
    held = False
    pending = None
    buy_idx = -1
    events = []
    for i in range(N):
        if i:
            nav[i] = nav[i - 1] * (values[i] / values[i - 1] - FEE if held else 1 + RF)
        if pending == "buy":
            nav[i] *= 1 - cost
            held = True
            buy_idx = i
            events.append({"date": str(CAL[i].date()), "side": "buy", "reason": "金叉次日", "price": values[i]})
        elif pending == "sell":
            nav[i] *= 1 - cost
            held = False
            events.append({"date": str(CAL[i].date()), "side": "sell", "reason": "买入日死叉次日", "price": values[i]})
        pending = None
        if i >= 120:
            if not held and gold[i] and (BULL[i] or not style):
                pending = "buy"
            elif held and dead[i]:
                if buy_idx == i:
                    pending = "sell"
                else:
                    nav[i] *= 1 - cost
                    held = False
                    events.append({"date": str(CAL[i].date()), "side": "sell", "reason": "死叉", "price": values[i]})
        position[i] = int(held)
    return {"nav": nav, "position": position, "events": events, "first": 120}


def run_hold(close: pd.Series) -> dict:
    values = close.to_numpy(float)
    nav = np.ones(N)
    nav[0] = 1 - COST
    for i in range(1, N):
        nav[i] = nav[i - 1] * (values[i] / values[i - 1] - FEE)
    return {"nav": nav, "position": np.ones(N, dtype=int), "events": [
        {"date": str(CAL[0].date()), "side": "buy", "reason": "一直持有", "price": values[0]},
    ], "first": 0}


def dates_between(a: str, b: str) -> tuple[int, int]:
    return POS[pd.Timestamp(a)], POS[pd.Timestamp(b)]


def returns_for(nav: np.ndarray, i0: int, i1: int) -> np.ndarray:
    return nav[i0:i1 + 1] / nav[i0 - 1:i1] - 1


def metric_values(returns: np.ndarray, positions: np.ndarray, dates: pd.DatetimeIndex, trades: int) -> dict:
    curve = np.concatenate([[1.0], np.cumprod(1 + returns)])
    drawdown = curve / np.maximum.accumulate(curve) - 1
    years = (dates[-1] - dates[0]).days / 365.25
    total = float(curve[-1] - 1)
    annual = float(curve[-1] ** (1 / years) - 1)
    mdd = float(drawdown.min())
    trough = int(drawdown.argmin())
    peak = int(curve[:trough + 1].argmax())
    return {
        "total": total,
        "annual": annual,
        "vol": float(returns.std(ddof=1) * np.sqrt(252)),
        "mdd": mdd,
        "mddPeak": str(dates[peak].date()),
        "mddTrough": str(dates[trough].date()),
        "sharpe": float((returns - RF).mean() / returns.std(ddof=1) * np.sqrt(252)),
        "calmar": float(annual / abs(mdd)),
        "avgPosition": float(positions.mean()),
        "trades": int(trades),
    }


def metrics(run: dict, close: pd.Series, a: str, b: str) -> dict:
    i0, i1 = dates_between(a, b)
    returns = returns_for(run["nav"], i0, i1)
    positions = run["position"][i0 - 1:i1]
    trades = sum(a <= event["date"] <= b for event in run["events"])
    out = metric_values(returns, positions, CAL[i0 - 1:i1 + 1], trades)
    average = float(positions.mean())
    asset_returns = close.to_numpy(float)[i0:i1 + 1] / close.to_numpy(float)[i0 - 1:i1] - 1
    static_returns = average * (asset_returns - FEE) + (1 - average) * RF
    out["static"] = metric_values(static_returns, positions, CAL[i0 - 1:i1 + 1], 0)
    out["mddVsStaticPp"] = (out["mdd"] - out["static"]["mdd"]) * 100
    return out


def clean_metrics(value: dict) -> dict:
    return {key: val for key, val in value.items() if key != "static"}


MAIN_SIGNAL = high_signal(DS)
CYCLE = run_cycle(TR, MAIN_SIGNAL)
MAIN_START = str(CAL[CYCLE["first"]].date())
END = str(CAL[-1].date())
WINDOWS = {
    "full": (MAIN_START, END),
    "2011–2016": (MAIN_START, "2016-12-30"),
    "2017–2021": ("2017-01-03", "2021-12-31"),
    "2022–2026": ("2022-01-04", END),
}
RUNS = {
    "cycle": CYCLE,
    "hold": run_hold(TR),
    "timing": run_timing(TR, style=True),
    "macd": run_timing(TR, style=False),
}


def suite(runs: dict[str, dict], close: pd.Series) -> dict:
    return {
        name: {key: metrics(run, close, *window) for key, window in WINDOWS.items()}
        for name, run in runs.items()
    }


RESULT_MAIN = suite(RUNS, TR)
CRASH_RESULTS = {
    label: {
        name: clean_metrics(metrics(run, TR, *dates))
        for name, run in RUNS.items()
    }
    for label, dates in CRASHES.items()
}

VARIANT_SPECS = {
    "levelOnly": {"level_only": True},
    "lookback48": {"lookback": 48},
    "lookback72": {"lookback": 72},
    "trend6": {"trend": 6},
    "trend18": {"trend": 18},
    "quantile20": {"quantile": 0.20},
    "quantile40": {"quantile": 0.40},
    "earningsSpread": {"spread": ERP},
}
VARIANTS = {}
for name, kwargs in VARIANT_SPECS.items():
    kwargs = dict(kwargs)
    spread = kwargs.pop("spread", DS)
    signal = high_signal(spread, **kwargs)
    run = run_cycle(TR, signal)
    VARIANTS[name] = {
        "full": metrics(run, TR, MAIN_START, END),
        "windows": {key: clean_metrics(metrics(run, TR, *window)) for key, window in WINDOWS.items()},
    }

COST_03 = run_cycle(TR, MAIN_SIGNAL, cost=0.003)
ALL985 = run_cycle(TR985, MAIN_SIGNAL)
HOLD985 = run_hold(TR985)
VARIANTS["cost03"] = {"full": metrics(COST_03, TR, MAIN_START, END)}
VARIANTS["csiAllShare"] = {
    "full": metrics(ALL985, TR985, MAIN_START, END),
    "hold": clean_metrics(metrics(HOLD985, TR985, MAIN_START, END)),
}

LONG_SIGNAL = high_signal(DS, min_history=24)
assert LONG_SIGNAL.reindex(MAIN_SIGNAL.index).equals(MAIN_SIGNAL)
LONG_CYCLE = run_cycle(TR, LONG_SIGNAL)
LONG_START = str(CAL[LONG_CYCLE["first"]].date())
LONG_WINDOWS = {
    "full": (LONG_START, END),
    "2008–2010": (LONG_START, "2010-12-31"),
    "2011–2016": ("2011-01-04", "2016-12-30"),
    "2017–2021": ("2017-01-03", "2021-12-31"),
    "2022–2026": ("2022-01-04", END),
}
LONG_RUNS = {
    "cycle": LONG_CYCLE,
    "hold": RUNS["hold"],
    "timing": RUNS["timing"],
    "macd": RUNS["macd"],
}
LONG_MAIN = {
    name: {key: metrics(run, TR, *window) for key, window in LONG_WINDOWS.items()}
    for name, run in LONG_RUNS.items()
}
LONG_CRASHES = {
    "2008": {
        name: clean_metrics(metrics(run, TR, LONG_START, "2008-11-04"))
        for name, run in LONG_RUNS.items()
    },
    **CRASH_RESULTS,
}
LONG_VARIANTS = {}
for name, kwargs in {
    "quantile20": {"quantile": 0.20},
    "quantile40": {"quantile": 0.40},
    "lookback48": {"lookback": 48},
    "lookback72": {"lookback": 72},
}.items():
    run = run_cycle(TR, high_signal(DS, min_history=24, **kwargs))
    LONG_VARIANTS[name] = {"full": metrics(run, TR, LONG_START, END)}
LONG_COST03 = run_cycle(TR, LONG_SIGNAL, cost=0.003)
LONG_985 = run_cycle(TR985, LONG_SIGNAL)
LONG_VARIANTS["cost03"] = {"full": metrics(LONG_COST03, TR, LONG_START, END)}
LONG_VARIANTS["csiAllShare"] = {
    "full": metrics(LONG_985, TR985, LONG_START, END),
    "hold": clean_metrics(metrics(HOLD985, TR985, LONG_START, END)),
}
MIN12_SIGNAL = high_signal(DS, min_history=12)
MIN12 = run_cycle(TR, MIN12_SIGNAL)
MIN12_START = str(CAL[MIN12["first"]].date())
LONG_VARIANTS["min12"] = {
    "full": metrics(MIN12, TR, MIN12_START, END),
    "crash2007to2008": clean_metrics(metrics(MIN12, TR, "2007-10-16", "2008-11-04")),
    "holdFull": clean_metrics(metrics(RUNS["hold"], TR, MIN12_START, END)),
    "holdCrash2007to2008": clean_metrics(metrics(RUNS["hold"], TR, "2007-10-16", "2008-11-04")),
}
LONG_HOLD = LONG_MAIN["hold"]["full"]
GATE_VARIANT_NAMES = ["quantile20", "quantile40", "lookback48", "lookback72", "cost03"]
LONG_GATES = {
    "G1": LONG_MAIN["cycle"]["full"]["annual"] >= LONG_HOLD["annual"],
    "G2": LONG_MAIN["cycle"]["full"]["mdd"] - LONG_HOLD["mdd"] >= 0.05,
    "G3": abs(LONG_CRASHES["2008"]["cycle"]["mdd"]) <= 0.70 * abs(LONG_CRASHES["2008"]["hold"]["mdd"]),
    "G4": LONG_MAIN["cycle"]["full"]["annual"] >= LONG_MAIN["cycle"]["full"]["static"]["annual"] and LONG_MAIN["cycle"]["full"]["mdd"] >= LONG_MAIN["cycle"]["full"]["static"]["mdd"],
    "G5": all(
        LONG_MAIN["cycle"][key]["annual"] >= LONG_MAIN["hold"][key]["annual"] - 0.02
        and LONG_MAIN["cycle"][key]["mdd"] + 1e-12 >= LONG_MAIN["hold"][key]["mdd"]
        for key in LONG_WINDOWS if key != "full"
    ),
    "G6": all(
        LONG_VARIANTS[name]["full"]["annual"] >= LONG_HOLD["annual"] - 0.01
        and LONG_VARIANTS[name]["full"]["mdd"] >= LONG_HOLD["mdd"]
        for name in GATE_VARIANT_NAMES
    ) and sum(
        LONG_VARIANTS[name]["full"]["mdd"] - LONG_HOLD["mdd"] >= 0.03
        for name in GATE_VARIANT_NAMES
    ) >= 3,
    "G7": LONG_VARIANTS["csiAllShare"]["full"]["annual"] >= LONG_VARIANTS["csiAllShare"]["hold"]["annual"] - 0.01 and LONG_VARIANTS["csiAllShare"]["full"]["mdd"] > LONG_VARIANTS["csiAllShare"]["hold"]["mdd"],
}
LONG_RESULT = {
    "rule": "60 月 30% 分位早期至少 24 个月，随后扩张至 60 月；2010-12 后与原策略相同",
    "start": LONG_START,
    "windows": {key: list(value) for key, value in LONG_WINDOWS.items()},
    "strategies": LONG_MAIN,
    "crashes": LONG_CRASHES,
    "variants": LONG_VARIANTS,
    "gates": LONG_GATES,
    "historicalPass": all(LONG_GATES.values()),
    "originalSignalUnchanged": True,
    "min12Start": MIN12_START,
}

high_episodes = []
episode_start = None
previous_month = None
for month, high in MAIN_SIGNAL.items():
    if high and episode_start is None:
        episode_start = month
    if not high and episode_start is not None:
        high_episodes.append({"first": str(episode_start), "last": str(previous_month), "months": len(pd.period_range(episode_start, previous_month, freq="M"))})
        episode_start = None
    previous_month = month
if episode_start is not None:
    high_episodes.append({"first": str(episode_start), "last": str(previous_month), "months": len(pd.period_range(episode_start, previous_month, freq="M"))})

latest_month = DS.index[-1]
latest_signal = high_signal(DS).iloc[-1]
latest_exec = CYCLE["scheduled"].last_valid_index()
current_regime = bool(CYCLE["scheduled"].loc[:latest_exec].iloc[-1])
latest_events = CYCLE["events"][-8:]
latest = {
    "signalMonth": str(latest_month),
    "spread": float(DS.iloc[-1]),
    "dividendYield": float(DYM.loc[latest_month]),
    "bondYield": float(Y10M.loc[latest_month]),
    "q30": float(DS.rolling(60).quantile(0.30).loc[latest_month]),
    "ma12": float(DS.rolling(12).mean().loc[latest_month]),
    "nextRegime": "高位防守" if latest_signal else "正常持有",
    "executedRegimeThrough": str(latest_exec.date()),
    "executedRegime": "高位防守" if current_regime else "正常持有",
    "positionAtClose": int(CYCLE["position"][-1]),
    "recentTrades": latest_events,
}

signal_daily = CYCLE["scheduled"].ffill()
daily = pd.DataFrame({
    "date": CAL.strftime("%Y-%m-%d"),
    "tr300": TR.to_numpy(),
    "price300": PX.reindex(CAL).ffill().to_numpy(),
    "dividendYield": DY.reindex(CAL).to_numpy(),
    "bull": BULL.astype(int),
    "highRegime": signal_daily.fillna(0).to_numpy(int),
    "cyclePosition": CYCLE["position"],
    "timingPosition": RUNS["timing"]["position"],
    "macdPosition": RUNS["macd"]["position"],
    "cycleNav": CYCLE["nav"],
    "holdNav": RUNS["hold"]["nav"],
    "timingNav": RUNS["timing"]["nav"],
})
daily = daily.iloc[CYCLE["first"]:]
daily.to_csv(HERE / "daily.csv", index=False, float_format="%.12g")
pd.DataFrame(CYCLE["events"]).to_csv(HERE / "trades.csv", index=False, float_format="%.12g")
long_daily = pd.DataFrame({
    "date": CAL.strftime("%Y-%m-%d"),
    "tr300": TR.to_numpy(),
    "bull": BULL.astype(int),
    "highRegime": LONG_CYCLE["scheduled"].ffill().fillna(0).to_numpy(int),
    "cyclePosition": LONG_CYCLE["position"],
    "timingPosition": RUNS["timing"]["position"],
    "macdPosition": RUNS["macd"]["position"],
    "cycleNav": LONG_CYCLE["nav"],
    "holdNav": RUNS["hold"]["nav"],
    "timingNav": RUNS["timing"]["nav"],
}).iloc[LONG_CYCLE["first"]:]
long_daily.to_csv(HERE / "daily-long.csv", index=False, float_format="%.12g")
pd.DataFrame(LONG_CYCLE["events"]).to_csv(HERE / "trades-long.csv", index=False, float_format="%.12g")

results = {
    "study": "L-064",
    "status": "探索，不判定",
    "inputs": {str(path.relative_to(ROOT)): sha(path) for path in INPUT_PATHS},
    "conventions": {
        "signal": "DS = 252 日还原股息率 − 10 年国债；DS < 60 月 30% 分位且 DS < 12 月均值时高位防守",
        "execution": "月末下一交易日收盘切换；金叉次日收盘买，死叉当日收盘卖",
        "cost": COST,
        "annualFee": 0.002,
        "cashAnnual": 0.015,
    },
    "dividendCheck": CHECK,
    "data": {
        "first": str(CAL[0].date()),
        "last": END,
        "days": N,
        "signalMonths": int(len(MAIN_SIGNAL)),
        "highMonths": int(MAIN_SIGNAL.sum()),
        "highMonthShare": float(MAIN_SIGNAL.mean()),
        "mainStart": MAIN_START,
        "highEpisodes": high_episodes,
    },
    "windows": {key: list(value) for key, value in WINDOWS.items()},
    "strategies": RESULT_MAIN,
    "crashes": CRASH_RESULTS,
    "variants": VARIANTS,
    "long": LONG_RESULT,
    "latest": latest,
}
(HERE / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"dividendCheck": CHECK, "data": results["data"], "full": {
    name: clean_metrics(values["full"]) for name, values in RESULT_MAIN.items()
}, "latest": latest}, ensure_ascii=False, indent=2))
