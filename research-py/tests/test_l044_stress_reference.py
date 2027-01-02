"""Independent checks of the stress calculations on synthetic arrays."""

import numpy as np
import pytest
from scipy.stats import binomtest
from statsmodels.stats.multitest import multipletests

from scripts import l044_stress as stress


def _envelope_reference(train, obs, delta):
    draws_per_scenario = train.shape[1]
    expected = np.empty(obs.shape)
    for row_index, row in enumerate(obs):
        for column, observation in enumerate(row):
            hits = max(
                sum(draw[column] >= observation for draw in scenario)
                for scenario in train
            )
            upper = binomtest(
                hits, draws_per_scenario, alternative="less"
            ).proportion_ci(confidence_level=1 - delta, method="exact").high
            expected[row_index, column] = max(
                (hits + 1) / (draws_per_scenario + 1), upper
            )
    return expected


@pytest.mark.parametrize("delta", [0.001, 0.45])
def test_envelope_p_counts_ties_and_takes_scenario_maximum(delta):
    train = np.array(
        [
            [[0, 0, 2, 0], [2, 0, 2, 1], [2, 0, 2, 1]],
            [[0, 2, 0, 1], [0, 2, 0, 1], [1, 2, 2, 1]],
        ]
    )
    obs = np.array([[2, 2, 2, 1], [3, 3, 3, 3], [-1, -1, -1, -1]])

    actual = stress.envelope_p(train, obs, delta)

    np.testing.assert_allclose(
        actual, _envelope_reference(train, obs, delta), rtol=0, atol=1e-9
    )
    np.testing.assert_array_equal(actual[[0, 2], 1:], 1.0)
    if delta == 0.45:
        np.testing.assert_array_equal(actual[1], 1 / 4)


def test_envelope_p_matches_scalar_reference_on_seeded_scenarios():
    rng = np.random.default_rng(10021)
    train = rng.integers(-12, 13, size=(4, 43, 4))
    obs = rng.integers(-15, 16, size=(17, 4))
    delta = 0.007

    np.testing.assert_allclose(
        stress.envelope_p(train, obs, delta),
        _envelope_reference(train, obs, delta),
        rtol=0,
        atol=1e-9,
    )


def test_holm_reject_matches_adjusted_p_values_in_original_order():
    boundary_rows = np.array(
        [
            [0.04, 0.001, 0.02, 0.03],
            [0.049, 0.05 / 4, 0.03, 0.02],
            [0.04, 0.05 / 3, 0.025, 0.001],
            [0.001, 0.025, 0.01, 0.04],
            [0.015, 0.05, 0.004, 0.02],
            [0.02, 0.006, 0.001, 0.006],
            [0.0, 0.0, 0.0, 0.0],
            [1.0, 1.0, 1.0, 1.0],
        ]
    )
    rng = np.random.default_rng(10022)
    p = np.concatenate([boundary_rows, rng.uniform(0, 0.075, size=(80, 4))])
    # statsmodels' reject flag includes the threshold itself.
    expected = np.array([multipletests(row, method="holm")[1] < 0.05 for row in p])

    actual = stress.holm_reject(p)

    assert actual.dtype == np.bool_
    np.testing.assert_array_equal(actual, expected)
    np.testing.assert_array_equal(
        actual[:6],
        [
            [False, True, False, False],
            [False, False, False, False],
            [False, False, False, True],
            [True, False, True, False],
            [True, False, True, True],
            [True, True, True, True],
        ],
    )


@pytest.mark.parametrize(
    "mu",
    [
        (0.75, 0.0, 0.0, 0.0),
        (0.0, -0.25, 0.0, 0.0),
        (0.0, 0.0, 1.25, 0.0),
        (0.0, 0.0, 0.0, 0.5),
        (-0.5, 0.25, 1.5, -0.75),
    ],
)
def test_shift_adds_constant_to_each_target_and_preserves_market(mu):
    rng = np.random.default_rng(10023)
    draws = rng.normal(size=(3, 7, 5))
    original = draws.copy()

    shifted = stress.shift(draws, np.array(mu))

    assert shifted.shape == original.shape
    for before_path, after_path in zip(original, shifted, strict=True):
        for before, after in zip(before_path, after_path, strict=True):
            market, ni, resvar, ep, ac = before
            shifted_market, shifted_ni, shifted_resvar, shifted_ep, shifted_ac = after
            assert shifted_market == market
            before_combo = (ni + resvar + ep + ac) / 4
            after_combo = (shifted_ni + shifted_resvar + shifted_ep + shifted_ac) / 4
            np.testing.assert_allclose(
                [
                    after_combo - before_combo,
                    shifted_resvar - resvar,
                    shifted_ep - ep,
                    shifted_ni - ni,
                ],
                mu,
                rtol=0,
                atol=1e-12,
            )
