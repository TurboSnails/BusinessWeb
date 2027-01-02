"""基准的成交和持有也必须使用当时可知的数据。"""

import pandas as pd

from labkit.lookahead import _benchmark_cuts, check_study
from labkit_cases import study_raw, write_study


def _benchmark_study(folder, *, costs="FlatCost(10)", hold='"drift"', mode="full"):
    path = write_study(folder, "seeded_random")
    source = path.read_text(encoding="utf-8")
    path.write_text(
        source.replace("return Decision({view.assets[view.rng().integers(len(view.assets))]: 1.0})", "return Decision({})")
        .replace("benchmark=lambda panel: {}", 'benchmark=lambda panel: {pd.Timestamp("2020-04-01"): {"A": 0.5}}')
        .replace('end="2021-06-30"', f'end="2020-04-06", lookahead_mode="{mode}"')
        .replace('hold="drift"', f"hold={hold}")
        .replace("costs=FlatCost(10)", f"costs={costs}")
        .replace("charge_initial=False", "charge_initial=True"),
        encoding="utf-8",
    )
    return path


def test_replay_detects_future_cost_on_benchmark_only_fill_day(tmp_path):
    # 基准在 4 月 2 日成交。主策略持有现金，当天没有任何委托。
    path = _benchmark_study(tmp_path, costs='FlatCost(10 if panel.close.index.max() > pd.Timestamp("2020-04-02") else 100)')
    report = check_study(path, study_raw())
    assert report.status == "lookahead"
    assert report.name == "benchmark_fills"
    assert report.first_bad_date == report.cut == "2020-04-02"


def test_replay_detects_future_holding_rule_on_benchmark_only_valuation_day(tmp_path):
    # 4 月 3 日只持有基准仓位。两份重放在建仓时都执行同一规则。
    path = _benchmark_study(tmp_path, mode="auto",
                            hold='"constant" if panel.close.index.max() > pd.Timestamp("2020-04-03") else "drift"')
    report = check_study(path, study_raw())
    assert report.status == "lookahead"
    assert report.name == "benchmark_portfolio"
    assert report.first_bad_date == report.cut == "2020-04-03"


def test_fixed_cost_and_holding_rule_pass_with_traded_benchmark(tmp_path):
    report = check_study(_benchmark_study(tmp_path), study_raw())
    assert report.status == "pass"
    assert {"2020-04-02", "2020-04-03"}.issubset(report.cuts)


def test_benchmark_probes_preserve_existing_dates_and_bound_large_samples():
    days = list(pd.bdate_range("2020-01-01", periods=500))
    run = {"lookahead_mode": "auto", "benchmark_days": days[::2], "benchmark_fills": dict.fromkeys(days[1::2])}
    covered = set(days[:20])
    extra = _benchmark_cuts(run, 1024, covered)
    assert len(extra) == 8 and extra.isdisjoint(covered)
    assert {days[20], days[21], days[-2], days[-1]} <= extra
    run["lookahead_mode"] = "full"
    assert _benchmark_cuts(run, 1024**3, covered) == set(days) - covered
