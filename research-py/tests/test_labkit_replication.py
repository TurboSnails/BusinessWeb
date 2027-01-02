"""复算即使在容差内也不能改变冻结条件的真假。"""

import pytest

from labkit import replication as R
from labkit.errors import Refused
from labkit.types import Check


@pytest.mark.parametrize("reference, replica, rhs", [
    ({"s.cagr": 0.1}, {"s.cagr": 0.1 + 1e-11}, 0.1),
    ({"s.cagr": 0.1, "k.cagr": 0.1}, {"s.cagr": 0.1, "k.cagr": 0.1 - 1e-11}, "k.cagr"),
])
def test_gate_crossing_is_not_a_rounding_difference(reference, replica, rhs):
    check = Check("D3", "对照", "s.cagr", ">", rhs)
    _, errors = R.compare_gates(reference, replica, [check], 1e-9, quarterly=False)
    assert any("D3" in message for _, message in errors)


def test_reported_difference_cannot_override_derived_gate():
    check = Check("O1", "年化更高", "x.cagr_pp@late", ">", 0.0)
    main = {check.lhs: 1e-10}
    second = {**main, "s.cagr@late": 0.1, "b.cagr@late": 0.1}
    _, errors = R.compare_gates(main, second, [check], 1e-9, quarterly=False)
    assert any("O1" in message for _, message in errors)


def test_replication_contract_applies_to_new_confirmations_and_positive_grades_only():
    checks = [Check("D3", "对照", "s.cagr", ">", "k.cagr")]
    rule = R.contract(checks, nav=False)
    assert rule == {"metrics": ["k.cagr", "s.cagr"], "nav_columns": []}
    replica = {"compared": {"s.cagr": {}}}
    strict = R.coverage({"definition": {"replication": rule}}, checks, replica)
    assert strict["missing_metrics"] == ["k.cagr"]
    for grade in ["历史通过", "历史未证伪"]:
        with pytest.raises(Refused, match="k.cagr"):
            R.enforce_coverage(strict, grade)
        R.enforce_coverage(R.coverage({"definition": {}}, checks, replica), grade)
    for grade in ["部分成立", "线索", "不通过", "样本不足"]:
        R.enforce_coverage(strict, grade)
