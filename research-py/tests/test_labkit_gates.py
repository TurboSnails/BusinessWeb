"""labkit 门槛与等级。数字照 OFFENSE-OR-DEFENSE-2026-11-30.md。"""

import pytest

from labkit import gates as G
from labkit.types import Check


def check(i, lhs, op=">", rhs=0.0, on_fail="不通过"):
    return Check(i, i, lhs, op, rhs, on_fail)


def grade(metrics, checks, exploratory=False, seen_data=True):
    return G.judge(metrics, checks, exploratory=exploratory, seen_data=seen_data).grade


THREE = (check("n", "n", ">=", 5, "样本不足"), check("m", "m"), check("r", "r", on_fail="部分成立"))


@pytest.mark.parametrize("m, expect", [
    ({"n": 4, "m": -1, "r": -1}, "样本不足"),
    ({"n": 5, "m": -1, "r": -1}, "不通过"),
    ({"n": 5, "m": 1, "r": -1}, "部分成立"),
    ({"n": 5, "m": 1, "r": 1}, "历史未证伪"),
])
def test_priority(m, expect):
    assert grade(m, THREE) == expect


@pytest.mark.parametrize("value", [0.01, 0.20])
def test_misspelled_failure_grade_is_never_treated_as_success(value):
    with pytest.raises(ValueError, match="R3.*on_fail"):
        grade({"p": value}, [check("R3", "p", "<=", 0.10, "部分通过")])


def test_unseen_data_and_exploratory_cap():
    m = {"n": 5, "m": 1, "r": 1}
    assert grade(m, THREE, seen_data=False) == "历史通过"
    v = G.judge(m, THREE, exploratory=True, seen_data=False)
    assert v.grade == "线索" and v.exploratory and any("不能据此采用" in n for n in v.notes)
    assert grade({"n": 5, "m": 1, "r": -1}, THREE, exploratory=True) == "部分成立"


def test_missing_metric_fails_and_says_so():
    v = G.judge({"m": None, "r": float("nan"), "n": 9}, THREE, exploratory=False, seen_data=True)
    assert v.grade == "不通过"
    by = {r.check.id: r for r in v.results}
    assert [r.check.id for r in v.results] == ["n", "m", "r"]
    assert not by["m"].passed and by["m"].value is None and "缺指标 m" in by["m"].note
    assert not by["r"].passed and "缺指标 r" in by["r"].note


def test_rhs_may_be_a_metric_name():
    c = (check("o", "a", ">", "b"),)
    assert grade({"a": 2, "b": 1}, c) == "历史未证伪"
    v = G.judge({"a": 2}, c, exploratory=False, seen_data=True)
    assert v.grade == "不通过" and "缺指标 b" in v.results[0].note and v.results[0].threshold is None


def test_no_checks_is_an_error():
    with pytest.raises(ValueError):
        G.judge({}, (), exploratory=False, seen_data=True)


def test_duplicate_check_ids_rejected():
    with pytest.raises(ValueError, match="a"):
        G.judge({"m": 1}, (check("a", "m"), check("a", "m")), exploratory=False, seen_data=True)


def test_objective_gate():
    ok = {f"x.{k}{v}": val for v in ("", "@cost2x", "@late", "@drop_best_year")
          for k, val in (("cagr_pp", 0.5), ("dd_worse_pp", -1.0))}
    checks = G.objective_checks()
    assert grade(ok, checks) == "历史未证伪"
    assert grade({**ok, "x.cagr_pp": -0.5, "x.dd_worse_pp": -0.4}, checks) == "不通过"   # 年化差须大于回撤差
    assert grade({**ok, "x.cagr_pp": -1.1, "x.dd_worse_pp": -5}, checks) == "不通过"     # 年化下限 -1
    assert grade({**ok, "x.cagr_pp": -1.0, "x.dd_worse_pp": -5}, checks) == "历史未证伪"
    assert grade({**ok, "x.cagr_pp@cost2x": -2.0}, checks) == "部分成立"
    assert grade({k: v for k, v in ok.items() if not k.endswith("@late")}, checks) == "部分成立"


def offense_metrics(cagr, dd=3.0, sharpe=0.0):
    m = {"x.cagr_pp": cagr, "x.dd_worse_pp": dd, "x.sharpe": sharpe, "p.shift": 0.10}
    for v in ("@half1", "@half2", "@from2015"):
        m |= {f"x.cagr_pp{v}": 0.01, f"x.dd_worse_pp{v}": 6.0}
    for v in ("@late", "@cost2x"):
        m |= {f"x.cagr_pp{v}": cagr, f"x.dd_worse_pp{v}": dd}
    m["x.cagr_pp@drop_best_year"] = 0.01
    return m


@pytest.mark.parametrize("single, need", [(False, 1.0), (True, 2.0)])
def test_offense_numbers(single, need):
    checks = G.offense_checks(single_market=single, placebo="p.shift")
    assert grade(offense_metrics(need), checks) == "历史未证伪"
    assert grade(offense_metrics(need - 0.01), checks) == "不通过"
    assert grade(offense_metrics(need, dd=3.01), checks) == "不通过"
    assert grade(offense_metrics(need, sharpe=-0.01), checks) == "不通过"


@pytest.mark.parametrize("key, bad", [
    ("x.cagr_pp@half1", 0.0), ("x.dd_worse_pp@half2", 6.01), ("x.cagr_pp@late", 0.9), ("p.shift", 0.11),
    ("x.cagr_pp@drop_best_year", 0.0), ("x.dd_worse_pp@cost2x", 3.1), ("x.cagr_pp@from2015", 0.0),
])
def test_offense_robustness_gives_partial(key, bad):
    checks = G.offense_checks(single_market=False, placebo="p.shift")
    assert grade({**offense_metrics(1.0), key: bad}, checks) == "部分成立"


def defense_metrics(dd, cagr, tol):
    m = {"x.cagr_pp": cagr, "x.dd_worse_pp": dd, "s.cagr": 0.08, "k.cagr": 0.07, "p.shift": 0.05,
         "e.dd_worse_pp_drop_crisis": -0.1}
    for v in ("@half1", "@half2", "@from2015"):
        m |= {f"x.dd_worse_pp{v}": -0.1, f"x.cagr_pp{v}": -2 * tol}
    for v in ("@late", "@cost2x"):
        m |= {f"x.cagr_pp{v}": cagr, f"x.dd_worse_pp{v}": dd}
    return m


@pytest.mark.parametrize("single, dd, tol", [(False, -3.0, 0.5), (True, -10.0, 1.0)])
def test_defense_numbers(single, dd, tol):
    checks = G.defense_checks(single_market=single, placebo="p.shift", d3="cagr",
                              drop_crisis="e.dd_worse_pp_drop_crisis")
    ok = defense_metrics(dd, -tol, tol)
    assert grade(ok, checks) == "历史未证伪"
    assert grade(defense_metrics(dd + 0.01, -tol, tol), checks) == "不通过"
    assert grade(defense_metrics(dd, -tol - 0.01, tol), checks) == "不通过"
    assert grade({**ok, "s.cagr": 0.07}, checks) == "不通过"
    assert grade({**ok, "x.cagr_pp@half1": -2 * tol - 0.01}, checks) == "部分成立"
    assert grade({**ok, "x.dd_worse_pp@from2015": 0.0}, checks) == "部分成立"
    assert grade({**ok, "e.dd_worse_pp_drop_crisis": 0.0}, checks) == "部分成立"


def test_defense_d3_can_be_written_by_the_study():
    d3 = Check("D3", "同年化下回撤更浅", "s.maxdd", ">", "e.k_same_cagr_maxdd")
    checks = G.defense_checks(single_market=True, placebo="p.shift", d3=d3, drop_crisis="e.c")
    assert d3 in checks and not any(c.rhs == "k.cagr" for c in checks)
    with pytest.raises(ValueError):
        G.defense_checks(single_market=True, placebo="p.shift", d3="dd", drop_crisis="e.c")


# research/E-new-strategy.md 第 7.4 节「结论写法」（任务书把「值得前推」改为「线索」）
def pair(i, suffix, on_fail="不通过"):
    return (Check(f"{i}a", f"{i} 年化差 > 回撤加深", f"x.cagr_pp{suffix}", ">", f"x.dd_worse_pp{suffix}", on_fail),
            Check(f"{i}b", f"{i} 年化差 >= -1", f"x.cagr_pp{suffix}", ">=", -1.0, on_fail))


DRILL = (
    Check("sample", "离场至少 5 次", "e.exits", ">=", 5, "样本不足"),
    *pair("main", ""),
    *pair("R2", "@e_2010"),
    Check("R4", "循环平移", "p.shift", "<=", 0.05),
    *pair("R5", "@e_drop_exit"),
    *pair("R1-first", "@e_to2000", "部分成立"),
    *pair("R1-second", "@e_from2001", "部分成立"),
    *pair("R3-late", "@late", "部分成立"),
    *pair("R3-cost", "@cost2x", "部分成立"),
    Check("R6", "胜过同平均仓位恒定组合", "s.cagr", ">", "k.cagr", "部分成立"),
)


def drill_metrics(**bad):
    m = {"e.exits": 6, "p.shift": 0.05, "s.cagr": 0.11, "k.cagr": 0.10}
    for v in ("", "@e_2010", "@e_drop_exit", "@e_to2000", "@e_from2001", "@late", "@cost2x"):
        m |= {f"x.cagr_pp{v}": 0.5, f"x.dd_worse_pp{v}": -2.0}
    return m | bad


@pytest.mark.parametrize("bad, expect", [
    ({"e.exits": 4, "x.cagr_pp": -9}, "样本不足"),
    ({"x.cagr_pp": -9}, "不通过"),
    ({"x.cagr_pp@e_2010": -9}, "不通过"),
    ({"p.shift": 0.051, "s.cagr": 0.0}, "不通过"),
    ({"x.cagr_pp@e_drop_exit": -9}, "不通过"),
    ({"x.cagr_pp@e_to2000": -9}, "部分成立"),
    ({"x.cagr_pp@late": -9}, "部分成立"),
    ({"s.cagr": 0.10}, "部分成立"),
    ({}, "线索"),
])
def test_drill_study_conclusion_rules(bad, expect):
    assert grade(drill_metrics(**bad), DRILL, exploratory=True) == expect
