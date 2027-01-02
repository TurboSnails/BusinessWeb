"""labkit 引擎：视图、日程、成本、记账、续跑。测试名里的 B / C / N 编号对应 design.md 第 10 节的审查条件。"""

from __future__ import annotations

import json
import time
from dataclasses import replace

import numpy as np
import pandas as pd
import pytest

from factorlab.backtest import cost_model
from labkit_cases import Rule, announcements, make_cfg, make_panel, momentum, random_close, ts
from labkit.costs import DatedCost, FlatCost, SideCost, annual_rate_to_daily, zero_cash
from labkit.engine import init_state, run, run_targets, state_from_json, state_to_json, step
from labkit.errors import CalendarUnknown, LeverageError, LookaheadError, MissingPrice
from labkit.schedule import decision_days, fill_date, is_decision_day
from labkit.types import DECISION_COLUMNS, LEDGER_COLUMNS, Decision, Feature, FillRule, Schedule

NAN = float("nan")


def bdays(start: str, n: int) -> pd.DatetimeIndex:
    return pd.bdate_range(start, periods=n)


def flat_close(days: pd.DatetimeIndex, **cols) -> pd.DataFrame:
    return pd.DataFrame({k: (v if isinstance(v, list) else [float(v)] * len(days)) for k, v in cols.items()},
                        index=days, dtype=float)


def assert_same(a, b) -> None:
    """逐位相等：净值、逐日表、台账、决策、状态。"""
    assert a.nav.index.equals(b.nav.index) and a.nav.tolist() == b.nav.tolist()
    assert a.daily.to_dict("list") == b.daily.to_dict("list")
    assert a.ledger.to_dict("list") == b.ledger.to_dict("list")
    assert a.decisions.to_dict("list") == b.decisions.to_dict("list")
    assert a.state == b.state


# ================================================================ 日程
def test_month_end_needs_next_trading_day_B4():
    cal = bdays("2026-12-01", 23)                       # 止于 2026-12-31
    assert cal[-1] == ts("2026-12-31")
    with pytest.raises(CalendarUnknown, match="2026-12-31"):
        is_decision_day(Schedule("month_end"), cal[-1], cal)
    longer = cal.append(pd.DatetimeIndex(["2027-01-04"]))
    assert is_decision_day(Schedule("month_end"), cal[-1], longer)
    assert not is_decision_day(Schedule("month_end"), cal[-2], longer)


def test_calendar_unknown_only_when_answer_depends_on_it():
    cal = bdays("2026-12-01", 23)
    assert is_decision_day(Schedule("day"), cal[-1], cal)
    assert not is_decision_day(Schedule("month_end", (6,)), cal[-1], cal)      # 12 月反正不决策


def test_schedule_months_and_weeks():
    cal = bdays("2024-01-01", 262)
    june = decision_days(Schedule("month_end", (6,)), cal, "2024-01-01", "2024-12-30")
    assert list(june) == [ts("2024-06-28")]
    weeks = decision_days(Schedule("week_end"), cal, "2024-01-01", "2024-01-31")
    assert list(weeks) == [ts(d) for d in ("2024-01-05", "2024-01-12", "2024-01-19", "2024-01-26")]
    holiday = cal.drop(ts("2024-01-05"))                                       # 周五休市 → 周四是周末最后一天
    assert is_decision_day(Schedule("week_end"), ts("2024-01-04"), holiday)


def test_fill_date_month_offset_B2_3():
    cal = bdays("2024-01-01", 80)                       # 止于 2024-04-19
    third = FillRule(lag_bars=None, month_day=3)
    late = FillRule(lag_bars=None, month_day=3, month_offset=2)
    assert fill_date(third, ts("2024-01-31"), cal) == ts("2024-02-05")
    assert fill_date(late, ts("2024-01-31"), cal) == ts("2024-03-05")
    assert fill_date(FillRule(lag_bars=1), ts("2024-01-31"), cal) == ts("2024-02-01")
    assert fill_date(FillRule(lag_bars=1), cal[-1], cal) is None
    assert fill_date(late, ts("2024-03-29"), cal) is None                      # 5 月还不在日历里
    with pytest.raises(ValueError, match="2024-02"):
        fill_date(FillRule(lag_bars=None, month_day=25), ts("2024-01-31"), cal)


# ================================================================ 成本与现金
def test_flat_and_side_costs():
    c = FlatCost(10)
    assert c.trade(ts("2024-01-02"), "A", -0.5) == pytest.approx(0.0005)
    assert c.scaled(2).trade(ts("2024-01-02"), "A", 0.5) == pytest.approx(0.001)
    s = SideCost(5, 15, {"B": (0, 100)})
    assert s.trade(ts("2024-01-02"), "A", 0.2) == pytest.approx(0.0001)
    assert s.trade(ts("2024-01-02"), "A", -0.2) == pytest.approx(0.0003)
    assert s.trade(ts("2024-01-02"), "B", 0.2) == 0
    assert s.scaled(2).trade(ts("2024-01-02"), "B", -0.2) == pytest.approx(0.004)


@pytest.mark.parametrize("market", ["cn", "hk", "us"])
def test_dated_cost_follows_factorlab_table(market):
    ours, theirs = DatedCost.from_factorlab(market), cost_model(market)
    for day in ("2001-01-02", "2008-04-23", "2008-04-24", "2008-09-19", "2021-07-30", "2021-08-02", "2023-08-25",
                "2023-08-28", "2023-11-17", "2026-01-05"):
        buy, sell = theirs.rates(day)
        assert ours.trade(ts(day), "X", 1.0) == pytest.approx(buy, abs=1e-15)
        assert ours.trade(ts(day), "X", -1.0) == pytest.approx(sell, abs=1e-15)
        assert ours.scaled(2).trade(ts(day), "X", -0.5) == pytest.approx(sell, abs=1e-15)


def test_dated_cost_rejects_unknown_market():
    with pytest.raises(ValueError, match="jp"):
        DatedCost.from_factorlab("jp")


def test_cash_uses_rate_known_the_day_before():
    cal = pd.DatetimeIndex(["2024-01-04", "2024-01-05", "2024-01-08"])
    rate = pd.Series([0.0365, 0.073, 0.99], index=cal)
    assert annual_rate_to_daily(rate, cal, 365).tolist() == pytest.approx([0.0, 0.0001, 0.0006])   # 周末 3 天
    assert annual_rate_to_daily(rate, cal, 252).tolist() == pytest.approx([0.0, 0.0365 / 252, 0.073 / 252])
    with pytest.raises(ValueError, match="2024-01-05"):
        annual_rate_to_daily(rate.iloc[1:], cal, 365)
    with pytest.raises(ValueError):
        annual_rate_to_daily(rate, cal, 250)


# ================================================================ 视图
def grab(panel, day: str, **rule_kw):
    """在某一天把视图拿出来看。"""
    box = {}

    def decide(view, state):
        if view.date == ts(day):
            box["view"] = view
        return None
    rule = Rule(decide, every="day", **rule_kw)
    run(rule, panel, make_cfg(panel), start=panel.close.index[0], end=ts(day))
    return box["view"]


def test_view_is_truncated_and_read_only():
    close = random_close(30, 3)
    panel = make_panel(close)
    before = close.copy()
    v = grab(panel, str(close.index[9].date()), lookback=5)
    h = v.history("close", 5)
    assert h.index.equals(close.index[5:10]) and h.equals(close.iloc[5:10])
    with pytest.raises(ValueError):
        h.iloc[0, 0] = 1.0
    base = h.to_numpy()
    while base.base is not None:                       # 顺着底层数组也摸不到未来
        base = base.base
    assert base.size == h.size
    assert v.last("close").equals(close.iloc[9])
    assert v.now == close.index[9] + pd.Timedelta(16, unit="h") and v.date == close.index[9]
    assert close.equals(before)


def test_view_handles_gaps_and_mixed_types():
    """表里缺日期、列类型不一时走另一条取数路径，结果口径相同：缺行为 NaN，仍是独立副本。"""
    close = random_close(30, 2)
    vol = close.drop(close.index[7])
    mixed = pd.DataFrame({"n": range(30), "t": ["a", "b", "c"] * 10}, index=close.index)
    panel = make_panel(close, extra={"vol": vol, "mixed": mixed})
    v = grab(panel, str(close.index[9].date()), lookback=5, fields=("close", "vol", "mixed"))
    got = v.history("vol", 5)
    assert got.index.equals(close.index[5:10]) and got.iloc[2].isna().all() and got.drop(close.index[7]).equals(vol.iloc[5:9])
    m = v.history("mixed", 2)
    assert m["t"].tolist() == ["c", "a"] and m["n"].tolist() == [8, 9]
    m.iloc[0, 0] = -1
    assert mixed["n"].tolist() == list(range(30))


def test_view_refuses_future_and_undeclared():
    close = random_close(30, 2)
    panel = make_panel(close, extra={"vol": close, "fwd_ret": close})
    v = grab(panel, str(close.index[9].date()), lookback=5)
    with pytest.raises(ValueError, match="不在交易日历里"):
        v.history("close", 2, end=v.date - pd.offsets.Week(weekday=6))
    assert v.violation is None
    with pytest.raises(LookaheadError):
        v.history("close", 2, end=close.index[10])
    with pytest.raises(LookaheadError):
        v.history("close", -1)
    with pytest.raises(LookaheadError, match="fwd_"):
        grab(panel, str(close.index[9].date()), fields=("close", "fwd_ret"))
    with pytest.raises(ValueError, match="lookback"):
        v.history("close", 6)
    with pytest.raises(ValueError, match="vol"):
        v.last("vol")
    with pytest.raises(ValueError, match="tier"):
        v.feature("tier")
    assert v.history("close", 2, end=close.index[8]).equals(close.iloc[7:9])


def test_view_hides_assets_not_listed_yet():
    close = random_close(30, 3)
    close.iloc[:15, 1] = NAN
    v = grab(make_panel(close), str(close.index[9].date()))
    assert list(v.assets) == ["S000", "S002"] and list(v.history("close", 1).columns) == ["S000", "S002"]
    assert list(grab(make_panel(close), str(close.index[15].date())).assets) == ["S000", "S001", "S002"]


def test_midnight_announcement_visible_next_day_N5():
    days = bdays("2021-04-26", 8)
    panel = make_panel(flat_close(days, A=1), features={"fin": announcements([("2021-04-28", 7.0)])})
    seen = {}
    rule = Rule(lambda v, s: seen.update({v.date: v.feature("fin")["value"].tolist()}), every="day", features=("fin",))
    run(rule, panel, make_cfg(panel), start=days[0], end=days[-1])
    assert seen[ts("2021-04-28")] == []                # 公告日收盘前读不到
    assert seen[ts("2021-04-29")] == [7.0]


def test_feature_time_is_strictly_before_close_E1():
    days = bdays("2021-04-26", 8)
    rows = [("2021-04-28 15:00", 1.0), ("2021-04-28 16:00", 2.0), ("2021-05-01", 3.0)]     # 最后一条是周六
    panel = make_panel(flat_close(days, A=1), features={"fin": announcements(rows)})
    seen = {}
    rule = Rule(lambda v, s: seen.update({v.date: v.feature("fin")["value"].tolist()}), every="day", features=("fin",))
    run(rule, panel, make_cfg(panel), start=days[0], end=days[-1])
    assert seen[ts("2021-04-28")] == [1.0]
    assert seen[ts("2021-04-29")] == [1.0, 2.0] == seen[ts("2021-04-30")]
    assert seen[ts("2021-05-03")] == [1.0, 2.0, 3.0]


def test_feature_copy_cannot_change_panel():
    days = bdays("2021-04-26", 8)
    panel = make_panel(flat_close(days, A=1), features={"fin": announcements([("2021-04-26", 7.0)])})

    def decide(view, state):
        table = view.feature("fin")
        table.loc[:, "value"] = -1.0
        return None
    run(Rule(decide, every="day", features=("fin",)), panel, make_cfg(panel), start=days[0], end=days[-1])
    assert panel.features["fin"].table["value"].tolist() == [7.0]


def test_rng_depends_on_seed_and_day_only():
    close = random_close(30, 2)
    panel = make_panel(close)

    def draws(seed, start):
        out = {}
        rule = Rule(lambda v, s: out.update({v.date: v.rng().random(3).tolist()}), every="day")
        run(rule, panel, make_cfg(panel, seed=seed), start=close.index[start], end=close.index[-1])
        return out
    a, b, c = draws(0, 0), draws(0, 10), draws(1, 0)
    day = close.index[20]
    assert a[day] == b[day] != c[day] and a[day] != a[close.index[21]]


def test_lookback_too_short_means_not_asked():
    close = random_close(30, 2)
    rule = Rule(lambda v, s: None, every="day", lookback=10)
    panel = make_panel(close)
    run(rule, panel, make_cfg(panel), start=close.index[0], end=close.index[-1])
    assert rule.asked[0] == close.index[9]


def test_hindsight_feature_flags_result_C3():
    close = random_close(30, 1)
    table = pd.DataFrame({"available_at": [close.index[0]], "x": [1.0]})
    kw = dict(start=close.index[0], end=close.index[-1])
    rule = Rule(lambda v, s: None, every="day", features=("f",))
    bad = make_panel(close, features={"f": Feature(table, hindsight=True)})
    ok = make_panel(close, features={"f": Feature(table)})
    assert "hindsight" in run(rule, bad, make_cfg(bad), **kw).flags
    assert "hindsight" not in run(rule, ok, make_cfg(ok), **kw).flags


# ================================================================ 手算例
# 3 只资产、6 天；A、B、C 初始 50% / 25% / 25%，首次建仓不计费，单边成本 1%，随价漂移，次日收盘成交。
#
#        d1    d2    d3    d4    d5     d6
#   A    10    10    11    11    12.1   12.1
#   B    20    20    20    停牌   22     22
#   C    5     5     5     （最后交易日 d3，按 0.8 转现金）
#   现金日收益只有 d6 是 1%，其余为 0。
#   决策：d1 → {A .5, B .25, C .25}（d2 成交）；d3 → {A 1}（d4 成交）。
#
# d2  建仓：A .5，B .25，C .25，净值 1
# d3  A .5 × 11/10 = .55；净值 .55 + .25 + .25 = 1.05
# d4  C 终止：现金 .25 × .8 = .2；净值 .55 + .25 + .2 = 1.0
#     B 停牌卖不掉，占 .25；A 的目标 1 缩到 1 − .25 = .75；买入 .75 − .55 = .20，成本 .20 × 1% = .002
#     成交后净值 1 × (1 − .002) = .998；B 仍是 .25，A = .998 − .25 = .748，现金 0
# d5  A .748 × 12.1/11 = .8228；B .25 × 22/20 = .275；成交前净值 1.0978
#     B 复牌卖出，成本 1% × .275 / 1.0978 = .00250501…（占净值），金额 .00275；净值 1.09505；现金 .27225
# d6  现金 .27225 × 1.01 = .2749725；净值 .8228 + .2749725 = 1.0977725
HAND_DAYS = pd.bdate_range("2024-03-04", periods=6)


def hand_case():
    close = pd.DataFrame({"A": [10, 10, 11, 11, 12.1, 12.1], "B": [20, 20, 20, NAN, 22, 22],
                          "C": [5, 5, 5, NAN, NAN, NAN]}, index=HAND_DAYS, dtype=float)
    d = HAND_DAYS
    panel = make_panel(close, terminations=[("C", d[2], 0.8, d[2])])
    cfg = make_cfg(panel, costs=FlatCost(100), cash=pd.Series([0, 0, 0, 0, 0, 0.01], index=d))
    targets = {d[0]: {"A": 0.5, "B": 0.25, "C": 0.25}, d[2]: {"A": 1.0}}
    return targets, panel, cfg


def test_hand_calculated_example():
    targets, panel, cfg = hand_case()
    d = HAND_DAYS
    r = run_targets(targets, panel, cfg, start=d[1], end=d[5])
    assert r.nav.index.equals(d[1:])
    assert r.nav.tolist() == pytest.approx([1.0, 1.05, 0.998, 1.09505, 1.0977725], abs=1e-15)
    assert r.daily["cost"].tolist() == pytest.approx([0, 0, 0.002, 0.00275 / 1.0978, 0], abs=1e-15)
    assert r.daily["cash_weight"].tolist() == pytest.approx([0, 0, 0, 0.27225 / 1.09505, 0.2749725 / 1.0977725], abs=1e-15)
    assert r.daily["weights"].iloc[2] == pytest.approx({"A": 0.748 / 0.998, "B": 0.25 / 0.998}, abs=1e-15)
    assert list(r.ledger.columns) == list(LEDGER_COLUMNS)
    rows = [(x.decided_on, x.filled_on, x.asset, round(x.weight_before, 6), round(x.weight_after, 6), x.price)
            for x in r.ledger.itertuples()]
    assert rows == [
        (d[0], d[1], "A", 0.0, 0.5, 10.0), (d[0], d[1], "B", 0.0, 0.25, 20.0), (d[0], d[1], "C", 0.0, 0.25, 5.0),
        (d[2], d[3], "A", 0.55, 0.749499, 11.0), (d[2], d[4], "B", 0.250501, 0.0, 22.0)]
    assert r.ledger["cost"].tolist() == pytest.approx([0, 0, 0, 0.002, 0.00275 / 1.0978], abs=1e-15)
    assert "terminated:C" in r.daily["flags"].iloc[2] and "missing_price:B" in r.daily["flags"].iloc[2]
    assert set(r.flags) == {"terminated", "missing_price", "scaled_buys", "deferred"}
    assert r.meta["missing_price"] == {"B": 1}


def render(result) -> str:
    lines = [f"{t.date()} {row.nav:.12f} {row.cost:.10f} {row.cash_weight:.10f} "
             + " ".join(f"{a}={w:.10f}" for a, w in row.weights.items()) + " " + ",".join(row["flags"])
             for t, row in result.daily.iterrows()]
    lines += [f"{x.decided_on.date()}>{x.filled_on.date()} {x.asset} {x.weight_before:.10f}>{x.weight_after:.10f} "
              f"@{x.price:g} {x.cost:.10f}" for x in result.ledger.itertuples()]
    return "\n".join(line.rstrip() for line in lines)


GOLDEN = """\
2024-03-05 1.000000000000 0.0000000000 0.0000000000 A=0.5000000000 B=0.2500000000 C=0.2500000000
2024-03-06 1.050000000000 0.0000000000 0.0000000000 A=0.5238095238 B=0.2380952381 C=0.2380952381
2024-03-07 0.998000000000 0.0020000000 0.0000000000 A=0.7494989980 B=0.2505010020 missing_price:B,terminated:C,scaled_buys,deferred:B
2024-03-08 1.095050000000 0.0025050100 0.2486187845 A=0.7513812155
2024-03-11 1.097772500000 0.0000000000 0.2504822265 A=0.7495177735
2024-03-04>2024-03-05 A 0.0000000000>0.5000000000 @10 0.0000000000
2024-03-04>2024-03-05 B 0.0000000000>0.2500000000 @20 0.0000000000
2024-03-04>2024-03-05 C 0.0000000000>0.2500000000 @5 0.0000000000
2024-03-06>2024-03-07 A 0.5500000000>0.7494989980 @11 0.0020000000
2024-03-06>2024-03-08 B 0.2505010020>0.0000000000 @22 0.0025050100"""


def test_golden_text():
    targets, panel, cfg = hand_case()
    r = run_targets(targets, panel, cfg, start=HAND_DAYS[1], end=HAND_DAYS[5])
    assert render(r).replace("-0.0000000000", "0.0000000000") == GOLDEN


# ================================================================ 记账语义
def test_constant_hold_is_free_and_charges_only_target_change_B2_1():
    """constant：每天免费拉回目标，换仓差额按旧目标 → 新目标算（e1.py:98-106）。"""
    d = bdays("2024-01-01", 5)
    panel = make_panel(flat_close(d, A=[100, 100, 110, 121, 121]))
    cfg = make_cfg(panel, costs=FlatCost(100), hold="constant")
    r = run_targets({d[0]: {"A": 0.5}, d[2]: {"A": 0.8}}, panel, cfg, start=d[1], end=d[4])
    # d3：1 + .5 × 10% = 1.05；d4：1.05 × 1.05，拉回 .5 后换到 .8，成本 .3 × 1%
    assert r.nav.tolist() == pytest.approx([1, 1.05, 1.1025 * 0.997, 1.1025 * 0.997], abs=1e-15)
    assert r.daily["cost"].tolist() == pytest.approx([0, 0, 0.003, 0], abs=1e-15)
    assert "free_rebalance" in r.flags
    drift = run_targets({d[0]: {"A": 0.5}, d[2]: {"A": 0.8}}, panel, replace(cfg, hold="drift"), start=d[1], end=d[4])
    # drift：.5 → .605 / 1.105，差额只有 .8 − .547511
    assert drift.daily["cost"].iloc[2] == pytest.approx(0.01 * (0.8 - 0.605 / 1.105), abs=1e-15)
    assert "free_rebalance" not in drift.flags


def test_constant_hold_skips_pullback_when_a_price_is_missing():
    d = bdays("2024-01-01", 5)
    panel = make_panel(flat_close(d, A=[100, 100, 110, 110, 110], B=[10, 10, NAN, 10, 10]))
    cfg = make_cfg(panel, hold="constant")
    r = run_targets({d[0]: {"A": 0.5, "B": 0.5}}, panel, cfg, start=d[1], end=d[4])
    assert "rebalance_skipped" in r.daily["flags"].iloc[1]
    assert r.daily["weights"].iloc[1]["A"] == pytest.approx(0.55 / 1.05)
    assert r.daily["weights"].iloc[2]["A"] == pytest.approx(0.5)


@pytest.mark.parametrize("charge, end_nav", [(False, 1.0), (True, 0.99)])
def test_charge_initial_B2_2(charge, end_nav):
    d = bdays("2024-01-01", 4)
    panel = make_panel(flat_close(d, A=10))
    r = run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel, costs=FlatCost(100), charge_initial=charge),
                    start=d[1], end=d[3])
    assert r.nav.iloc[0] == 1.0                          # 起点是成交前的净值，建仓成本体现在次日
    assert r.nav.iloc[-1] == pytest.approx(end_nav, abs=1e-15)
    assert r.daily["cost"].iloc[0] == pytest.approx(1 - end_nav)


def test_first_cash_decision_counts_as_funding():
    """第一次决策就是空仓时，之后的买入照常收费（双低与演练都这样算）。"""
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=10))
    r = run_targets({d[0]: {}, d[2]: {"A": 1.0}}, panel, make_cfg(panel, costs=FlatCost(100)), start=d[1], end=d[5])
    assert r.nav.iloc[-1] == pytest.approx(0.99)


def test_termination_turns_into_cash_without_fee_B2_4():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, 10, NAN, NAN, NAN], B=10), terminations=[("A", d[2], 1.2, d[1])])
    cfg = make_cfg(panel, costs=FlatCost(100), cash=pd.Series(0.01, index=d))
    r = run_targets({d[0]: {"A": 0.5, "B": 0.5}}, panel, cfg, start=d[1], end=d[5])
    # d3 收盘后终止，d4 按 1.2 转现金 .6（当天先计息后转，不得息），d5、d6 各计息 1%
    assert r.nav.tolist() == pytest.approx([1, 1, 1.1, 0.5 + 0.6 * 1.01, 0.5 + 0.6 * 1.01**2], abs=1e-15)
    assert r.daily["cost"].sum() == 0
    assert "A" not in r.state.positions and "A" not in r.state.targets
    assert "terminated:A" in r.daily["flags"].iloc[2] and "missing_price" not in r.flags


def test_termination_waits_until_it_is_known():
    d = bdays("2024-01-01", 7)
    panel = make_panel(flat_close(d, A=[10, 10, 10, NAN, NAN, NAN, NAN]), terminations=[("A", d[2], 0.5, d[4])])
    r = run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel), start=d[1], end=d[6])
    assert r.nav.tolist() == pytest.approx([1, 1, 1, 1, 0.5, 0.5])         # d5 公告（零点），d6 才转
    assert r.meta["missing_price"] == {"A": 2}


def test_locked_position_scales_other_buys_B2_5():
    """旧仓 5% 停牌、新目标合计 100% → 其余缩到合计 95%，复牌后只卖它。"""
    d = bdays("2024-01-01", 6)
    names = [f"N{i}" for i in range(4)]
    close = flat_close(d, OLD=[10, 10, 10, NAN, 10, 10], KEEP=10, **{n: 10 for n in names})
    panel = make_panel(close)
    r = run_targets({d[0]: {"OLD": 0.05, "KEEP": 0.95}, d[2]: {n: 0.25 for n in names}}, panel,
                    make_cfg(panel, costs=FlatCost(10)), start=d[1], end=d[5])
    w = r.daily["weights"].iloc[2]
    assert sum(w[n] for n in names) == pytest.approx(0.95, abs=2e-4) and sum(w.values()) <= 1 + 1e-12
    assert w["OLD"] == pytest.approx(0.05, abs=2e-4)
    assert r.daily["cash_weight"].min() >= -1e-15
    later = r.ledger[r.ledger["filled_on"] == d[4]]
    assert later["asset"].tolist() == ["OLD"] and later["weight_after"].tolist() == [0.0]
    assert r.daily["cost"].iloc[3] == pytest.approx(0.001 * w["OLD"])


def test_missing_price_beyond_max_defer_raises():
    d = bdays("2024-01-01", 10)
    panel = make_panel(flat_close(d, A=[10.0] * 3 + [NAN] * 7, B=10))
    fill = FillRule(max_defer=2)
    targets = {d[0]: {"A": 1.0}, d[2]: {"B": 1.0}}
    run_targets(targets, panel, make_cfg(panel, fill=fill), start=d[1], end=d[4])       # d4 到期，d5 顺延一天，还没超
    with pytest.raises(MissingPrice, match="A.*terminations"):
        run_targets(targets, panel, make_cfg(panel, fill=fill), start=d[1], end=d[5])


def test_unknown_asset_and_days_without_data_raise():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d[:5], A=10), calendar=d)
    with pytest.raises(MissingPrice, match="ZZZ"):
        run_targets({d[0]: {"ZZZ": 1.0}}, panel, make_cfg(panel), start=d[1], end=d[3])
    with pytest.raises(MissingPrice, match="2024-01-08"):
        run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel), start=d[1], end=d[5])


def test_weights_may_overshoot_only_by_float_noise():
    rng = np.random.default_rng(0)
    d = bdays("2024-01-01", 4)
    panel = make_panel(flat_close(d, **{f"A{i}": 10 for i in range(20)}))
    over = 0
    for _ in range(200):
        w = rng.random(20)
        w = (w / w.sum()).tolist()
        over += sum(w) > 1
        r = run_targets({d[0]: {f"A{i}": x for i, x in enumerate(w)}}, panel, make_cfg(panel), start=d[1], end=d[2])
        assert r.nav.iloc[-1] == pytest.approx(1.0, abs=1e-14)
    assert over > 0                                      # 浮点和大于 1 确实常见
    for bad in ({"A0": 1.01}, {"A0": 0.5, "A1": -0.1}, {"A0": NAN}):
        with pytest.raises(LeverageError, match="2024-01-01"):
            run_targets({d[0]: bad}, panel, make_cfg(panel), start=d[1], end=d[2])


def test_leverage_needs_reason_and_is_flagged():
    d = bdays("2024-01-01", 4)
    panel = make_panel(flat_close(d, A=[10, 10, 11, 11]))
    cfg = make_cfg(panel, cash=pd.Series(0.01, index=d), allow_leverage_reason="对照：1.5 倍")
    r = run_targets({d[0]: {"A": 1.5}}, panel, cfg, start=d[1], end=d[2])
    assert r.nav.iloc[-1] == pytest.approx(1.5 * 1.1 - 0.5 * 1.01) and "leverage" in r.flags


def test_late_fill_keeps_decisions_before_start_N1():
    """6 月末决策、8 月第一个交易日成交、7 月 3 日起算：6 月末那次不能丢。"""
    cal = bdays("1966-01-03", 600)
    close = pd.DataFrame({"A": np.linspace(10, 20, 600)}, index=cal)
    panel = make_panel(close)
    rule = Rule(lambda v, s: Decision({"A": 1.0} if v.date.year == 1966 else {}, note=str(v.date.year)),
                months=(6,))
    late = make_cfg(panel, fill=FillRule(lag_bars=None, month_day=1, month_offset=2))
    r = run(rule, panel, late, start="1967-07-03", end="1967-12-29")
    assert r.decisions["decided_on"].tolist() == [ts("1966-06-30"), ts("1967-06-30")]
    assert r.nav.index[0] == ts("1967-07-03") and r.nav.iloc[0] == 1.0
    assert r.daily.loc["1967-07-31", "weights"] == {"A": 1.0}
    assert r.daily.loc["1967-08-01", "weights"] == {}
    assert list(r.decisions.columns) == list(DECISION_COLUMNS)


def test_target_terminated_before_fill_stays_cash_N2():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, NAN, NAN, NAN, NAN], B=10), terminations=[("A", d[1], 1.0, d[1])])
    cfg = make_cfg(panel, fill=FillRule(lag_bars=2))
    r = run_targets({d[1]: {"A": 0.4, "B": 0.6}}, panel, cfg, start=d[3], end=d[5])
    assert r.daily["weights"].iloc[0] == pytest.approx({"B": 0.6}) and r.daily["cash_weight"].iloc[0] == pytest.approx(0.4)
    assert "target_terminated:A" in r.daily["flags"].iloc[0] and r.state.pending == ()


def test_step_returns_fills_and_decision_N3():
    d = bdays("2024-01-30", 5)                            # 1-31 是月末
    panel = make_panel(flat_close(d, A=10))
    cfg = make_cfg(panel)
    rule = Rule(lambda v, s: Decision({"A": 1.0}, note="买"))
    state = init_state()
    rows = []
    for t in d[:4]:
        state, row = step(state, t, panel, rule, cfg)
        rows.append(row)
    assert rows[0].decision is None and rows[0].fills == ()
    assert set(DECISION_COLUMNS) <= set(rows[1].decision)
    assert rows[1].decision["decided_on"] == d[1] and rows[1].decision["target"] == {"A": 1.0}
    assert len(rows[1].decision["view_hash"]) == 64
    assert [tuple(f) for f in rows[2].fills] == [LEDGER_COLUMNS]
    assert rows[2].fills[0]["asset"] == "A" and rows[2].fills[0]["note"] == "买"


def test_same_bar_fill_happens_same_day_N4():
    d = bdays("2024-01-30", 5)
    panel = make_panel(flat_close(d, A=[10, 10, 11, 11, 11]))
    cfg = make_cfg(panel, fill=FillRule(lag_bars=0, same_bar_reason="对照"))
    r = run(Rule(lambda v, s: Decision({"A": 1.0})), panel, cfg, start=d[0], end=d[3])
    assert r.ledger["filled_on"].tolist() == [d[1]] and r.nav.tolist() == pytest.approx([1, 1, 1.1, 1.1])
    assert "same_bar" in r.flags and r.state.pending == ()


def test_partial_deferral_does_not_redo_the_rest_N6():
    """20 只里 1 只停牌：先成交 19 只，存盘再读，次日只补这一只，不重复收费。"""
    d = bdays("2024-01-01", 5)
    cols = {f"A{i:02d}": [10.0] * 5 for i in range(20)}
    cols["A07"] = [10, NAN, NAN, 10, 10]
    panel = make_panel(flat_close(d, **cols))
    cfg = make_cfg(panel, costs=FlatCost(100), charge_initial=True)
    targets = {d[0]: {a: 0.05 for a in cols}}
    first = run_targets(targets, panel, cfg, start=d[1], end=d[2])
    assert len(first.ledger) == 19
    order = first.state.pending[0]
    assert order.only == ("A07",) and order.deferred == 2 and len(order.target) == 20
    saved = state_from_json(state_to_json(first.state))
    assert saved == first.state
    whole = run_targets(targets, panel, cfg, start=d[1], end=d[4])
    assert whole.ledger["asset"].tolist().count("A07") == 1 and len(whole.ledger) == 20
    assert whole.daily["cost"].tolist() == pytest.approx([0.0095, 0, 0.0005, 0], rel=1e-2)


def test_state_targets_hold_actual_weights_N6():
    """constant 下停牌的旧仓：复牌当天不能先免费拉回再成交，差额必须全额收费。"""
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, OLD=[10, 10, 10, NAN, 10, 10], NEW=10))
    cfg = make_cfg(panel, costs=FlatCost(100), hold="constant")
    r = run_targets({d[0]: {"OLD": 1.0}, d[2]: {"OLD": 0.2, "NEW": 0.8}}, panel, cfg, start=d[1], end=d[4])
    assert r.daily["weights"].iloc[2] == {"OLD": 1.0}           # 全仓停牌，什么也买不了
    assert r.daily["cost"].iloc[3] == pytest.approx(0.008)      # 1.0 → 0.2 全额收费
    assert r.state.targets == pytest.approx({"OLD": 0.2})


def test_newer_order_replaces_older_ones():
    """每日决策、下月第 3 日成交：同一天到期 20 多张单，只按最后一次决策成交一次。"""
    cal = bdays("2024-01-01", 60)
    panel = make_panel(pd.DataFrame({"A": 10.0, "B": 10.0}, index=cal))
    rule = Rule(lambda v, s: Decision({"A" if v.date.month % 2 else "B": 1.0}), every="day")
    cfg = make_cfg(panel, fill=FillRule(lag_bars=None, month_day=3), costs=FlatCost(10))
    r = run(rule, panel, cfg, start="2024-02-05", end="2024-03-08")
    assert r.ledger["filled_on"].nunique() == 2 and set(r.ledger["decided_on"]) == {ts("2024-01-31"), ts("2024-02-29")}


def test_order_and_cost_sequence_uses_nav_before_trade():
    d = bdays("2024-01-01", 5)
    panel = make_panel(flat_close(d, A=10, B=10))
    r = run_targets({d[0]: {"A": 1.0}, d[1]: {"B": 1.0}}, panel, make_cfg(panel, costs=SideCost(10, 20)),
                    start=d[1], end=d[3])
    assert r.nav.tolist() == pytest.approx([1, 1 - 0.003, 1 - 0.003], abs=1e-15)      # 卖 20 基点 + 买 10 基点


def test_no_decision_before_start_means_cash():
    d = bdays("2024-01-01", 5)
    panel = make_panel(flat_close(d, A=[10, 10, 11, 12, 13]))
    r = run_targets({d[2]: {"A": 1.0}}, panel, make_cfg(panel, cash=pd.Series(0.01, index=d)), start=d[0], end=d[4])
    assert r.nav.tolist() == pytest.approx([1, 1.01, 1.01**2, 1.01**3, 1.01**3 * 13 / 12])


def test_missing_cash_return_raises():
    d = bdays("2024-01-01", 5)
    panel = make_panel(flat_close(d, A=10))
    with pytest.raises(ValueError, match="2024-01-04"):
        run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel, cash=pd.Series(0.0, index=d[:3])), start=d[1], end=d[4])


# ================================================================ 续跑
def stateful_rule() -> Rule:
    """状态里故意放整数键和元组（B4）；目标依赖状态、持仓和价格。"""
    def decide(view, state):
        count = state.get("1", state.get(1, 0)) + 1
        px = view.history("close", 11)
        gain = (px.iloc[-1] / px.iloc[0]).dropna().sort_values(ascending=False)
        picks = [a for a in gain.index[:6] if a not in state.get("w", ())][:5]
        w = 0.19 if sum(view.held().values()) < 0.93 else 0.18
        return Decision({a: w for a in picks}, state={1: count, "w": (picks[-1], "x")}, note=f"第 {count} 次")
    return Rule(decide, every="week_end", lookback=11, name="stateful")


def messy_panel():
    """含停牌、终止、晚上市的合成面板。"""
    close = random_close(90, 8, seed=5, start="2024-01-01")
    close.iloc[:20, 7] = NAN
    for j, row in enumerate(range(24, 58, 5)):           # 每周轮流停牌几天，跨过周一的成交日
        close.iloc[row:row + 2 + j % 3, j] = NAN
    close.iloc[60:, 4] = NAN
    close.iloc[72:, 2] = NAN
    cal = bdays("2024-01-01", 100)
    cash = pd.Series(np.linspace(0.0001, 0.0002, 100), index=cal)
    panel = make_panel(close, calendar=cal, terminations=[("S004", close.index[59], 0.97, close.index[58]),
                                                                ("S002", close.index[71], 0.9, close.index[70])])
    return panel, cash


@pytest.mark.parametrize("hold", ["drift", "constant"])
@pytest.mark.parametrize("fill", [FillRule(), FillRule(lag_bars=3), FillRule(lag_bars=None, month_day=2)],
                         ids=["lag1", "lag3", "month_day"])
def test_split_run_is_bitwise_identical_B4(hold, fill):
    """任意一天存盘（JSON 往返）再续跑：净值、逐日表、台账、决策、状态都用 == 比。"""
    panel, cash = messy_panel()
    cfg = make_cfg(panel, fill=fill, costs=FlatCost(12), cash=cash, hold=hold, charge_initial=True)
    days = panel.close.index
    whole = run(stateful_rule(), panel, cfg, start=days[15], end=days[-1])
    if fill.month_day is None:
        assert {"missing_price", "deferred", "terminated"} <= set(whole.flags)     # 样例确实碰到这些情形
    pending_seen = deferred_seen = False
    rows = {name: getattr(whole, name).to_dict("records") for name in ("daily", "ledger", "decisions")}
    state = run(stateful_rule(), panel, cfg, start=days[15], end=days[15]).state
    for cut in range(15, len(days) - 1):                  # 每一天都存盘续跑一次，不抽样
        if cut > 15:
            state, _ = step(state, days[cut], panel, stateful_rule(), cfg)
        saved = state_from_json(state_to_json(state))
        pending_seen |= bool(saved.pending)
        deferred_seen |= any(o.only for o in saved.pending)
        b = run(stateful_rule(), panel, cfg, start=days[15], end=days[-1], state=saved)
        assert b.nav.tolist() == whole.nav.tolist()[cut - 14:]
        assert b.daily.to_dict("records") == rows["daily"][cut - 14:]
        assert b.ledger.to_dict("records") == [x for x in rows["ledger"] if x["filled_on"] > days[cut]]
        assert b.decisions.to_dict("records") == [x for x in rows["decisions"] if x["decided_on"] > days[cut]]
        assert b.state == whole.state
    assert pending_seen and (deferred_seen or fill.month_day is not None)


def test_run_equals_consecutive_steps():
    panel, cash = messy_panel()
    cfg = make_cfg(panel, costs=FlatCost(12), cash=cash)
    days = panel.close.index
    whole = run(stateful_rule(), panel, cfg, start=days[0], end=days[-1])
    rule, state, rows = stateful_rule(), init_state(), []
    for t in days:
        state, row = step(state, t, panel, rule, cfg)
        state = state_from_json(state_to_json(state))
        rows.append(row)
    assert [r.nav for r in rows] == whole.nav.tolist()
    assert [f for r in rows for f in r.fills] == whole.ledger.to_dict("records")
    assert [r.weights for r in rows] == whole.daily["weights"].tolist()
    assert state == whole.state


def test_run_targets_matches_run_on_same_decisions():
    panel, cash = messy_panel()
    cfg = make_cfg(panel, costs=FlatCost(12), cash=cash)
    days = panel.close.index
    main = run(stateful_rule(), panel, cfg, start=days[15], end=days[-1])
    targets = dict(zip(main.decisions["decided_on"], main.decisions["target"]))
    again = run_targets(targets, panel, cfg, start=days[15], end=days[-1])
    assert again.nav.tolist() == main.nav.tolist() and again.daily.to_dict("list") == main.daily.to_dict("list")
    assert again.ledger.drop(columns="note").to_dict("list") == main.ledger.drop(columns="note").to_dict("list")


def test_restated_prices_do_not_move_nav_B3():
    """一拆二后历史复权价整体减半：续跑净值与不减半时逐位相同（减半在二进制里是精确的）。"""
    panel, cash = messy_panel()
    cfg = make_cfg(panel, costs=FlatCost(12), cash=cash)
    days = panel.close.index
    whole = run(stateful_rule(), panel, cfg, start=days[15], end=days[-1])
    halved = replace(panel, close=panel.close / 2)
    for cut in (24, 30, 34, 47, 60):                           # 含停牌中、顺延中
        a = run(stateful_rule(), panel, cfg, start=days[15], end=days[cut])
        b = run(stateful_rule(), halved, cfg, start=days[15], end=days[-1], state=state_from_json(state_to_json(a.state)))
        assert a.nav.tolist() + b.nav.tolist() == whole.nav.tolist()


def test_new_listing_in_later_panel_does_not_change_nav():
    panel, cash = messy_panel()
    cfg = make_cfg(panel, costs=FlatCost(12), cash=cash)
    days = panel.close.index
    wide = panel.close.copy()
    wide.insert(0, "AAA", NAN)
    whole = run(stateful_rule(), panel, cfg, start=days[15], end=days[-1])
    a = run(stateful_rule(), panel, cfg, start=days[15], end=days[40])
    b = run(stateful_rule(), replace(panel, close=wide), cfg, start=days[15], end=days[-1], state=a.state)
    assert a.nav.tolist() + b.nav.tolist() == whole.nav.tolist() and b.state == whole.state


def test_calendar_unknown_stops_the_day_before_B4():
    """日历停在 12-31：抛错并停在 12-30；补上日历后与一次跑完相同，12 月末的决策还在。"""
    close = random_close(280, 4, seed=3, start="2025-12-29")
    full_cal = close.index
    short = full_cal[full_cal <= "2026-12-31"]
    long_panel = make_panel(close)
    short_panel = make_panel(close.loc[short])
    rule = lambda: momentum(top=2, lookback=5)  # noqa: E731
    kw = dict(start="2026-11-02")
    with pytest.raises(CalendarUnknown, match="2026-12-31"):
        run(rule(), short_panel, make_cfg(short_panel), end="2026-12-31", **kw)
    a = run(rule(), short_panel, make_cfg(short_panel), end="2026-12-30", **kw)
    with pytest.raises(CalendarUnknown):
        step(a.state, "2026-12-31", short_panel, rule(), make_cfg(short_panel))
    assert a.state.date == "2026-12-30"
    b = run(rule(), long_panel, make_cfg(long_panel), end="2027-01-08", state=a.state, **kw)
    whole = run(rule(), long_panel, make_cfg(long_panel), end="2027-01-08", **kw)
    assert a.nav.tolist() + b.nav.tolist() == whole.nav.tolist()
    assert ts("2026-12-31") in b.decisions["decided_on"].tolist()


def test_strategy_state_goes_through_json_every_time_B4():
    seen = []

    def decide(view, state):
        seen.append(dict(state))
        state["junk"] = 1                                   # 就地改传入的状态不算数
        return Decision(None, state={1: 0.5, "w": (1, 2)}) if len(seen) == 1 else None
    d = bdays("2024-01-01", 4)
    panel = make_panel(flat_close(d, A=10))
    r = run(Rule(decide, every="day"), panel, make_cfg(panel), start=d[0], end=d[3])
    assert seen == [{}, *[{"1": 0.5, "w": [1, 2]}] * 3]
    assert r.state.strategy_state == {"1": 0.5, "w": [1, 2]}


def test_strategy_state_must_be_json():
    d = bdays("2024-01-01", 4)
    panel = make_panel(flat_close(d, A=10))
    with pytest.raises(ValueError, match="2024-01-01.*JSON"):
        run(Rule(lambda v, s: Decision({}, state={"x": {1, 2}}), every="day"), panel, make_cfg(panel), start=d[0], end=d[2])


def test_step_must_follow_the_calendar():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=10))
    rule = Rule(lambda v, s: None, every="day")
    state, _ = step(init_state(), d[0], panel, rule, make_cfg(panel))
    with pytest.raises(ValueError, match="2024-01-02"):
        step(state, d[2], panel, rule, make_cfg(panel))
    with pytest.raises(ValueError):
        step(state, "2024-01-06", panel, rule, make_cfg(panel))


def test_view_hash_covers_what_was_read():
    """读过的价格、持仓、状态变了，哈希就变；没读过的变了，哈希不变。"""
    close = random_close(60, 3, start="2024-01-01")

    def hashes(panel, reads_held, state0=None):
        def decide(view, state):
            view.history("close", 5)
            if reads_held:
                view.held()
            return Decision({"S000": 0.5, "S001": 0.5}, state=state)
        rule = Rule(decide, lookback=5)
        r = run(rule, panel, make_cfg(panel), start=close.index[25], end=close.index[-2],
                state=init_state(state0) if state0 else None)
        return r.decisions["view_hash"].tolist()
    panel = make_panel(close)
    base = hashes(panel, False)
    assert hashes(panel, False) == base and hashes(panel, False, {"k": 1}) != base
    early = close.copy()
    early.iloc[24:26, 0] *= 1.1                             # 只动 1 月末那次读过之后、2 月末窗口之前的价格
    changed = make_panel(early)
    assert hashes(changed, False) == base
    assert hashes(changed, True)[0] == hashes(panel, True)[0] and hashes(changed, True)[1] != hashes(panel, True)[1]


# ================================================================ 审查 R1
FULL_WEIGHTS = [(i / 10, j / 10, (10 - i - j) / 10) for i in range(1, 9) for j in range(1, 10 - i)]


def test_no_room_means_no_purchase_R1():
    """满仓且全部停牌：额度的浮点零头（约 1e-16）不能拿去买新资产，否则它停牌后会拖垮整段回测。"""
    d = bdays("2024-01-01", 8)
    for w in FULL_WEIGHTS:
        for up, down in ((110, 90), (101, 99), (103, 100)):
            a, b, c = ([100, 100, p, NAN, NAN, p, p, p] for p in (up, down, 100))
            panel = make_panel(flat_close(d, A=a, B=b, C=c, D=100))
            r = run_targets({d[0]: dict(zip("ABC", w)), d[2]: {"D": 1.0}}, panel, make_cfg(panel, costs=FlatCost(10)),
                            start=d[1], end=d[6])
            assert "D" not in r.daily["weights"].iloc[2] and "D" not in r.ledger["asset"].tolist(), w


def test_tiny_target_without_room_is_not_an_error_R1():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, 10, NAN, 10, 10], B=10))
    r = run_targets({d[0]: {"A": 1.0}, d[2]: {"A": 1.0, "B": 1e-12}}, panel, make_cfg(panel, costs=FlatCost(10)),
                    start=d[1], end=d[5])
    assert r.daily["weights"].iloc[2] == {"A": 1.0}


def test_leverage_with_everything_halted_says_what_is_wrong_R1():
    """放开杠杆、满仓停牌还要再买：可动用的资金为 0，付不出成本；报错要说清楚，不能是除零。"""
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, 10, NAN, NAN, 10], B=10))
    cfg = make_cfg(panel, costs=FlatCost(10), allow_leverage_reason="对照")
    with pytest.raises(ValueError, match="2024-01-04.*可动用的资金 0"):
        run_targets({d[0]: {"A": 1.0}, d[2]: {"A": 1.0, "B": 0.5}}, panel, cfg, start=d[1], end=d[5])


def test_wiped_out_portfolio_stops_with_the_reason_R1():
    """持仓全部按 0 终止：当天换仓也好、剩 1e-16 现金也好，都报净值归零，不报成本模型的错。"""
    d = bdays("2024-01-01", 7)
    close = flat_close(d, A=[100, 100, 101, NAN, NAN, NAN, NAN], B=[100, 100, 99, NAN, NAN, NAN, NAN],
                       C=[100, 100, 100, NAN, NAN, NAN, NAN], D=100)
    panel = make_panel(close, terminations=[(a, d[2], 0.0, d[2]) for a in "ABC"])
    cfg = make_cfg(panel, costs=FlatCost(10))
    for w in FULL_WEIGHTS:
        for later in ({}, {d[2]: {"D": 1.0}}):
            with pytest.raises(LeverageError, match="2024-01-04.*净值"):
                run_targets({d[0]: dict(zip("ABC", w)), **later}, panel, cfg, start=d[1], end=d[5])


def test_end_after_the_calendar_raises_R1():
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=10))
    with pytest.raises(CalendarUnknown, match="2024-01-08.*2024-12-31"):
        run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel), start=d[1], end="2024-12-31")


@pytest.mark.parametrize("last_bar, known", [(pd.NaT, "2024-01-03"), ("2024-01-03", pd.NaT)])
def test_termination_dates_must_not_be_empty_R1(last_bar, known):
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, 10, NAN, NAN, NAN]),
                       terminations=[("A", pd.Timestamp(last_bar), 1.0, pd.Timestamp(known))])
    with pytest.raises(ValueError, match="terminations 里 A "):
        run_targets({d[0]: {"A": 1.0}}, panel, make_cfg(panel), start=d[1], end=d[5])


@pytest.mark.parametrize("then_crash", [False, True])
@pytest.mark.parametrize("future", ["2024-01-02", "2024-01-06", "2024-01-09"],
                         ids=["交易日", "周末", "日历之外"])
def test_swallowed_lookahead_still_stops_the_run_R1(then_crash, future):
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=10))

    def decide(view, state):
        try:
            view.history("close", 1, end=future)
        except (LookaheadError, ValueError):
            if then_crash:
                raise KeyError("x") from None
        return Decision({"A": 1.0})
    with pytest.raises(LookaheadError, match="2024-01-01"):
        run(Rule(decide, every="day"), panel, make_cfg(panel), start=d[1], end=d[3])


def test_constant_hold_keeps_targets_of_assets_not_in_the_fill_R1():
    """constant：B 停牌那天没拉回，C 的顺延单成交；A 已漂到 .5 以上，它的拉回目标仍是 .4，B 也仍是 .3。"""
    d = bdays("2024-01-01", 7)
    panel = make_panel(flat_close(d, A=[10, 10, 15, 15, 15, 15, 15], B=[10, 10, NAN, NAN, 10, 10, 10],
                                  C=[10, NAN, 10, 10, 10, 10, 10]))
    r = run_targets({d[0]: {"A": 0.4, "B": 0.3, "C": 0.3}}, panel, make_cfg(panel, hold="constant"), start=d[1], end=d[5])
    w = r.daily["weights"]
    assert w.iloc[1]["A"] == pytest.approx(0.5) and w.iloc[1]["C"] == pytest.approx(0.25)     # C 只剩 1 − .5 − .25 的额度
    assert w.iloc[3] == pytest.approx({"A": 0.4, "B": 0.3, "C": 0.25})
    assert r.state.targets == pytest.approx({"A": 0.4, "B": 0.3, "C": 0.25})


def test_constant_hold_charges_the_exit_of_a_halted_position_at_its_real_weight():
    """复核 N1：清仓单遇上 A 停牌，A 停牌时占比漂高；复牌当天直接卖出，不能先免费拉回原目标再按原目标收费。"""
    d = bdays("2024-01-01", 7)
    panel = make_panel(flat_close(d, A=[10, 10, NAN, NAN, 10, 10, 10], B=[10, 10, 10, 5, 5, 5, 5]))
    cfg = make_cfg(panel, hold="constant", costs=FlatCost(100))
    r = run_targets({d[0]: {"A": 0.1, "B": 0.9}, d[1]: {"B": 1.0}}, panel, cfg, start=d[1], end=d[5])
    held = r.daily["weights"].iloc[2]["A"]                                     # 复牌前一天收盘时实际占的比例
    sold = r.ledger[(r.ledger["asset"] == "A") & (r.ledger["filled_on"] == d[4])].iloc[0]
    assert held == pytest.approx(0.1 / 0.55) and sold["weight_before"] == pytest.approx(held)
    assert sold["cost"] == pytest.approx(held * 0.01)


@pytest.mark.parametrize("dust", [1e-9, 5e-10, 1e-12])
def test_selling_dust_while_everything_else_is_halted_does_not_stop_the_run(dust):
    """复核 N3：可动用资金按 0 算时，卖尘埃仓的成本不该中止整段回测。"""
    d = bdays("2024-01-01", 6)
    panel = make_panel(flat_close(d, A=[10, 10, NAN, NAN, 10, 10], B=[10] * 6))
    r = run_targets({d[0]: {"A": 1 - dust, "B": dust}, d[1]: {"A": 1.0}}, panel, make_cfg(panel, costs=FlatCost(100)), start=d[1], end=d[5])
    assert r.nav.iloc[-1] == pytest.approx(1, abs=1e-8) and not r.daily["weights"].iloc[-1].get("B")


# ================================================================ 性能
def test_performance_budget():
    """9 年 × 500 只、月度调仓。预算 run < 30 秒、run_targets < 1 秒；CI 机器慢，run_targets 上限放宽到 3 秒。"""
    close = random_close(9 * 252, 500, seed=2)
    panel = make_panel(close)
    cfg = make_cfg(panel, costs=DatedCost.from_factorlab("cn"))
    rule = momentum(top=500, lookback=252)
    t0 = time.process_time()                               # 用处理器时间：机器上别的任务不影响判断
    main = run(rule, panel, cfg, start=close.index[260], end=close.index[-2])
    t1 = time.process_time()
    targets = dict(zip(main.decisions["decided_on"], main.decisions["target"]))
    t2 = time.process_time()
    run_targets(targets, panel, cfg, start=close.index[260], end=close.index[-2])
    t3 = time.process_time()
    print(f"\nrun {t1 - t0:.2f}s  run_targets {t3 - t2:.2f}s  成交 {len(main.ledger)} 笔")
    assert t1 - t0 < 30 and t3 - t2 < 3
