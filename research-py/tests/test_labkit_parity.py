"""用 labkit 复算两项旧研究：宏观攻守 v2.2（E1）与可转债双低（L-093 C1）。阈值写死，不许放宽。"""

from __future__ import annotations

import importlib.util
import json
import sys

import numpy as np
import pandas as pd
import pytest

from engines import e1 as old_e1
from labkit import metrics
from labkit.engine import run
from labkit_parity import cbond_double_low as cb
from labkit_parity import e1

NAV_REL_TOL = 1e-9


def _gap(mine, reference) -> float:
    return float(np.abs(np.asarray(mine) / np.asarray(reference) - 1).max())


# ---------------------------------------------------------------- 宏观攻守
@pytest.fixture(scope="module")
def e1_panel():
    return e1.build_panel(e1.parse(e1.INPUTS))


@pytest.fixture(scope="module")
def e1_old():
    inputs = old_e1.load_inputs()
    periods = old_e1.build_periods(inputs)
    return periods, *old_e1.simulate(inputs, periods)


def _run_e1(panel, **kw):
    return run(e1.MacroPosture(), panel, e1.config(panel, **kw), start=e1.START, end=e1.END)


@pytest.fixture(scope="module")
def e1_net(e1_panel):
    return _run_e1(e1_panel)


def _period_nav(result, periods) -> pd.Series:
    """期末净值，把当天已记的下一次换仓成本加回去：原引擎把它记在下一期。"""
    ends = pd.DatetimeIndex([periods["start"].iloc[0], *periods["end"]])
    nav = result.nav[ends] / (1 - result.daily["cost"][ends])
    return nav / nav.iloc[0]


def test_e1_daily_nav_without_costs(e1_panel, e1_old):
    periods, daily, per = e1_old
    result = _run_e1(e1_panel, bps=0.0)
    assert (result.nav.index[1:].strftime("%Y-%m-%d") == daily["date"]).all()
    assert _gap(result.nav.iloc[1:], daily["nav"]) <= NAV_REL_TOL
    assert "free_rebalance" in result.flags
    old = old_e1.summarize(daily, per)
    ends = _period_nav(result, periods)
    cash = pd.Series(per["cash"].to_numpy(), index=ends.index[1:])           # 每期现金按原引擎的单利合计
    assert metrics.annual_return(ends, e1.MONTHLY) == pytest.approx(old["cagr"], abs=1e-9)
    assert metrics.sharpe(ends, e1.MONTHLY, cash) == pytest.approx(old["sharpe"], abs=1e-9)
    assert metrics.max_drawdown(result.nav).depth == pytest.approx(old["dailyMaxDd"], abs=1e-9)


def test_e1_net_nav_at_period_ends(e1_net, e1_old):
    periods, daily, per = e1_old
    expected = np.cumprod(1 + per["net"].to_numpy())
    next_cost = np.append(old_e1.COST * per["trade"].to_numpy()[1:], e1_net.daily["cost"].iloc[-1])
    ends = pd.DatetimeIndex(periods["end"])
    assert _gap(e1_net.nav[ends], expected * (1 - next_cost)) <= NAV_REL_TOL
    period_nav = _period_nav(e1_net, periods)
    cash = pd.Series(per["cash"].to_numpy(), index=period_nav.index[1:])
    assert metrics.sharpe(period_nav, e1.MONTHLY, cash) == pytest.approx(old_e1.summarize(daily, per)["sharpeNet"], abs=1e-9)


def test_e1_one_month_late(e1_panel):
    assert round(_run_e1(e1_panel, month_offset=2).nav.iloc[-1], 4) == 175.0978


# ---------------------------------------------------------------- 可转债双低
@pytest.fixture(scope="module")
def l093():
    """原 run.py。它要用 common_data 这个顶层名字，导入后撤掉，免得影响别的测试。"""
    sys.path.insert(0, str(cb.L093))
    try:
        spec = importlib.util.spec_from_file_location("l093_run", cb.L093 / "run.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(cb.L093))
        sys.modules.pop("common_data", None)
    return module


@pytest.fixture(scope="module")
def cb_raw():
    return cb.parse(cb.INPUTS)


def _run_cb(raw, variant, **kw):
    panel = cb.build_panel(raw, variant=variant)
    return run(cb.DoubleLow(variant), panel, cb.config(panel, **kw), start=cb.START, end=cb.END)


@pytest.fixture(scope="module")
def cb_old_rule(cb_raw):
    return _run_cb(cb_raw, "hindsight")


@pytest.fixture(scope="module")
def cb_known(cb_raw):
    return _run_cb(cb_raw, "known")


def test_double_low_matches_l093(cb_old_rule, l093):
    selections = l093.selections_for(l093.rule_c1)
    nav, _ = l093.backtest(selections)
    assert cb_old_rule.nav.index.equals(nav.index)
    assert [sorted(t) for t in cb_old_rule.decisions["target"]] == [sorted(l093.D.codes[j] for j in s) for s in selections]
    assert _gap(cb_old_rule.nav, nav) <= NAV_REL_TOL
    assert "hindsight" in cb_old_rule.flags

    saved = json.loads((cb.L093 / "results.json").read_text(encoding="utf-8"))["main"]["C1"]
    basis = cb.make_spec("hindsight").basis
    assert 100 * metrics.annual_return(cb_old_rule.nav, basis) == pytest.approx(saved["cagr"], abs=1e-9)
    assert 100 * metrics.max_drawdown(cb_old_rule.nav).depth == pytest.approx(saved["mdd"], abs=1e-9)
    assert round(saved["cagr"], 3) == 12.397 and round(saved["mdd"], 3) == -22.525


def test_double_low_with_information_known_at_the_time(cb_known):
    basis = cb.make_spec("known").basis
    assert round(100 * metrics.annual_return(cb_known.nav, basis), 3) == 12.284
    assert round(100 * metrics.max_drawdown(cb_known.nav).depth, 3) == -21.613
    assert "hindsight" not in cb_known.flags
    assert len(cb_known.decisions) == 107 and all(len(t) == cb.N for t in cb_known.decisions["target"])


def test_maturity_is_the_original_one_not_the_rewritten_one(cb_raw):
    """华友转债 2025-09 提前强赎，清单里的到期日随之改写；策略只能看到发行时约定的 2028 年。"""
    matures = cb_raw["bonds"].set_index("code")["matures"]
    assert matures["113641"] == pd.Timestamp("2028-02-24")


def test_double_low_one_month_late_finishes(cb_raw):
    late = _run_cb(cb_raw, "hindsight", fill=cb.LATE)
    assert late.nav.index[-1] == pd.Timestamp(cb.END)
    assert "target_terminated" in late.flags                                # 成交前已退出的目标留作现金，不报错
