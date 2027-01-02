"""Independent, in-memory count of L-044 D4 rolling-window decisions."""

from math import floor
from numbers import Integral

import numpy as np
import pandas as pd
import statsmodels.api as sm
from pandas.api.types import is_float_dtype, is_integer_dtype
from scipy.stats import norm


_COLUMNS = ["NI", "RESVAR", "EP", "AC", "Mkt-RF", "RF"]
_FIRST_MONTH = pd.Timestamp("1963-07-31")
_LAST_MONTH = pd.Timestamp("2023-10-31")


def reference_counts(frame: pd.DataFrame, effects: np.ndarray, months: int) -> dict:
    """Count gates for U1–U4, using monthly decimal returns and annual effects."""
    if not isinstance(months, Integral) or months not in (35, 36, 37):
        raise ValueError("months must be 35, 36, or 37")
    if (
        not isinstance(effects, np.ndarray)
        or effects.shape != (4,)
        or effects.dtype.kind not in "fiu"
    ):
        raise ValueError("effects must be four real annualized values")
    effects = effects.astype(float)
    if not np.isfinite(effects).all() or (effects <= 0).any():
        raise ValueError("effects must be finite and strictly positive")

    if (
        not isinstance(frame, pd.DataFrame)
        or len(frame.columns) != len(_COLUMNS)
        or set(frame.columns) != set(_COLUMNS)
    ):
        raise ValueError("frame must contain NI, RESVAR, EP, AC, Mkt-RF, and RF")
    index = frame.index
    if len(index) < months:
        raise ValueError("frame must contain at least one complete window")
    if not isinstance(index, pd.DatetimeIndex) or index.tz is not None or index.hasnans:
        raise ValueError("frame index must contain month-end dates")
    if index.min() < _FIRST_MONTH or index.max() > _LAST_MONTH:
        raise ValueError("frame dates must be between 1963-07-31 and 2023-10-31")
    expected_dates = pd.date_range(
        index.min().normalize(), index.max().normalize(), freq=pd.offsets.MonthEnd()
    )
    if len(index) != len(expected_dates) or not (index == expected_dates).all():
        raise ValueError("frame dates must be consecutive, ascending calendar month ends")

    if not all(is_float_dtype(dtype) or is_integer_dtype(dtype) for dtype in frame.dtypes):
        raise ValueError("frame returns must be real numbers")
    returns = frame[_COLUMNS].to_numpy(dtype=float, na_value=np.nan)
    if not np.isfinite(returns).all():
        raise ValueError("frame returns must be finite")
    legs = returns[:, :4]
    total = np.column_stack((legs.mean(axis=1), legs[:, 1], legs[:, 2], legs[:, 0]))
    excess = total - returns[:, 5, None]
    design = np.column_stack((np.ones(len(frame)), returns[:, 4]))

    lag = floor(4 * (months / 100) ** (2 / 9))
    intercepts = np.empty((len(frame) - months + 1, 4))
    errors = np.empty_like(intercepts)
    for start in range(len(intercepts)):
        window = slice(start, start + months)
        if np.linalg.matrix_rank(design[window]) < 2:
            raise ValueError("market regression design is singular")
        for candidate in range(4):
            fit = sm.OLS(excess[window, candidate], design[window]).fit(
                cov_type="HAC",
                cov_kwds={"maxlags": lag, "kernel": "bartlett", "use_correction": False},
            )
            intercepts[start, candidate] = 12 * fit.params[0]
            errors[start, candidate] = 12 * fit.bse[0]

    if not np.isfinite(intercepts).all() or not np.isfinite(errors).all() or (errors <= 0).any():
        raise ValueError("regression requires finite intercepts and positive finite HAC standard errors")
    centered = intercepts - intercepts.mean(axis=0)

    counts = {}
    for name, shift in (("null", 0.0), ("effect", effects)):
        estimates = centered + shift
        magnitude = estimates >= effects / 2
        p_values = norm.sf(estimates / errors)
        order = p_values.argsort(axis=1)
        ranked = np.take_along_axis(p_values, order, axis=1)
        # Values above one can be left unclipped for the strict 0.05 comparison.
        adjusted = np.maximum.accumulate(ranked * [4, 3, 2, 1], axis=1)
        holm = np.empty_like(magnitude)
        np.put_along_axis(holm, order, adjusted < 0.05, axis=1)
        both = magnitude & holm
        counts[name] = {
            "magnitude": magnitude.sum(axis=0).tolist(),
            "holm": holm.sum(axis=0).tolist(),
            "both": both.sum(axis=0).tolist(),
            "any_holm": int(holm.any(axis=1).sum()),
            "any_both": int(both.any(axis=1).sum()),
            "all_both": int(both.all(axis=1).sum()),
        }
    return counts
