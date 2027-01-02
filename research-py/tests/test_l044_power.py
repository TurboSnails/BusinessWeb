"""D4 只用合成月度表及公开的规则、汇总。真实 KF 文件不进入单测。"""

import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from scripts import l044_power as d4

EFFECTS = np.array([0.017, 0.022, 0.024, 0.011])


def synthetic(n=80):
    rng = np.random.default_rng(44)
    market = rng.normal(0.001, 0.03, n)
    rf = rng.normal(0.001, 0.0003, n)
    y = rf[:, None] + market[:, None] * [0.7, 0.5, 1.4, 1.1] + rng.normal(0.0, 0.01, (n, 4))
    return pd.DataFrame(np.column_stack((y, market, rf)), index=d4.DATES[:n],
                        columns=["NI", "RESVAR", "EP", "AC", "Mkt-RF", "RF"])


@pytest.mark.parametrize("months", d4.MONTHS)
def test_matches_independent_ols_hac_for_all_counts(months):
    df = synthetic()
    counts = d4.rolling_counts(df, EFFECTS, months)
    assert counts == d4.reference_counts(df, EFFECTS, months)
    for scenario in ("null", "effect"):
        row = counts[scenario]
        assert 0 <= row["all_both"] <= row["any_both"] <= row["any_holm"] <= len(df) - months + 1
        assert all(b <= min(m, h) for b, m, h in zip(row["both"], row["magnitude"], row["holm"], strict=True))
    # 去中心应消去每条腿的常数偏移。所有腿和 RF 同幅变化也不影响结果。
    df.loc[:, list(d4.LEGS)] += [0.05, -0.03, 0.02, 0.01]
    df.loc[:, [*d4.LEGS, "RF"]] += np.arange(len(df))[:, None] / 1000
    assert d4.rolling_counts(df, EFFECTS, months) == counts


def test_one_window_and_all_injected_effects_share_the_same_center():
    result = d4.rolling_counts(synthetic(35), EFFECTS, 35)
    assert result["null"] == {"magnitude": [0] * 4, "holm": [0] * 4, "both": [0] * 4,
                              "any_holm": 0, "any_both": 0, "all_both": 0}
    assert result["effect"]["magnitude"] == [1] * 4


def test_all_four_p_enter_holm_even_when_magnitude_fails(monkeypatch):
    # 第一个 p 虽然最小，但幅度不足。第二个 p 的校正值恰好 0.05，第三个不能跳过它。
    monkeypatch.setattr(d4, "ndtr", lambda _: np.array([[0.001, 0.05 / 3, 0.02, 0.03],
                                                       [0.001, 0.016, 0.02, 0.03]]))
    got = d4._counts(np.array([[0, 1, 1, 1], [0, 1, 1, 1]]), np.ones((2, 4)), np.full(4, 2.0))
    assert got == {"magnitude": [0, 2, 2, 2], "holm": [2, 1, 1, 1], "both": [0, 1, 1, 1],
                   "any_holm": 2, "any_both": 1, "all_both": 0}


@pytest.mark.parametrize("kind", ["singular", "flat", "missing", "duplicate", "nan", "infinite", "past_cut"])
def test_invalid_window_stops_instead_of_shortening_sample(kind):
    panel = synthetic()
    if kind == "singular":
        panel.iloc[:35, 4] = 1.0
    elif kind == "flat":
        panel["EP"] = panel["RF"]
    elif kind == "missing":
        panel = panel.drop(index=panel.index[17])
    elif kind == "duplicate":
        panel.index = panel.index[:-1].append(panel.index[-2:-1])
    elif kind == "past_cut":
        panel.index = pd.date_range(end="2023-11-30", periods=len(panel), freq="ME")
    else:
        panel.iloc[2, 0] = np.nan if kind == "nan" else np.inf
    with pytest.raises(ValueError):
        d4.rolling_counts(panel, EFFECTS, 35)


def fake_store(monkeypatch, defect=None):
    frame = synthetic(len(d4.DATES))
    seen = []

    def read(source, *, start, end):
        seen.append((source, start, end))
        rows = []
        for port, name in d4.SOURCES[source].items():
            rows.append(pd.DataFrame({"dataset": source, "date": frame.index, "ret": frame[name].to_numpy(),
                                      "portfolio": port, "weighting": "vw"}))
        raw = pd.concat(rows, ignore_index=True)
        if defect == "gap":
            raw = raw[raw.date != d4.DATES[3]]
        if defect == "duplicate":
            raw = pd.concat([raw, raw.iloc[:1]], ignore_index=True)
        if defect == "outside":
            raw.loc[0, "date"] = pd.Timestamp("2023-11-30")
        if defect == "wrong":
            raw.loc[0, "dataset"] = "wrong dataset"
        if defect == "missing_leg" and source.endswith("_AC"):
            raw.loc[0, "ret"] = np.nan
        return pd.concat([raw.iloc[::-1], raw.assign(weighting="ew", ret=999)], ignore_index=True)

    monkeypatch.setattr(d4.store, "read_kf", read)
    return frame, seen


def test_five_explicit_filtered_reads_and_ten_anchor_checks(monkeypatch):
    expected, seen = fake_store(monkeypatch)
    panel = d4._read_panel()
    pd.testing.assert_frame_equal(panel, expected)
    assert seen == [(source, pd.Timestamp("1963-07-31"), pd.Timestamp("2023-10-31")) for source in d4.SOURCES]
    combo, eligible = d4.prep.read_r9(d4.prep.ROUNDS)
    with pytest.raises(ValueError, match="R9"):
        d4._check_r9(panel, combo, eligible)


@pytest.mark.parametrize("defect", ["gap", "duplicate", "outside", "wrong", "missing_leg"])
def test_bad_source_stops_before_estimation(monkeypatch, defect):
    fake_store(monkeypatch, defect)
    with pytest.raises(ValueError):
        d4._read_panel()


@pytest.mark.parametrize("defect", ["root", "cut", "draft", "hash", "quota"])
def test_failed_preflight_prevents_any_read(monkeypatch, capsys, tmp_path, defect):
    monkeypatch.setattr(d4.store, "read_kf", lambda *a, **k: pytest.fail("不可读取"))
    monkeypatch.setattr(d4.store, "root", lambda: d4.prep.ROOT / "factor-data")
    monkeypatch.setattr(d4.store, "lockbox_start", lambda market: pd.Timestamp("2023-11-01"))
    if defect == "root":
        monkeypatch.setattr(d4.store, "root", lambda: tmp_path)
    elif defect == "cut":
        monkeypatch.setattr(d4.store, "lockbox_start", lambda market: pd.Timestamp("2023-12-01"))
    elif defect == "draft":
        monkeypatch.setattr(d4, "FOLDER", tmp_path)
        (tmp_path / "DRAFT-L044-us.md").write_text("changed")
    else:
        def fail(_):
            raise ValueError(defect)
        monkeypatch.setattr(d4.prep, "check_local", lambda: fail(None))
    assert d4.main([]) == 3
    assert capsys.readouterr().out == ""


def test_recheck_identity_and_reference_disagreement_do_not_publish(monkeypatch, capsys):
    fake_store(monkeypatch)
    checks = iter([{"version": 1}, {"version": 2}])
    monkeypatch.setattr(d4, "_check_inputs", lambda: next(checks))
    assert d4.main([]) == 3
    out, err = capsys.readouterr()
    assert not out and "发生变化" in err
    monkeypatch.setattr(d4, "_check_inputs", lambda: {})
    monkeypatch.setattr(d4, "_check_r9", lambda *a: None)
    monkeypatch.setattr(d4, "reference_counts", lambda *a: {})
    assert d4.main([]) == 3
    out, err = capsys.readouterr()
    assert not out and "不一致" in err


def test_cli_rejects_drift_from_aggregate_snapshot(monkeypatch, capsys, tmp_path):
    monkeypatch.setattr(d4, "FOLDER", tmp_path)
    monkeypatch.setattr(d4, "calibrate", lambda: {"counts": 1})
    path = tmp_path / "D4-COUNTS.json"
    for wrong in (2, True, 1.0):
        path.write_text(json.dumps({"counts": wrong}))
        assert d4.main(["--check"]) == 3
        assert not capsys.readouterr().out
    path.write_text('{"counts": 1}')
    assert d4.main(["--check"]) == 0
    assert json.loads(capsys.readouterr().out) == {"counts": 1}


def test_public_snapshot_matches_method_and_only_contains_aggregate_counts():
    for name, digest in d4.PINS.items():
        assert hashlib.sha256((d4.FOLDER / name).read_bytes()).hexdigest() == digest
    report = json.loads((d4.FOLDER / "D4-COUNTS.json").read_text())
    counts = report.pop("counts")
    assert report == {
        "stage": "draft", "unseal_authorized": False, "rolling_power_done": True,
        "method_sha256": d4.PINS["D4-METHOD.md"], "parquet_sha256": d4.prep.PARQUET,
        "calibration": {"from": "1963-07", "through": "2023-10", "months": 724},
        "candidates": list(d4.prep.NAMES), "scenario": "D1-post_D2-a",
        "r9_matches": True, "independent_counts_match": True,
    }
    assert report["unseal_authorized"] is False
    assert set(counts) == set(map(str, d4.MONTHS))
    for length, item in counts.items():
        n = item.pop("windows")
        assert n == 724 - int(length) + 1
        assert set(item) == {"effect", "null"}
        for row in item.values():
            assert set(row) == {"magnitude", "holm", "both", "any_holm", "any_both", "all_both"}
            for key in ("magnitude", "holm", "both"):
                assert len(row[key]) == 4 and all(type(i) is int and 0 <= i <= n for i in row[key])
            for key in ("holm", "both"):
                assert max(row[key]) <= row["any_" + key] <= min(n, sum(row[key]))
            assert 0 <= row["all_both"] <= min(row["both"]) <= row["any_both"] <= row["any_holm"]
            for m, h, b in zip(row["magnitude"], row["holm"], row["both"], strict=True):
                assert max(0, m + h - n) <= b <= min(m, h)
