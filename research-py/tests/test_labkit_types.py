"""labkit 契约：类型自身的约束。"""

import json

import pandas as pd
import pytest

from labkit import types as T
from labkit.errors import SameBarError

DAYS = pd.bdate_range("2024-01-01", periods=5)
META = T.PanelMeta(basis="total", ccy="USD", tz="America/New_York")


def close(**cols):
    return pd.DataFrame(cols or {"A": range(1, 6)}, index=DAYS, dtype=float)


def test_same_bar_needs_reason():
    with pytest.raises(SameBarError):
        T.FillRule(lag_bars=0)
    assert T.FillRule(lag_bars=0, same_bar_reason="稳健性对照").lag_bars == 0


def test_fill_rule_is_exclusive():
    with pytest.raises(ValueError):
        T.FillRule(lag_bars=1, month_day=3)
    with pytest.raises(ValueError):
        T.FillRule(lag_bars=None)
    assert T.FillRule(lag_bars=None, month_day=3, month_offset=2).month_offset == 2


def test_run_config_has_no_silent_defaults():
    with pytest.raises(TypeError):
        T.RunConfig(fill=T.FillRule(), costs=None, cash=pd.Series(dtype=float))


@pytest.mark.parametrize("table", [
    pd.DataFrame({"x": [1.0]}),
    pd.DataFrame({"x": [1.0], "available_at": [pd.NaT]}),
    pd.DataFrame({"fwd_ret": [1.0], "available_at": [DAYS[0]]}),
])
def test_feature_rejects_unknown_or_forward(table):
    with pytest.raises(ValueError):
        T.Feature(table)


def test_panel_rejects_bad_dates():
    T.Panel(calendar=DAYS, close=close(), meta=META)
    with pytest.raises(ValueError):
        T.Panel(calendar=DAYS[:3], close=close(), meta=META)
    with pytest.raises(ValueError):
        T.Panel(calendar=DAYS, close=close().iloc[::-1], meta=META)
    with pytest.raises(ValueError):
        T.Panel(calendar=DAYS, close=close().tz_localize("UTC"), meta=META)
    with pytest.raises(ValueError):
        T.Panel(calendar=DAYS, close=close(CASH=range(5)), meta=META)


def test_schedule_months():
    assert T.Schedule("month_end", (6,)).months == (6,)
    with pytest.raises(ValueError):
        T.Schedule("month_end", (13,))


def test_state_fields_are_json_friendly():
    s = T.EngineState(date="2024-01-01", cash=0.5, positions={"A": 0.5}, priced_on={"A": "2024-01-01"},
                      targets={"A": 0.5}, pending=(), strategy_state={}, funded=True)
    assert json.loads(json.dumps(s.__dict__))["positions"] == {"A": 0.5}


def test_basis_and_spec_need_explicit_choices():
    with pytest.raises(TypeError):
        T.Basis()
    with pytest.raises(TypeError):
        T.StudySpec(parse=dict, raw_time={}, build_panel=None)


def test_known_at_needs_a_rule():
    with pytest.raises(TypeError):
        T.KnownAt("date")
    assert T.KnownAt("ann_date", "next_session").column == "ann_date"
