"""宏观攻守 v2.2（E1 口径）的 labkit 写法，对照 engines/e1.py。

月末档位 → 次月第 3 个交易日收盘成交；每天拉回目标仓位，只对目标变化收 0.10%，首次建仓不收。
股息与现金按「两次成交日之间」摊到每个交易日：与原引擎相同，属于记账口径，策略只读档位。
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path

import pandas as pd

from labkit.costs import FlatCost
from labkit.types import Basis, Decision, Feature, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec

REPO = Path(__file__).resolve().parents[2]
INPUTS = {"tiers": REPO / "docs/research/macro-significance-2026-11-25/inputs.json",
          "spx": REPO / "data-raw/macro-posture-daily/spx-daily.json"}
WEIGHT = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.7, "lean-defense": 0.5, "defense": 0.3}
FILL_DAY = 3
START, END = "1973-02-05", "2026-10-05"              # 首个成交日；最后一期的期末


def parse(paths: Mapping[str, Path]) -> dict[str, pd.DataFrame]:
    raw = json.loads(Path(paths["tiers"]).read_text(encoding="utf-8"))
    spx = pd.DataFrame(json.loads(Path(paths["spx"]).read_text(encoding="utf-8"))["rows"], columns=["date", "close"])
    spx["date"] = pd.to_datetime(spx["date"])
    spx = spx.sort_values("date", ignore_index=True)
    # 月末日 15:00：早于收盘，当天决策就能看见
    known = spx.groupby(spx["date"].dt.strftime("%Y-%m"))["date"].max() + pd.Timedelta(15, unit="h")
    tiers = pd.DataFrame(raw["tiers"], columns=["month", "tier"])
    monthly = pd.DataFrame(raw["returns"], columns=["month", "total", "cash"]).merge(
        pd.DataFrame(raw["price"], columns=["month", "price"]), on="month")
    monthly = monthly[monthly["month"] >= known.index[0]].reset_index(drop=True)
    return {"calendar": spx[["date"]], "spx": spx, "tiers": tiers.assign(known=tiers["month"].map(known)),
            "monthly": monthly.assign(known=monthly["month"].map(known))}


def _spread(monthly: pd.Series, calendar: pd.DatetimeIndex) -> pd.Series:
    """月度金额 → 每个交易日的份额：先按各月天数取进持有期，再在期内平均。

    截断重放时期末那个月还没有数据，沿用上一个月的值；只影响估值，不影响决策。
    """
    month = pd.Series(calendar.strftime("%Y-%m"), index=calendar)
    nth = month.groupby(month).cumcount() + 1
    per_day = month.map(monthly.reindex(month.unique()).ffill().fillna(0.0)) / month.map(month.value_counts())
    period = (nth == FILL_DAY).shift(1, fill_value=False).cumsum()             # 成交日次日起算新的一期
    return per_day.groupby(period).transform("mean")


def build_panel(raw: Mapping[str, pd.DataFrame]) -> Panel:
    calendar = pd.DatetimeIndex(raw["calendar"]["date"])
    price = raw["spx"].set_index("date")["close"]
    monthly = raw["monthly"].set_index("month")
    dividend = monthly["total"] - monthly["price"].pct_change(fill_method=None)
    ret = price.pct_change(fill_method=None) + _spread(dividend, calendar).reindex(price.index)
    level = (1 + ret.fillna(0.0)).cumprod()
    return Panel(calendar=calendar, close=level.to_frame("SPX"),
                 meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York", sources=tuple(INPUTS)),
                 extra={"cash": _spread(monthly["cash"], calendar).to_frame("cash")},
                 features={"tier": Feature(raw["tiers"].rename(columns={"known": "available_at"}))})


class MacroPosture:
    name, version = "macro-posture-e1", 22
    fields, features, lookback = (), ("tier",), 1
    schedule = Schedule("month_end")

    def decide(self, view, state):
        rows = view.feature("tier")
        rows = rows[rows["month"] == view.date.strftime("%Y-%m")]
        return Decision({"SPX": WEIGHT[rows["tier"].iloc[0]]}) if len(rows) else None


def config(panel: Panel, *, bps: float = 10.0, month_offset: int = 1) -> RunConfig:
    return RunConfig(fill=FillRule(lag_bars=None, month_day=FILL_DAY, month_offset=month_offset), costs=FlatCost(bps),
                     cash=panel.extra["cash"]["cash"], hold="constant", charge_initial=False)


# 原数字按「每月一期」算年化与夏普，对应用期末净值加这个口径
MONTHLY = Basis(years="periods", periods_per_year=12, excess_over="cash")

SPEC = StudySpec(
    parse=parse, raw_time={"spx": "date", "tiers": "known", "monthly": "known"}, build_panel=build_panel,
    strategy=MacroPosture, config=config, benchmark=lambda panel: {pd.Timestamp("1973-01-31"): {"SPX": 1.0}},
    late_fill=FillRule(lag_bars=None, month_day=FILL_DAY, month_offset=2), start=START, end=END,
    basis=Basis(years="calendar", periods_per_year=252, excess_over="cash"), gate="none", replicate_tol=1e-9)
