"""不需要行情文件。全量复现单独用 scripts.l044_stress --check 执行。"""

import hashlib
import json

import numpy as np
import pytest
from scipy.stats import binomtest

from factorlab.guard import holm
from scripts import l044_stress as stress


@pytest.mark.parametrize("name", stress.SCENARIOS)
def test_roles_disjoint_and_chunk_invariant(name):
    def get(validation, batch):
        return np.concatenate(list(stress.samples(name, validation=validation, trials=15, batch=batch)))

    holdout = get(True, 15)
    assert holdout.shape == (15, 37, 5)
    np.testing.assert_array_equal(holdout, get(True, 4))
    if name == "outside":
        with pytest.raises(ValueError):
            get(False, 15)
    else:
        train = get(False, 15)
        np.testing.assert_array_equal(train, get(False, 4))
        assert (train != holdout).all()


def test_strong_partial_alternatives_match_separate_refits_on_every_subset():
    raw = next(stress.samples("heavy_ar", validation=True, trials=64, batch=64))
    from scipy.special import ndtr

    def p(mu):
        return ndtr(-stress.statistics(stress.shift(raw, mu))[0])

    null, strong, signal = p(np.zeros(4)), p(stress.STRONG), p(stress.SIGNAL)
    result = stress.count(np.stack([null, strong, signal]))
    for i in range(15):
        active = np.array([bool((i >> j) & 1) for j in (3, 2, 1, 0)])
        full = p(active * stress.STRONG)
        np.testing.assert_allclose(full, np.where(active, strong, null), atol=1e-12)
        expected = sum((holm(row)[0][~active] < 0.05).any() for row in full)
        assert result["false_families"][i] == expected


def test_partial_null_counts_exclude_real_effects_and_keep_all_four_positions():
    # 三个强信号使最后一项可以走到 0.05。两个真零项则会在 0.025 停下。
    null = np.full((2, 4), 0.04)
    strong = np.zeros_like(null)
    signal = np.array([[0.9, 0.9, 0.001, 0.9], [0.03, 0.001, 0.005, 0.002]])
    result = stress.count(np.stack([null, strong, signal]))
    assert result["false_families"] == [2 if i.bit_count() == 3 else 0 for i in range(15)]
    assert result["signal_each"] == [1, 1, 2, 1]
    assert result["signal_any"] == 2 and result["signal_all"] == 1


@pytest.mark.parametrize("bad", [np.nan, np.inf, -np.inf, -1, 1.1])
def test_no_invalid_p_values(bad):
    p = np.ones((5, 4))
    p[-1, 1] = bad
    with pytest.raises(ValueError):
        stress.holm_reject(p)


def test_missing_candidate_or_bad_training_stops():
    a = np.ones((2, 10, 4))
    for train, obs in ((a, a[0, :, :3]), (a[:, :0], a[0]), (a[:0], a[0]), (a * np.nan, a[0])):
        with pytest.raises(ValueError):
            stress.envelope_p(train, obs, 0.01)
    with pytest.raises(ValueError):
        stress.holm_reject(a[0, :, :-1])


def test_holdout_never_used_to_fit_and_no_random_overlap(monkeypatch):
    calls = []
    fit = stress._fit

    def record(name, validation, trials, batch):
        calls.append((name, validation))
        return fit(name, validation, trials, batch)

    monkeypatch.setattr(stress, "_fit", record)
    rows = stress.evaluate(127, 100)
    assert calls == [(s, False) for s in stress.TRAIN] + [(s, True) for s in stress.SCENARIOS]
    assert rows == stress.evaluate(127, 27)
    assert set(stress.worst_cases(rows, 127)) == {"inside", "outside"}


def test_cli_withholds_output_on_mismatch(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(stress, "FOLDER", tmp_path)
    assert stress.main([]) == 3
    assert capsys.readouterr().out == ""
    monkeypatch.setattr(stress, "report", lambda: {"unseal_authorized": False})
    (tmp_path / "D11-STRESS.json").write_text('{"unseal_authorized": 0}')
    assert stress.main(["--check"]) == 3
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(("key", "value"), [
    ("null_each", [6, 0, 0, 0]), ("null_each", [0] * 4),
    ("signal_each", [7, 7, 7]), ("signal_each", [7, 7, 7, 7]),
    ("signal_any", 1), ("signal_all", 3), ("signal_all", True),
    ("false_families", [5] * 14), ("false_families", [5] * 14 + [11]),
])
def test_invalid_aggregate_stops_publication(key, value):
    row = dict(null_each=[2] * 4, false_families=[5] * 15,
               signal_each=[2, 3, 4, 5], signal_any=7, signal_all=1)
    stress._check_counts(row, 10)
    with pytest.raises(ValueError):
        stress._check_counts({**row, key: value}, 10)


def test_published_method_and_all_855_conditional_intervals():
    saved = json.loads((stress.FOLDER / "D11-STRESS.json").read_text())
    assert saved["plan_sha256"] == hashlib.sha256((stress.FOLDER / "D11-STRESS-PLAN.md").read_bytes()).hexdigest()
    assert saved["unseal_authorized"] is False and saved["stage"] == "simulation_only"
    assert saved["training_trials"] == saved["validation_trials"] == 50_000
    assert saved["cells"] == 855 and saved["masks"] == [f"{i:04b}" for i in range(15)]
    assert saved["trained_on"] == list(stress.TRAIN) and "outside" not in saved["trained_on"]
    rows = saved["counts"]
    n = saved["validation_trials"]
    assert saved["worst"] == stress.worst_cases(rows, n)
    assert set(rows) == set(stress.SCENARIOS)
    for name, windows in rows.items():
        assert set(windows) == {"35", "36", "37"}
        for methods in windows.values():
            assert set(methods) == set(stress.METHODS) | ({"ols_t"} if name == "iid" else set())
            for item in methods.values():
                for key in ("null_each", "signal_each"):
                    assert len(item[key]) == 4 and all(0 <= x <= n for x in item[key])
                assert max(item["null_each"]) <= item["false_families"][0] <= sum(item["null_each"])
                assert 0 <= item["signal_all"] <= min(item["signal_each"])
                assert max(item["signal_each"]) <= item["signal_any"] <= min(n, sum(item["signal_each"]))
    for methods in saved["worst"].values():
        for v in methods.values():
            ci = binomtest(v["count"], n).proportion_ci(confidence_level=1 - 0.05 / 855, method="exact")
            assert abs(v["low"] - ci.low) < 1e-8 and abs(v["high"] - ci.high) < 1e-8
            expected = "above" if ci.low > 0.05 else "within" if ci.high <= 0.05 else "inconclusive"
            assert v["status"] == expected
