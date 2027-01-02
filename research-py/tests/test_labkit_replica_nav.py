"""净值复算的逐日对比只使用合成表。"""

import pandas as pd
import pytest

from labkit.errors import LabError
from labkit.replica_nav import compare_nav


@pytest.fixture
def main():
    return pd.DataFrame(
        {"nav": [1.0, 1.25, 1.5], "bench_nav": [1.0, 1.125, 1.25]},
        index=pd.date_range("2000-01-03", periods=3, name="date"),
    )


def test_replica_may_omit_nav(main, tmp_path):
    path = tmp_path / "diff.csv"
    assert compare_nav(main, None, 0, path) == (None, [])
    assert not path.exists()


def test_strategy_only_keeps_legacy_csv_format(main, tmp_path):
    path = tmp_path / "diff.csv"
    second = main[["nav"]].copy()
    second.iloc[-1, 0] += 0.125

    summary, bad = compare_nav(main, second, 0.125, path)

    assert summary == {"days": 3, "max_diff": 0.125, "columns": ["nav"]}
    assert not bad
    assert pd.read_csv(path).to_dict("list") == {
        "date": ["2000-01-03", "2000-01-04", "2000-01-05"], "diff": [0.0, 0.0, 0.125],
    }


@pytest.mark.parametrize("strategy_diff", [0.0, 0.125])
def test_any_column_over_tolerance_is_a_mismatch(main, tmp_path, strategy_diff):
    path = tmp_path / "diff.csv"
    second = main.copy()
    second.loc["2000-01-04", "nav"] += strategy_diff
    second.loc["2000-01-05", "bench_nav"] += 0.25

    summary, bad = compare_nav(main, second, 0.05, path)

    assert summary == {"days": 3, "max_diff": 0.25, "columns": ["nav", "bench_nav"]}
    assert bad[-1] == (0.25, "逐日净值 bench_nav 差异超过容差，在 2000-01-05")
    assert bad[:-1] == ([(0.125, "逐日净值 nav 差异超过容差，在 2000-01-04")] if strategy_diff else [])
    csv = pd.read_csv(path)
    assert list(csv) == ["date", "diff", "bench_diff"]
    assert csv["diff"].tolist() == [0, strategy_diff, 0]
    assert csv["bench_diff"].tolist() == [0, 0, 0.25]


def test_missing_main_nav_is_an_error(main, tmp_path):
    with pytest.raises(LabError, match="主结果没有逐日净值"):
        compare_nav(None, main, 0, tmp_path / "diff.csv")


def test_missing_benchmark_on_main_side_is_an_error(main, tmp_path):
    with pytest.raises(LabError, match="主结果.*bench_nav"):
        compare_nav(main[["nav"]], main, 0, tmp_path / "diff.csv")


def test_distinct_dates_with_same_length_fail(main, tmp_path):
    path = tmp_path / "diff.csv"
    second = main.shift(1, freq="D")
    summary, bad = compare_nav(main, second, 0, path)
    assert summary is None
    assert len(bad) == 1 and "日期对不上" in bad[0][1]
    assert not path.exists()


@pytest.mark.parametrize("positions", [[1, 0, 2], [0, 1, 1]])
def test_dates_must_be_ordered_and_unique(main, tmp_path, positions):
    with pytest.raises(LabError, match="复算.*日期乱序或重复"):
        compare_nav(main, main.iloc[positions], 0, tmp_path / "diff.csv")


@pytest.mark.parametrize("value", [0, -1, float("inf"), float("nan"), "invalid"])
@pytest.mark.parametrize("side,column", [("主结果", "nav"), ("复算", "bench_nav")])
def test_invalid_nav_value_reports_side_column_and_date(main, tmp_path, value, side, column):
    second = main.copy()
    target = main if side == "主结果" else second
    if isinstance(value, str):
        target[column] = target[column].astype(object)
    target.loc["2000-01-04", column] = value
    path = tmp_path / "diff.csv"

    with pytest.raises(LabError, match=rf"{side}.*{column} 在 2000-01-04 须为正的有限数"):
        compare_nav(main, second, 0, path)
    assert not path.exists()
