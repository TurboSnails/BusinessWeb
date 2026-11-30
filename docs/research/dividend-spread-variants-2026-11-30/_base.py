"""L-064 股息差大周期 + 高位择时防守。按本目录 SPEC.md 计算。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
L064 = HERE.parent / "dividend-spread-cycle-2026-11-29"
ROOT = HERE.parents[2]
RAW = ROOT / "data-raw/erp-timing-cn/raw"
L056 = ROOT / "docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json"
L018 = ROOT / "docs/research/etf-volume-2026-11-25/inputs.json"
EXTRA = ROOT / "docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json"
OFFICIAL = L064 / "official-dividend.json"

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


