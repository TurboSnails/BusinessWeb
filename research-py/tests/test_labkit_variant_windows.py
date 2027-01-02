import pandas as pd
import pytest

from labkit.errors import LabError
from labkit.variant_windows import validate_variant_window


@pytest.fixture
def nav():
    return pd.DataFrame({
        "date": ["2024-01-01", "2024-04-01", "2024-07-01", "2024-10-01", "2025-01-01"],
        "nav": [1, 1.03, 1.06, 1.09, 0.96],
        "bench_nav": [1, 1.01, 1.02, 1.03, 1.04],
    })


@pytest.fixture
def trades():
    return pd.DataFrame({
        "entry_date": ["2024-01-08", "2024-01-08", "2024-01-09"],
        "exit_date": ["2024-01-08", "2024-01-08", "2024-01-11"],
        "asset": ["A", "A", "B"],
        "net_ret": [0.07, 0.05, -1.0],
    })


@pytest.mark.parametrize("variant", ["cost2x", "late"])
def test_nav_variants_require_every_original_date(nav, variant):
    stress = nav.assign(nav=[1, 1.02, 1.04, 1.06, 0.92])
    validate_variant_window("nav", variant, nav, stress)
    for candidate in (stress.iloc[:-1], stress.drop(index=2)):
        with pytest.raises(LabError, match="日期必须与 nav.csv"):
            validate_variant_window("nav", variant, nav, candidate)
    changed = stress.copy()
    changed.loc[2, "date"] = "2024-07-02"
    with pytest.raises(LabError, match="日期必须与 nav.csv"):
        validate_variant_window("nav", variant, nav, changed)


@pytest.mark.parametrize("column, value, error", [
    ("date", "2024-01-01", "递增、无重复"),
    ("date", "2023-12-31", "递增、无重复"),
    ("date", None, "空日期"),
    ("date", "2024-04-31", "认不出的日期"),
    ("nav", 0.0, "nav 必须是正数"),
    ("bench_nav", float("inf"), "bench_nav 必须是有限数值"),
])
def test_main_nav_basic_validation(nav, column, value, error):
    nav.loc[1, column] = value
    with pytest.raises(LabError, match=error):
        validate_variant_window("nav", "main", nav, nav)


def test_variant_nav_also_validates_optional_cash(nav):
    with pytest.raises(LabError, match="nav-cost2x.csv 的 cash 必须是有限数值"):
        validate_variant_window("nav", "cost2x", nav, nav.assign(cash=float("inf")))


def test_nav_matches_dates_at_different_datetime_resolutions(nav):
    stress = nav.assign(date=pd.DatetimeIndex(nav["date"]).as_unit("us"))
    validate_variant_window("nav", "cost2x", nav, stress)


def test_cost_stress_compares_trade_keys_and_multiplicity(trades):
    variant = trades.assign(net_ret=[0.06, 0.04, -1.0]).iloc[::-1]
    validate_variant_window("trades", "cost2x", trades, variant)
    assert variant.index.to_list() == [2, 1, 0]

    with pytest.raises(LabError, match="少 1 笔，多 0 笔"):
        validate_variant_window("trades", "cost2x", trades, variant.iloc[:-1])
    replaced = variant.copy()
    replaced.loc[0, "asset"] = "B"
    with pytest.raises(LabError, match="少 1 笔，多 1 笔"):
        validate_variant_window("trades", "cost2x", trades, replaced)


@pytest.mark.parametrize("column", ["entry_date", "exit_date"])
def test_cost_stress_requires_original_trade_dates(trades, column):
    candidate = trades.copy()
    candidate.loc[2, column] = "2024-01-10"
    with pytest.raises(LabError, match="少 1 笔，多 1 笔"):
        validate_variant_window("trades", "cost2x", trades, candidate)


def test_late_trades_allow_date_changes_and_missing_fills(trades):
    # Intraday delays can preserve dates. Later fills can cross a trading day,
    # and a delayed order may miss its last chance to fill.
    candidate = trades.iloc[:2].copy()
    candidate.loc[1, ["entry_date", "exit_date"]] = "2024-01-09"
    validate_variant_window("trades", "late", trades, candidate)


@pytest.mark.parametrize("column, value, error", [
    ("exit_date", "2024-01-07", "出场早于进场"),
    ("entry_date", None, "空日期"),
    ("asset", "  ", "空的 asset"),
    ("net_ret", float("-inf"), "net_ret 必须是有限数值"),
])
def test_late_trade_validation(trades, column, value, error):
    candidate = trades.copy()
    candidate.loc[1, column] = value
    with pytest.raises(LabError, match=error):
        validate_variant_window("trades", "late", trades, candidate)
