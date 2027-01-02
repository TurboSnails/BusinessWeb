"""Ken French 探索读取和结构审计只接触合成数据的锁箱前范围。"""

import json

import pandas as pd
import pytest

from factorlab import store
from factorlab.sources.kf import audit_kf


START = "2023-11-30"
FACTORS = "F-F_Research_Data_Factors"
INDUSTRIES = "49_Industry_Portfolios"
SIZE = "Portfolios_Formed_on_ME"


@pytest.fixture
def market(tmp_path, monkeypatch):
    config = tmp_path / "lockbox.json"
    config.write_text(json.dumps({"markets": {"us_kf": {"start": START, "end": "2024-11-30"}}}))
    monkeypatch.setattr(store, "LOCKBOX_FILE", config)
    with store.use_research_root(tmp_path / "data"):
        yield config


def write_kf(rows, *, sizes=False, row_group_size=None):
    optional = ["n_firms", "avg_size"] if sizes else []
    df = pd.DataFrame(rows, columns=["date", "dataset", "portfolio", "ret", *optional])
    df["date"] = pd.to_datetime(df["date"])
    df["weighting"] = "vw"
    if row_group_size is None:
        store.write_kf(df)
    else:
        df.to_parquet(store.market_dir("us_kf") / "portfolios.parquet", index=False, row_group_size=row_group_size)


def test_read_kf_applies_dataset_and_date_filters_at_parquet_read(market, monkeypatch):
    # 第一行组同时含有锁箱前和锁箱首日，测试行组内过滤。
    write_kf([
        ("2023-10-31", INDUSTRIES, "food", 0.01), (START, INDUSTRIES, "food", 9.99),
        ("2023-09-30", INDUSTRIES, "food", 0.02), ("2023-10-31", FACTORS, "RF", 0.001),
        ("2025-01-31", INDUSTRIES, "food", 9.99),
    ], row_group_size=2)
    read = pd.read_parquet
    calls = []

    def observe(*args, **kwargs):
        calls.append(kwargs)
        result = read(*args, **kwargs)
        assert (result["date"] < pd.Timestamp(START)).all()
        return result

    monkeypatch.setattr(pd, "read_parquet", observe)
    result = store.read_kf(INDUSTRIES, start="2023-10-31", end="2025-01-31")
    assert result["ret"].tolist() == [0.01]
    assert calls == [{"engine": "pyarrow", "filters": [
        ("date", "<", pd.Timestamp(START)), ("date", ">=", pd.Timestamp("2023-10-31")),
        ("date", "<=", pd.Timestamp("2025-01-31")), ("dataset", "==", INDUSTRIES),
    ]}]
    assert store.read_kf(INDUSTRIES, end="2023-09-30")["ret"].tolist() == [0.02]
    assert store.read_kf(start=START).empty
    assert store.read_kf("不存在的数据集").empty
    with pytest.raises(TypeError, match="raw"):
        store.read_kf(raw=True)


@pytest.mark.parametrize("config", [None, {"markets": None}, {"markets": {}}, {"markets": {"us_kf": {}}},
                                     {"markets": {"us_kf": {"start": None}}},
                                     {"markets": {"us_kf": {"start": 1893456000000000000}}},
                                     {"markets": {"us_kf": {"start": "2028"}}},
                                     {"markets": {"us_kf": {"start": "NaT"}}},
                                     {"markets": {"us_kf": {"start": "2023-11-30T16:00:00"}}}])
def test_missing_kf_lockbox_configuration_refuses_before_read(market, monkeypatch, config):
    if config is None:
        market.unlink()
    else:
        market.write_text(json.dumps(config))

    def unexpected_read(*args, **kwargs):
        pytest.fail("锁箱起点无效时不应读取 parquet")

    monkeypatch.setattr(pd, "read_parquet", unexpected_read)
    for read in (store.read_kf, audit_kf):
        with pytest.raises(PermissionError, match="us_kf.*锁箱"):
            read()


def test_kf_audit_keeps_checks_but_excludes_locked_returns_and_sizes(market):
    write_kf([
        ("2023-10-31", FACTORS, "Mkt-RF", 0.03, None, None),
        ("2023-10-31", FACTORS, "RF", 0.01, None, None),
        ("2023-10-31", INDUSTRIES, "food", 0.02, 1, 1),
        ("2023-10-31", INDUSTRIES, "cars", 0.06, 3, 1),
        ("2023-10-31", SIZE, "Lo 10", 0.04, 1, 1),
        ("2023-07-31", "other", "test", -1.1, None, None),
        ("2023-09-30", "other", "test", None, None, None),
        ("2023-09-30", "other", "test", None, None, None),
        ("2023-09-29", "other", "bad date", 0, None, None),
        (START, FACTORS, "Mkt-RF", 0.03, None, None),
        (START, FACTORS, "RF", 0.01, None, None),
        (START, INDUSTRIES, "food", -9, 999, 999),
        (START, INDUSTRIES, "food", -9, 999, 999),
        ("2025-01-31", "only_locked", "test", 99, 999, 999),
    ], sizes=True)
    out = audit_kf()
    assert out["scope"] == "仅锁箱起点前"
    assert out["coverage"] == ("2023-07-31", "2023-10-31")
    assert (out["rows"], out["datasets"], out["duplicates"]) == (9, 4, 1)
    assert out["benchmark_duplicate_keys"] == 0
    assert (out["nan_ret"], out["ret_lt_minus_1"], out["extreme_abs_ret_gt_100pct"]) == (2, 1, 1)
    assert out["non_month_end_dates"] == 1
    assert out["series_with_month_gaps"] == {"other": ["test/vw:1"]}
    assert out[f"consistency_{INDUSTRIES}_vs_mkt"] == {
        "months": 1, "mean_abs_diff": 0.01, "median_abs_diff": 0.01, "max_abs_diff": 0.01,
        "max_month": "2023-10-31", "share_abs_diff_lt_0_5pct": 0.0,
    }
    assert out[f"consistency_{SIZE}_vs_mkt"]["mean_abs_diff"] == 0.0


@pytest.mark.parametrize("rows,expected", [
    ([], 0),
    ([(START, "locked", "test", 99)], 0),
    ([("2023-10-31", INDUSTRIES, "food", 0.01), ("2023-10-31", FACTORS, "Mkt-RF", 0.02)], 2),
    ([("2023-10-31", INDUSTRIES, "food", 0.01), ("2023-10-31", FACTORS, "Mkt-RF", 0.02),
      ("2023-10-31", FACTORS, "RF", 0.001)], 3),
])
def test_kf_audit_handles_empty_or_incomplete_exploration_data(market, rows, expected):
    write_kf(rows)
    out = audit_kf()
    assert out["rows"] == expected
    assert out["coverage"] == (("2023-10-31", "2023-10-31") if expected else None)
    for ds in (INDUSTRIES, SIZE):
        stats = out[f"consistency_{ds}_vs_mkt"]
        assert stats["months"] == 0
        assert all(value is None for key, value in stats.items() if key != "months")
    json.dumps(out, allow_nan=False)


def test_kf_audit_reports_ambiguous_benchmark_keys(market):
    write_kf([
        ("2023-10-31", FACTORS, "Mkt-RF", 0.03), ("2023-10-31", FACTORS, "RF", 0.01),
        ("2023-10-31", FACTORS, "RF", 0.02), ("2023-10-31", INDUSTRIES, "food", 0.01),
    ])
    out = audit_kf()
    assert out["duplicates"] == out["benchmark_duplicate_keys"] == 1
    assert out[f"consistency_{INDUSTRIES}_vs_mkt"]["months"] == 0
