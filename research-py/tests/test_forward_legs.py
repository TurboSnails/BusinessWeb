"""前推新增冻结行额外保存两腿真实月收益（top_ret / univ_ret），不改原字段。"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import numpy as np
import pandas as pd
import pytest

from factorlab_synth import tmp_ledger  # noqa: F401
from factorlab import forward
from factorlab.forward import build_rows_from_series, frozen_violations, legs_for_metric

IDX = pd.DatetimeIndex(["2026-12-31", "2027-01-29", "2027-02-26"])


class _Res:
    def __init__(self, top_cap, univ_cap, top_ew, univ_ew, idx=IDX):
        top_cap, univ_cap = np.array(top_cap, float), np.array(univ_cap, float)
        top_ew, univ_ew = np.array(top_ew, float), np.array(univ_ew, float)
        self.series = pd.DataFrame({
            "tmu_cap": top_cap - univ_cap, "tmu_ew": top_ew - univ_ew,
            "top_cap": top_cap, "univ_cap": univ_cap, "top_ew": top_ew, "univ_ew": univ_ew}, index=idx)


def _res():
    return _Res([0.05, -0.02, 0.03], [0.03, -0.01, 0.01], [0.04, 0.00, 0.02], [0.01, 0.01, 0.01])


def test_legs_pick_metric_matched_columns():
    r = _res()
    cap = legs_for_metric(r, "tmu_cap")
    ew = legs_for_metric(r, "tmu_ew")
    assert cap["top"].tolist() == [0.05, -0.02, 0.03] and cap["univ"].tolist() == [0.03, -0.01, 0.01]
    assert ew["top"].tolist() == [0.04, 0.0, 0.02] and ew["univ"].tolist() == [0.01, 0.01, 0.01]


def test_legs_missing_columns_or_unknown_metric():
    r = _res()
    assert legs_for_metric(r, "rank_ic") is None
    r.series = r.series.drop(columns=["univ_cap"])
    assert legs_for_metric(r, "tmu_cap") is None

    class OnlyExcess:
        series = pd.DataFrame({"tmu_ew": [0.01]}, index=IDX[:1])
    assert legs_for_metric(OnlyExcess(), "tmu_ew") is None


def test_legs_drop_months_where_difference_disagrees():
    r = _res()
    r.series.loc[IDX[1], "top_ew"] = 0.50   # 两腿之差不再等于 tmu_ew
    legs = legs_for_metric(r, "tmu_ew")
    assert list(legs.index) == [IDX[0], IDX[2]]


def test_rows_gain_legs_and_original_fields_unchanged():
    r = _res()
    rets = r.series["tmu_ew"]
    plain = build_rows_from_series(rets)
    withl = build_rows_from_series(rets, legs=legs_for_metric(r, "tmu_ew"))
    assert all("top_ret" not in x for x in plain)
    for a, b in zip(plain, withl):
        extra = {k: v for k, v in b.items() if k not in ("top_ret", "univ_ret")}
        assert {k: v for k, v in a.items() if k != "frozen_at"} == {k: v for k, v in extra.items() if k != "frozen_at"}
    # 手算：2026-12 两腿 0.04 / 0.01，差 0.03 = ret
    assert withl[0]["top_ret"] == pytest.approx(0.04) and withl[0]["univ_ret"] == pytest.approx(0.01)
    assert withl[0]["top_ret"] - withl[0]["univ_ret"] == pytest.approx(withl[0]["ret"])
    assert withl[1]["top_ret"] == pytest.approx(0.0) and withl[1]["univ_ret"] == pytest.approx(0.01)


def test_existing_rows_never_get_legs_and_stay_frozen():
    r = _res()
    rets = r.series["tmu_ew"]
    old = build_rows_from_series(rets.iloc[:1])          # 旧档：无两腿
    new = build_rows_from_series(rets, old, legs=legs_for_metric(r, "tmu_ew"))
    assert new[0] == old[0] and "top_ret" not in new[0]
    assert "top_ret" in new[1] and "top_ret" in new[2]
    prev = {"candidates": {"cn_multi4": {"rows": old}}}
    nxt = {"candidates": {"cn_multi4": {"rows": new}}}
    assert frozen_violations(prev, nxt) == []


def test_no_legs_when_row_disagrees_with_ret():
    rets = pd.Series([0.03, 0.02], index=IDX[:2])
    legs = pd.DataFrame({"top": [0.04, 0.09], "univ": [0.01, 0.01]}, index=IDX[:2])   # 第二月 0.08 ≠ 0.02
    rows = build_rows_from_series(rets, legs=legs)
    assert "top_ret" in rows[0] and "top_ret" not in rows[1]


def test_run_forward_writes_legs_from_fake_evaluate(monkeypatch, tmp_path):
    def fake(market, name, **kw):
        return _res()
    monkeypatch.setattr(forward, "evaluate_factor", fake)
    out = tmp_path / "f.json"
    now = datetime(2027, 3, 1, tzinfo=timezone.utc)
    doc = forward.run_forward("hk", out=out, now=now)
    rows = doc["candidates"]["hk_vqs52"]["rows"]
    assert [r["month"] for r in rows] == ["2026-12", "2027-01", "2027-02"]
    assert rows[0]["top_ret"] == pytest.approx(0.04)
    assert json.loads(out.read_text())["candidates"]["hk_vqs52"]["rows"][2]["univ_ret"] == pytest.approx(0.01)
    # 再跑一次：旧行不动
    doc2 = forward.run_forward("hk", out=out, now=now)
    assert doc2["candidates"]["hk_vqs52"]["rows"] == rows
