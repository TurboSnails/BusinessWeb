import pandas as pd
import pytest

from labkit import doctor
from labkit.doctor import CheckSpec, diagnose

DAYS = pd.bdate_range("2024-01-01", periods=5)
GOOD = pd.DataFrame({"date": DAYS, "code": "a", "open": 10.0, "high": 11.0, "low": 9.0, "close": 10.0, "close_adj": 20.0})
SPEC = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total", fetched_at="2024-02-01T00:00:00+00:00",
                 tz="Asia/Shanghai", close_time=pd.Timedelta(15, unit="h"))


def levels(df, spec=SPEC):
    return {i.id: i.level for i in diagnose(df, spec).items}


def change(col, row, value):
    df = GOOD.copy()
    df.loc[row, col] = value
    return df


def test_clean_table_passes_all_nine():
    got = levels(GOOD)
    assert tuple(got) == doctor.CHECKS and len(got) == 9
    assert set(got.values()) == {"ok"} and diagnose(GOOD, SPEC).passed


def test_bad_rows():
    assert levels(pd.concat([GOOD, GOOD.iloc[[0]]], ignore_index=True))["key_dup"] == "fail"
    assert levels(change("close", 1, 0.0))["px_positive"] == "fail"
    assert levels(change("high", 1, 9.5))["ohlc"] == "fail"
    assert levels(change("close", 1, None))["missing"] == "fail"           # 1/5 远超 0.1%


def test_missing_share_threshold():
    big = pd.concat([GOOD.assign(code=f"c{i}") for i in range(400)], ignore_index=True)
    big.loc[3, "close"] = None                                              # 1 / 2000 = 0.05%
    assert levels(big)["missing"] == "warn"


def test_extreme_return_and_factor_drop_only_warn():
    jump = change("close_adj", slice(2, 4), 29.0)                           # +45%，不像送转比例
    r = diagnose(jump, SPEC)
    item = {i.id: i for i in r.items}["ret_extreme"]
    assert item.level == "warn" and item.samples == ("a 2024-01-03",) and r.passed
    assert levels(jump, SPEC.replace(limit=0.6))["ret_extreme"] == "ok"
    capped = change("close_adj", slice(2, 4), 22.2)                         # +11%
    assert levels(capped, SPEC.replace(limit=0.10))["ret_extreme"] == "warn"
    assert levels(capped)["ret_extreme"] == "ok"
    assert levels(change("close_adj", slice(2, 4), 19.7))["adj_jump"] == "warn"


def test_metadata_checks():
    assert levels(GOOD, SPEC.replace(survivorship="B"))["survivorship"] == "fail"
    assert levels(GOOD, SPEC.replace(survivorship=""))["survivorship"] == "fail"
    assert levels(GOOD, SPEC.replace(survivorship="不适用"))["survivorship"] == "ok"
    assert levels(GOOD, SPEC.replace(benchmark_basis="price"))["return_basis"] == "fail"
    assert levels(GOOD, SPEC.replace(strategy_basis=""))["return_basis"] == "fail"


def test_last_bar_fetched_before_close():
    # 末行 2024-01-05；上海 15:20 抓取（07:20 UTC）早于收盘 + 30 分钟
    assert levels(GOOD, SPEC.replace(fetched_at="2024-01-05T07:20:00+00:00"))["last_bar"] == "fail"
    assert levels(GOOD, SPEC.replace(fetched_at="2024-01-05T07:30:00+00:00"))["last_bar"] == "ok"


def test_what_cannot_be_checked_is_said():
    r = diagnose(GOOD[["date", "close"]], SPEC.replace(tz=None))
    got = {i.id: i for i in r.items}
    assert {k for k, v in got.items() if v.level == "skip"} == {"ohlc", "adj_jump", "last_bar"}
    assert all(got[k].note for k in ("ohlc", "adj_jump", "last_bar"))


def test_wide_prices():
    wide = pd.DataFrame({"a": [1.0, None, 1.0, 1.0], "b": [None, 1.0, 1.0, None]}, index=DAYS[:4])
    r = diagnose(doctor.long_prices(wide), SPEC)
    assert {i.id: i.level for i in r.items}["missing"] == "warn"            # 只有 a 的中段缺口；上市前、终止后不算
    assert r.passed


def test_never_modifies_input():
    df = change("close", 1, -1.0)
    before = df.copy()
    diagnose(df, SPEC)
    pd.testing.assert_frame_equal(df, before)


def test_waivers():
    r = diagnose(GOOD, SPEC.replace(survivorship="B"))
    assert not r.passed
    waived = r.waive({"survivorship": "只研究指数"})
    assert waived.passed and "只研究指数" in {i.id: i for i in waived.items}["survivorship"].note
    assert doctor.parse_waivers("- 豁免 survivorship：只研究指数成分\n豁免 ohlc: \n") == {"survivorship": "只研究指数成分"}
    with pytest.raises(ValueError, match="未知体检项"):
        doctor.parse_waivers("- 豁免 foo：理由很充分\n")
