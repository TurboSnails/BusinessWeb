"""D11 只用合成输入，交叉核验回归统计量和完整 Holm 的批内拒绝次数。"""

import json
from pathlib import Path

import numpy as np
import pytest
import statsmodels.api as sm
from scipy.stats import norm, t

from factorlab.guard import holm
from scripts import l044_size as size


@pytest.mark.parametrize("n", size.MONTHS)
def test_statistics_against_individual_fits(n):
    raw = np.random.default_rng(355).normal(size=(7, n, 5))
    hac, ols = size.statistics(raw)
    for i, sample in enumerate(raw):
        x = sm.add_constant(sample[:, 0])
        y = [sample[:, 1:].mean(axis=1), sample[:, 2], sample[:, 3], sample[:, 1]]
        for j, response in enumerate(y):
            fit = sm.OLS(response, x).fit()
            ref = fit.get_robustcov_results(cov_type="HAC", maxlags=3, use_correction=False)
            assert hac[i, j] == pytest.approx(ref.tvalues[0], abs=1e-11)
            assert ols[i, j] == pytest.approx(fit.tvalues[0], abs=1e-11)


def test_all_three_methods_match_full_holm_and_are_invariant_to_batch_size():
    trials = 253
    result = size.simulate(trials, batch=50)
    assert result == size.simulate(trials, batch=trials)
    draws = np.random.Generator(np.random.PCG64(4401)).standard_normal((trials, 37, 5))
    for n in size.MONTHS:
        hac, ols = size.statistics(draws[:, :n])
        p = {"hac_normal": norm.sf(hac), "hac_t": t.sf(hac, n - 2), "ols_t": t.sf(ols, n - 2)}
        for key, matrix in p.items():
            expected = sum((holm(row)[0] < 0.05).any() for row in matrix)
            assert expected == result["null_any_holm"][str(n)][key]


@pytest.mark.parametrize("bad", [np.zeros((2, 35, 5)), np.full((2, 36, 5), np.nan), np.ones((2, 37, 4))])
def test_bad_draws_stop(bad):
    with pytest.raises(ValueError):
        size.statistics(bad)


def test_published_simulation_is_reproducible():
    folder = Path(__file__).resolve().parents[2] / "docs/research/factorlab-us-2027Q1"
    assert size.simulate() == json.loads((folder / "D11-SIZE.json").read_text())
