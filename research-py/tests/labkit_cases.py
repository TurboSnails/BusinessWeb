"""labkit 引擎、前视、前推测试共用的合成数据、策略和研究样例（不含任何真实行情）。"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from pathlib import Path
from textwrap import dedent
from typing import Any

import numpy as np
import pandas as pd

from labkit.costs import FlatCost, zero_cash
from labkit.types import Decision, Feature, FillRule, Panel, PanelMeta, RunConfig, Schedule

META = PanelMeta(basis="total", ccy="USD", tz="America/New_York")


def ts(text: str) -> pd.Timestamp:
    return pd.Timestamp(text)


def make_panel(close: pd.DataFrame, *, calendar: pd.DatetimeIndex | None = None, extra=None, features=None,
               terminations: list[tuple] | None = None) -> Panel:
    kw: dict[str, Any] = {}
    if terminations is not None:
        kw["terminations"] = pd.DataFrame(terminations, columns=["asset", "last_bar", "ratio", "available_at"])
    return Panel(calendar=close.index if calendar is None else calendar, close=close, meta=META,
                 extra=extra or {}, features=features or {}, **kw)


def make_cfg(panel: Panel, *, fill: FillRule | None = None, costs=None, cash: pd.Series | None = None,
             hold: str = "drift", charge_initial: bool = False, **kw) -> RunConfig:
    return RunConfig(fill=fill or FillRule(), costs=costs or FlatCost(0.0),
                     cash=zero_cash(panel.calendar) if cash is None else cash,
                     hold=hold, charge_initial=charge_initial, **kw)


def random_close(n_days: int, n_assets: int, seed: int = 1, start: str = "2015-01-01") -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    days = pd.bdate_range(start, periods=n_days)
    steps = rng.normal(0.0003, 0.015, size=(n_days, n_assets))
    return pd.DataFrame(50 * np.exp(np.cumsum(steps, axis=0)), index=days, columns=[f"S{i:03d}" for i in range(n_assets)])


class Rule:
    """把一个函数包成策略；记录被调用的日期，方便测试。"""

    def __init__(self, decide: Callable[[Any, Mapping[str, Any]], Decision | None], *, every: str = "month_end",
                 months: tuple[int, ...] = (), lookback: int = 1, fields: tuple[str, ...] = ("close",),
                 features: tuple[str, ...] = (), name: str = "rule", version: int = 1) -> None:
        self.name, self.version = name, version
        self.fields, self.features, self.lookback = fields, features, lookback
        self.schedule = Schedule(every, months)
        self._decide = decide
        self.asked: list[pd.Timestamp] = []

    def decide(self, view, state):
        self.asked.append(view.date)
        return self._decide(view, state)


def momentum(top: int = 2, lookback: int = 21) -> Rule:
    """买过去 lookback 日涨幅最大的几只，等权。"""
    def decide(view, state):
        px = view.history("close", lookback)
        gain = (px.iloc[-1] / px.iloc[0] - 1).dropna().sort_values(ascending=False, kind="stable")
        picks = gain.index[:top]
        return Decision({a: 1 / top for a in picks}, state={"n": state.get("n", 0) + 1})
    return Rule(decide, lookback=lookback, name="momentum")


# ---------------------------------------------------------------- 前视检查用的研究目录
_HEAD = '''
from functools import lru_cache

import numpy as np
import pandas as pd

from labkit.costs import FlatCost, zero_cash
from labkit.types import Basis, Decision, Feature, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec


def make_panel(raw, **kw):
    close = raw["px"].set_index("date")
    calendar = pd.DatetimeIndex(raw["calendar"]["date"])
    return Panel(calendar=calendar, close=close, meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York"), **kw)


class Base:
    name, version = "case", 1
    fields, features, lookback = ("close",), (), 21
    schedule = Schedule("month_end")
'''

_TAIL = '''

SPEC = StudySpec(
    parse=lambda paths: {}, raw_time={"px": "date"}, build_panel=build_panel, strategy=Strategy,
    config=lambda panel: RunConfig(fill=FillRule(), costs=FlatCost(10), cash=zero_cash(panel.calendar), hold="drift",
                                   charge_initial=False),
    benchmark=lambda panel: {}, late_fill=FillRule(lag_bars=2), start="2020-04-01", end="2021-06-30",
    basis=Basis(years="calendar", periods_per_year=252, excess_over="zero"), gate="none", replicate_tol=1e-9)
'''

BODIES = {
    # ---- 五种必须拦住的
    "full_sample_zscore": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return make_panel(raw, extra={"z": (close - close.mean()) / close.std()})


class Strategy(Base):
    fields = ("z",)

    def decide(self, view, state):
        return Decision({"A": 1.0} if view.last("z")["A"] > 0 else {})
''',
    "peek_next_day": '''
WHOLE = {}


def build_panel(raw):
    WHOLE["px"] = raw["px"].set_index("date")
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        px = WHOLE["px"]["A"]
        later = px[px.index > view.date]
        up = len(later) > 0 and later.iloc[0] > px[view.date]
        return Decision({"A": 1.0} if up else {"B": 1.0})
''',
    "cached_future": '''
WHOLE = {}


def build_panel(raw):
    WHOLE["px"] = raw["px"].set_index("date")
    return make_panel(raw)


@lru_cache(maxsize=None)
def best_asset(month):
    px = WHOLE["px"]
    part = px[px.index >= month.to_timestamp()].iloc[:60]
    return (part.iloc[-1] / part.iloc[0]).idxmax()


class Strategy(Base):
    def decide(self, view, state):
        return Decision({best_asset(view.date.to_period("M")): 1.0})
''',
    "centered_window": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return make_panel(raw, extra={"ma": close.rolling(11, center=True).mean()})


class Strategy(Base):
    fields = ("close", "ma")

    def decide(self, view, state):
        ma = view.last("ma")["A"]
        return Decision({"A": 1.0} if view.last("close")["A"] > ma else {})
''',
    "shift_minus_one": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return make_panel(raw, extra={"signal": close.pct_change().shift(-1)})


class Strategy(Base):
    fields = ("signal",)

    def decide(self, view, state):
        return Decision({"A": 1.0} if view.last("signal")["A"] > 0 else {})
''',
    "bfill": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    sparse = close[close.index.day <= 8].reindex(close.index)
    return make_panel(raw, extra={"filled": sparse.bfill()})


class Strategy(Base):
    fields = ("close", "filled")

    def decide(self, view, state):
        return Decision({"A": 1.0} if view.last("filled")["A"] > view.last("close")["A"] else {})
''',
    # ---- 不得误报的
    "momentum": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return make_panel(raw, extra={"vol": close.pct_change().rolling(20).std()})


class Strategy(Base):
    fields = ("close", "vol")

    def decide(self, view, state):
        px = view.history("close", 21)
        score = (px.iloc[-1] / px.iloc[0] - 1) / view.last("vol")
        return Decision({score.idxmax(): 1.0}, state={"last": str(view.date.date())})
''',
    "seeded_random": '''
def build_panel(raw):
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({view.assets[view.rng().integers(len(view.assets))]: 1.0})
''',
    # ---- 结果不确定
    "global_random": '''
def build_panel(raw):
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        w = float(np.random.random())
        return Decision({"A": w, "B": 1 - w})
''',
    # ---- 代码自己崩溃，不是前视
    "crash": '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    if len(close) < 300:
        raise RuntimeError("secret number 12345")
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({"A": 1.0})
''',
}

LEAKY = ("full_sample_zscore", "peek_next_day", "cached_future", "centered_window", "shift_minus_one", "bfill")
CLEAN = ("momentum", "seeded_random")


def write_study(folder: Path, case: str) -> Path:
    path = folder / "study_def.py"
    path.write_text(dedent(_HEAD) + BODIES[case] + _TAIL, encoding="utf-8")
    return path


def study_raw() -> dict[str, pd.DataFrame]:
    """两只资产、约一年半日线；日历比行情长，月末才判得出来。"""
    close = random_close(400, 2, seed=11, start="2020-01-01").set_axis(["A", "B"], axis=1)
    px = close.rename_axis("date").reset_index()
    calendar = pd.DataFrame({"date": pd.bdate_range("2020-01-01", periods=420)})
    return {"px": px, "calendar": calendar}


def announcements(rows: list[tuple[str, float]]) -> Feature:
    return Feature(pd.DataFrame({"available_at": pd.to_datetime([r[0] for r in rows], format="mixed"),
                                 "value": [r[1] for r in rows]}))
