"""形成日分组与确认口径。仅使用合成面板和临时登记簿。"""

import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from factorlab.evaluate import candidate_spec, evaluate_factor, nw_tstat, quantile_analysis
from factorlab.report import to_dict, to_markdown
from factorlab.guard import Lockbox, TrialLedger, trial_key
from factorlab_synth import market, tmp_ledger, use_lockbox  # noqa: F401


@pytest.mark.parametrize("direction", [1, -1])
def test_missing_forward_does_not_promote_a_replacement(direction):
    # 15 只有信号，最高组为 12、13、14。14 次日停牌，不能递补 11。
    # 第 16 只虽无信号，仍属于股票池基准。
    f = pd.DataFrame([list(range(15)) + [np.nan]]) * direction
    y = pd.DataFrame([list(range(14)) + [np.nan, 50.]])
    w = pd.DataFrame([np.arange(1, 17)])
    groups, series = quantile_analysis(f, y, w, direction=direction)
    row = series.iloc[0]
    assert groups.iloc[0].tolist() == pytest.approx([1, 4, 7, 10, 12.5])
    assert row.top_ew == pytest.approx(12.5)
    assert row.top_cap == pytest.approx((12 * 13 + 13 * 14) / 27)
    assert row.univ_ew == pytest.approx(y.iloc[0].mean())
    assert row.univ_cap == pytest.approx((y * w).iloc[0].sum() / w.where(y.notna()).iloc[0].sum())


def test_formation_threshold_and_group_without_observed_returns():
    f = pd.DataFrame([range(10), range(10)], dtype=float)
    f.iloc[1, -1] = np.nan  # 第二期形成日只有九只，不足五组
    y = pd.DataFrame([range(10), range(10)], dtype=float)
    y.iloc[0, -2:] = np.nan
    groups, series = quantile_analysis(f, y, f + 1)
    assert series.index.tolist() == [0]
    assert np.isnan(groups.loc[0, 5])
    assert series.loc[0, ["top_ew", "top_cap", "tmu_ew", "tmu_cap"]].isna().all()
    assert series.loc[0, "bottom_ew"] == 0.5
    assert series.loc[0, "univ_ew"] == 3.5


def test_nw_lag_is_frozen_and_confirm_can_retry_after_mismatch(tmp_path, tmp_ledger):
    default = candidate_spec("cn", "cn_sue")
    assert candidate_spec("cn", "cn_sue", nw_lag=None) == default
    assert default["config_hash"] == "efc06e526d76"
    frozen = candidate_spec("cn", "size", nw_lag=0)
    assert frozen != candidate_spec("cn", "size")
    assert frozen != candidate_spec("cn", "size", nw_lag=1)

    cfg = tmp_path / "lockbox.json"
    cfg.write_text(json.dumps({"markets": {"cn": {"start": "2013-01-01", "end": "2013-12-31"}}}))
    use_lockbox(cfg)
    tmp_ledger.mkdir()
    batch = dict(market="cn", batch_id="test", preregs=["synthetic"], candidates=[frozen], unsealed_at="test")
    (tmp_ledger / "unseals.json").write_text(json.dumps([batch]))
    panel, sec = market(n=100, n_years=3)
    options = dict(mode="confirm", token=Lockbox().token("cn", "test"), panel=panel, securities=sec,
                   run_backtest=False)
    for lag in (None, 1):
        with pytest.raises(PermissionError, match="config_hash"):
            evaluate_factor("cn", "size", nw_lag=lag, **options)
    result = evaluate_factor("cn", "size", nw_lag=0, **options)
    assert trial_key(result.record) == trial_key(frozen)
    assert result.record["config"]["nw_lag"] == 0
    assert result.summary["tmu_cap_t_nw"] == pytest.approx(nw_tstat(result.series["tmu_cap"], 0))
    assert TrialLedger().count_trials("cn", mode="confirm") == 1
    saved, = TrialLedger().trials("cn", mode="confirm")
    assert saved["series_sha256"] == hashlib.sha256((tmp_ledger / saved["series_path"]).read_bytes()).hexdigest()
    exported = to_dict(result)["record"]
    assert trial_key(exported) == trial_key(frozen) and exported["batch_id"] == "test"
    assert exported["series_sha256"] == saved["series_sha256"]
    assert "Newey–West 滞后阶数 0" in to_markdown(result)


@pytest.mark.parametrize("invalid", [-1, 0.5, True])
def test_invalid_nw_lag_cannot_be_frozen(invalid):
    with pytest.raises(ValueError, match="nw_lag"):
        candidate_spec("cn", "size", nw_lag=invalid)
