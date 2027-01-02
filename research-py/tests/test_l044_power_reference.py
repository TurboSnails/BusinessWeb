from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
from scipy.stats import norm

from scripts import l044_power_reference as power


def _frame(months):
    position = np.linspace(-1, 1, months)
    market = 0.03 * position
    risk_free = 0.002 + 0.05 * position**4
    noise = position**2 - (position**2).mean()
    legs = risk_free[:, None] + market[:, None] * [0.9, 0.1, 1.3, -0.5]
    legs += noise[:, None] * [0.004, 0.023, 0.012, 0.001] + [0.011, 0.003, -0.008, 0.006]
    dates = pd.date_range(end="2023-10-31", periods=months, freq=pd.offsets.MonthEnd())
    return pd.DataFrame(
        np.column_stack((legs, market, risk_free)),
        index=dates,
        columns=["NI", "RESVAR", "EP", "AC", "Mkt-RF", "RF"],
    ), noise


def _counts(magnitude, holm, both, any_holm, any_both, all_both):
    return {
        "magnitude": magnitude,
        "holm": holm,
        "both": both,
        "any_holm": any_holm,
        "any_both": any_both,
        "all_both": all_both,
    }


@pytest.mark.parametrize("months", [35, 36, 37])
def test_effects_straddle_the_analytic_bartlett_cutoff(months):
    frame, noise = _frame(months)
    # With a mean-zero market and orthogonal residuals, intercept variance is
    # the Bartlett-weighted sum of residual cross products divided by T².
    variance = np.dot(noise, noise)
    for lag in (1, 2, 3):
        variance += 2 * (1 - lag / 4) * np.dot(noise[lag:], noise[:-lag])
    standard_errors = 12 * np.sqrt(variance) / months * np.array([0.01, 0.023, 0.012, 0.004])
    cutoff = norm.isf(0.05 / 4) * standard_errors
    zeros = [0, 0, 0, 0]
    ones = [1, 1, 1, 1]

    below = power.reference_counts(frame, 0.99 * cutoff, months)
    above = power.reference_counts(frame, 1.01 * cutoff, months)

    assert below == {
        "null": _counts(zeros, zeros, zeros, 0, 0, 0),
        "effect": _counts(ones, zeros, zeros, 0, 0, 0),
    }
    assert above == {
        "null": _counts(zeros, zeros, zeros, 0, 0, 0),
        "effect": _counts(ones, ones, ones, 1, 1, 1),
    }


def test_centers_each_candidate_across_shared_windows():
    frame, _ = _frame(43)
    effects = np.array([0.002, 0.004, 0.002, 0.0008])
    result = power.reference_counts(frame, effects, 35)
    shifted = frame.copy()
    shifted.iloc[:, :4] += [0.05, -0.02, 0.01, 0.04]

    assert power.reference_counts(shifted, effects, 35) == result
    assert all(0 < count < 9 for count in result["null"]["magnitude"])


def test_holm_uses_every_raw_p_and_rejects_the_cutoff(monkeypatch):
    frame, _ = _frame(35)
    p_values = np.array([[0.019, 0.009, 0.025, 0.05 / 3]])
    monkeypatch.setattr(power, "norm", SimpleNamespace(sf=lambda _: p_values))
    result = power.reference_counts(frame, np.full(4, 0.01), 35)
    zeros = [0, 0, 0, 0]
    first = [0, 1, 0, 0]

    assert result == {
        "null": _counts(zeros, first, zeros, 1, 0, 0),
        "effect": _counts([1, 1, 1, 1], first, first, 1, 1, 0),
    }


@pytest.mark.parametrize("bad_value", [np.nan, np.inf, -np.inf])
def test_rejects_nonfinite_returns(bad_value):
    frame, _ = _frame(35)
    frame.iloc[-1, -1] = bad_value
    with pytest.raises(ValueError, match="returns must be finite"):
        power.reference_counts(frame, np.ones(4), 35)


@pytest.mark.parametrize("change", [
    lambda frame: frame.drop(frame.index[1]),
    lambda frame: frame.iloc[::-1],
    lambda frame: frame.set_axis(frame.index.map(lambda date: date.replace(day=15))),
    lambda frame: frame.set_axis(frame.index + pd.offsets.MonthEnd(1)),
    lambda frame: frame.set_axis(frame.index - pd.offsets.MonthEnd(750)),
])
def test_rejects_an_invalid_calendar(change):
    frame, _ = _frame(36)
    with pytest.raises(ValueError, match="frame dates"):
        power.reference_counts(change(frame), np.ones(4), 35)


def test_rejects_singular_market_window():
    frame, _ = _frame(36)
    frame.loc[frame.index[1:], "Mkt-RF"] = 0.02
    with pytest.raises(ValueError, match="design is singular"):
        power.reference_counts(frame, np.ones(4), 35)


def test_rejects_zero_standard_error():
    frame, _ = _frame(35)
    frame["RESVAR"] = frame["RF"]
    with pytest.raises(ValueError, match="positive finite HAC standard errors"):
        power.reference_counts(frame, np.ones(4), 35)
