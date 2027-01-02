"""只用临时合成登记，验证探索、确认与公开报告之间的边界。"""

import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from factorlab import evaluate, guard, multiple
from factorlab.registry import params_hash
from factorlab_synth import tmp_ledger  # noqa: F401


@pytest.fixture
def ledger(tmp_ledger, monkeypatch):
    monkeypatch.setattr(guard, "git_state", lambda: {"commit": "test", "dirty": False})
    return guard.TrialLedger()


def record(ledger, name, values=None, *, identity=None, mode="explore", freq="M", digest=True, **changes):
    cand = identity or multiple.CANDIDATES[0]
    _, definition, *_ = evaluate._identity("cn", cand["factor"], rebalance=freq)
    data = {**definition, "trial_id": name, "mode": mode, "status": "ok", **changes}
    if "factor" in changes:
        data["params_hash"] = params_hash(data["factor"], data["version"], data["params"])
    if values is not None:
        frame = pd.DataFrame({"tmu_cap": values}, index=pd.date_range("2000-01-31", periods=len(values), freq="ME"))
        rel = ledger.save_series("cn", name, frame)
        data["series_path"] = rel
        if digest:
            data["series_sha256"] = hashlib.sha256((ledger.root / rel).read_bytes()).hexdigest()
    return ledger.append("cn", data)


X = np.random.default_rng(187).normal(size=48)
Y = np.random.default_rng(215).normal(size=48)


def test_candidate_uses_last_successful_exact_identity_and_declared_column(ledger):
    record(ledger, "other", X, source_hash="other")
    record(ledger, "old", X)
    record(ledger, "current", Y)
    record(ledger, "error", status="error")
    record(ledger, "rejected", status="refused")
    record(ledger, "later", X, mode="confirm")
    item = multiple.candidate_dsr(multiple.CANDIDATES[0], 2, 0.01, ledger)
    assert item["series_path"].endswith("/current.csv")
    assert item["mean"] == pytest.approx(Y.mean())
    assert item["source_hash"] == multiple.CANDIDATES[0]["source_hash"]
    assert not multiple.candidate_dsr(dict(multiple.CANDIDATES[0], source_hash="absent"), 2, 0.01, ledger)["found"]
    record(ledger, "equal", X, identity=multiple.CANDIDATES[2])
    missing = multiple.candidate_dsr(multiple.CANDIDATES[2], 2, 0.01, ledger)
    assert not missing["found"] and "tmu_ew" in missing["issue"]


def test_monthly_scope_does_not_even_open_other_series(ledger, monkeypatch):
    record(ledger, "target", X)
    for mode in ("validate", "confirm", "forward"):
        record(ledger, mode, Y, mode=mode)
    for freq in ("D", "W"):
        record(ledger, freq, Y, freq=freq)
    record(ledger, "event", Y, factor_kind="event-study", factor="event")
    record(ledger, "note", factor_kind=None, factor="note", status=None)
    original = ledger.load_series

    def checked(rel, **kwargs):
        assert rel == "series/cn/target.csv"
        return original(rel, **kwargs)

    monkeypatch.setattr(ledger, "load_series", checked)
    report = multiple.build(("cn",), 3, ledger)
    m = report["markets"][0]
    assert m["n_records"] == 8 and m["n_explore_distinct"] == 5
    assert m["n_monthly"] == m["n_effective"] == m["n_raw_series"] == 1
    assert m["n_missing"] == 0
    assert report["candidates"][0]["variance_fallback"]
    assert report["candidates"][0]["sr_var"] == pytest.approx(1 / (len(X) - 1))
    assert guard.effective_trials("cn", ledger)["n_raw"] == 1
    result = guard.deflated_sharpe_from_ledger("cn", pd.Series(X), ledger)
    assert result["n_trials_raw"] == 1 and result["sr_var"] == pytest.approx(1 / (len(X) - 1))
    assert "1/(T" in multiple.render_markdown(report)
    site = multiple.site_summary(report)
    assert site["scope"] == "explore-monthly-v1" and site["markets"][0]["trials"] == 1
    json.dumps(site, allow_nan=False)


@pytest.mark.parametrize("damage", ["deleted", "tampered", "wrong_link", "wrong_column", "duplicate_month", "future", "infinite"])
def test_missing_or_corrupt_trial_never_shrinks_the_penalty(ledger, damage, monkeypatch):
    record(ledger, "good", X)
    record(ledger, "prior", Y, factor="bad")
    bad = record(ledger, "bad", Y, factor="bad", digest=damage == "tampered")
    path = ledger.root / bad["series_path"]
    if damage == "deleted":
        path.unlink()
    if damage == "tampered":
        path.write_bytes(path.read_bytes() + b"\n")
    if damage == "wrong_link":
        record(ledger, "new", factor="bad", series_path="series/cn/confirm.csv")
        original = ledger.load_series

        def checked(rel, **kwargs):
            assert not rel.endswith("confirm.csv")
            return original(rel, **kwargs)
        monkeypatch.setattr(ledger, "load_series", checked)
    if damage in ("wrong_column", "duplicate_month", "future", "infinite"):
        text = {"wrong_column": "date,other\n2000-01-31,1\n",
                "duplicate_month": "date,tmu_cap\n2000-01-03,2\n2000-01-31,3\n2000-02-29,1\n",
                "future": "date,tmu_cap\n2023-11-30,1\n2023-12-31,2\n2024-01-31,3\n",
                "infinite": "date,tmu_cap\n2000-01-31,inf\n2000-02-29,2\n2000-03-31,3\n"}[damage]
        path.write_text(text)
    report = multiple.build(("cn",), 3, ledger)
    m = multiple.site_summary(report)["markets"][0]
    assert m["missingTrials"] == 1 and m["trials"] == 2
    assert m["effectiveTrials"] is None and m["pbo"] is None and m["tGe2Actual"] is None
    assert multiple.site_summary(report)["candidates"][0]["dsr"] is None
    assert "序列" in report["headline"]
    with pytest.raises(ValueError, match="序列"):
        guard.deflated_sharpe_from_ledger("cn", pd.Series(X), ledger)


def test_actual_and_bootstrap_use_exactly_the_same_dates(ledger, monkeypatch):
    record(ledger, "a", [9, 11] * 24 + [1, -1] * 16)
    record(ledger, "b", [np.nan] * 48 + [-1, 1] * 16, factor="b")
    monkeypatch.setattr(multiple, "PBO_BLOCKS", 4)
    report = multiple.build(("cn",), 7, ledger)
    m = report["markets"][0]
    assert m["t_ge2_actual"] == 0 and m["t_ge2_tested"] == 2
    assert m["common_periods"] == m["pbo_T"] == 32
    assert multiple.site_summary(report)["markets"][0]["commonPeriods"] == 32
    rendered = multiple.render_markdown(report)
    assert "7 次" in rendered and "2000 次" not in rendered
    assert "尚未解封" not in rendered


@pytest.mark.parametrize("bad", [np.zeros(48), np.r_[np.zeros(24), X[24:]], np.full(48, np.inf)])
def test_pbo_does_not_convert_invalid_splits_to_zero_risk(bad):
    pbo = guard.pbo_cscv(pd.DataFrame({"a": X, "b": Y, "bad": bad}), n_blocks=4)
    assert not np.isfinite(pbo["pbo"]) and pbo["n_splits"] == 0


def test_missing_data_explicit_and_valid_json(ledger, tmp_path):
    report = multiple.build(("cn",), 3, ledger)
    site = multiple.site_summary(report)
    assert site["markets"][0]["pbo"] is None
    assert site["markets"][0]["tGe2Actual"] is None
    assert site["candidates"][0]["issue"]
    json.dumps(site, allow_nan=False)
    multiple.write_outputs(report, tmp_path / "out.md", tmp_path / "out.json")
    text = (tmp_path / "out.json").read_text()
    assert "NaN" not in text and "Infinity" not in text
    assert "nan" not in (tmp_path / "out.md").read_text().lower()


def test_default_matrix_and_cli_reject_cross_zone_alias_and_retain_ledger(ledger, capsys):
    from factorlab.cli import main
    record(ledger, "same", X, digest=False)
    assert ledger.series_matrix("cn").shape == (48, 1)
    record(ledger, "same", X, mode="validate", digest=False)
    with pytest.raises(ValueError, match="序列"):
        ledger.series_matrix("cn")
    assert main(["ledger", "--market", "cn"]) == 0
    out = capsys.readouterr().out
    assert "评估 2 次" in out and "暂停计算有效试验数" in out


def test_report_does_not_use_other_stage_for_variance(ledger):
    for i, values in enumerate([X, Y, X + 0.25]):
        record(ledger, f"explore-{i}", values, factor=f"x{i}", stats={"sr_period": -10 * i})
        record(ledger, f"validate-{i}", X, mode="validate", factor=f"x{i}", stats={"sr_period": 10 * i})
    result = guard.deflated_sharpe_from_ledger("cn", pd.Series(X), ledger)
    assert result["n_trials_raw"] == 3 and result["n_effective"] == 2
    assert result["sr_var"] == pytest.approx(np.var([multiple.period_sharpe(v) for v in (X, Y, X + 0.25)], ddof=1))
    assert ledger.trial_sharpes("cn").tolist() == [0, -10, -20]


@pytest.mark.parametrize("length", [12, 31, 64, 215])
def test_bootstrap_hac_matches_individual_statsmodels_fits(length):
    rng = np.random.default_rng(length)
    x = rng.normal(size=(length, 7))
    x[:, 1] = -x[:, 0]
    x[1:, 2] += 0.7 * x[:-1, 2]
    x[:, 3] = 0
    expected = [multiple.nw_tstat(col) for col in x.T]
    np.testing.assert_allclose(multiple._bootstrap_tstats(x), expected, atol=1e-12, rtol=1e-12, equal_nan=True)


def test_block_bootstrap_same_draws_and_results_as_original_two_loops():
    matrix = pd.DataFrame({"x": X, "y": Y, "z": 0.2 * X + Y})
    n_sims, block, seed = 31, 5, 73
    actual = multiple.null_pass_distribution(matrix, n_sims, block, seed=seed)
    x = matrix.to_numpy()
    x = x - x.mean(0)
    rng = np.random.default_rng(seed)
    counts = []
    for _ in range(n_sims):
        starts = rng.integers(0, len(x), size=int(np.ceil(len(x) / block)))
        idx = np.concatenate([np.arange(i, i + block) % len(x) for i in starts])[:len(x)]
        counts.append(sum(multiple.nw_tstat(col) >= 2 for col in x[idx].T))
    assert actual["expected"] == pytest.approx(np.mean(counts))
    assert [actual[k] for k in ("p05", "p50", "p95")] == pytest.approx(np.quantile(counts, [.05, .5, .95]))


def test_headline_does_not_claim_zero_or_an_interval_without_evidence():
    stats = dict(t_ge2_actual=1, t_ge2_expected=4, t_ge2_ci90=[2, 6], pbo=np.nan)
    line, _ = multiple.compose_headline(stats, [])
    assert "低于纯运气区间" in line and "无法估计" in line
    assert "缺少" in multiple.compose_headline(dict(stats, t_ge2_ci90=[None, None]), [])[0]


@pytest.mark.parametrize("changes", [{"config": {"rebalance": "W"}}, {"params": {"window": 90}}, {"version": 99}])
def test_inconsistent_metadata_cannot_drop_a_trial_or_inherit_a_match(ledger, changes):
    record(ledger, "ok", X)
    record(ledger, "changed", Y, **changes)
    report = multiple.site_summary(multiple.build(("cn",), 3, ledger))
    assert report["markets"][0]["missingTrials"] == 1
    assert report["markets"][0]["effectiveTrials"] is None
    assert report["candidates"][0]["dsr"] is None
