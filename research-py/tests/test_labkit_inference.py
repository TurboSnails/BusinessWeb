"""labkit 检验：第三方对照（statsmodels / arch）与 p 值口径。"""

import numpy as np
import pytest
from arch.bootstrap import CircularBlockBootstrap
from arch.covariance.kernel import Bartlett
from statsmodels.stats.multitest import multipletests

from labkit import inference as I

HOLM_TOL = 1e-12
NW_TOL = 1e-10
BOOT_TOL = 1e-12


def series(n=240, seed=7):
    e = np.random.default_rng(seed).normal(0.3, 1, n + 7)
    return np.convolve(e, np.ones(8) / 8, "valid")


@pytest.mark.parametrize("lag", [0, 1, 4, 12])
def test_newey_west_matches_arch_long_run_variance(lag):
    x = series()
    lrv = float(np.squeeze(Bartlett(x - x.mean(), bandwidth=lag, center=False).cov.long_run))
    ref = x.mean() / np.sqrt(lrv / len(x))
    assert abs(I.newey_west_t(x, lag) - ref) <= NW_TOL


def test_newey_west_rejects_bad_input():
    with pytest.raises(ValueError, match="第 2 个"):
        I.newey_west_t([1.0, np.nan, 2.0, 3.0], 1)
    with pytest.raises(ValueError, match="长度"):
        I.newey_west_t([1.0, 2.0], 0)
    with pytest.raises(ValueError, match="lag"):
        I.newey_west_t(series(10), 10)


def test_newey_west_constant_series_is_none():
    assert I.newey_west_t([0.1] * 20, 3) is None


@pytest.mark.parametrize("p", [
    [0.03, 0.001, 0.02, 0.20], [0.010, 0.011, 0.012, 0.013], [0.02, 0.02, 0.02, 0.6, 0.6],
    [0.04], [0.0, 0.0, 0.0], [0.5, 0.9, 0.7],
])
def test_holm_matches_statsmodels(p):
    # 全 0 是 D 审计里真实出过错的用例（给成了 1）
    ref = multipletests(p, method="holm")[1]
    assert np.max(np.abs(I.holm(p) - ref)) <= HOLM_TOL


@pytest.mark.parametrize("p", [[], [0.1, np.nan], [1.2], [-0.1]])
def test_holm_rejects_bad_p(p):
    with pytest.raises(ValueError):
        I.holm(p)


@pytest.mark.parametrize("block", [1, 5, 12, 100])
def test_block_bootstrap_matches_arch_circular(block):
    x = series(100)
    ours = I.block_bootstrap(x, np.mean, block, 200, np.random.default_rng(11))
    bs = CircularBlockBootstrap(block, x, seed=np.random.default_rng(11))
    ref = bs.apply(lambda v: np.atleast_1d(v.mean()), 200)[:, 0]
    assert np.max(np.abs(ours - ref)) <= BOOT_TOL


def test_block_bootstrap_keeps_rows_paired():
    x = np.column_stack([series(50), series(50) + 1])
    out = I.block_bootstrap(x, lambda v: np.mean(v[:, 1] - v[:, 0]), 5, 20, np.random.default_rng(1))
    assert np.allclose(out, 1.0)


@pytest.mark.parametrize("kw", [{"block": 0}, {"block": 51}, {"n": 0}])
def test_block_bootstrap_bad_arguments(kw):
    args = {"block": 5, "n": 10, **kw}
    with pytest.raises(ValueError):
        I.block_bootstrap(series(50), np.mean, rng=np.random.default_rng(1), **args)


def test_block_bootstrap_rejects_nan_data_and_stat():
    with pytest.raises(ValueError, match="第 2 个"):
        I.block_bootstrap([1.0, np.nan, 3.0], np.mean, 1, 5, np.random.default_rng(1))
    with pytest.raises(ValueError, match="统计量"):
        I.block_bootstrap([1.0, 2.0, 3.0], lambda v: np.nan, 1, 5, np.random.default_rng(1))


def test_bootstrap_pvalue_is_centered_and_never_zero():
    boot = np.array([0.9, 1.0, 1.1, 1.2])
    # 中心化：boot - actual = [-0.1, 0, 0.1, 0.2]，没有一个 >= actual - null = 1
    assert I.bootstrap_pvalue(boot, 1.0, null=0.0, side="greater") == pytest.approx(1 / 5)
    assert I.bootstrap_pvalue(boot, 1.0, null=1.0, side="greater") == pytest.approx((1 + 3) / 5)
    assert I.bootstrap_pvalue(boot, 1.0, null=1.0, side="less") == pytest.approx((1 + 2) / 5)


def test_circular_shift_pvalue_counts_zero_shift():
    stats = [1.0, 2.0, 3.0, 4.0]
    assert I.circular_shift_pvalue(5.0, stats, "greater") == pytest.approx(1 / 5)
    assert I.circular_shift_pvalue(3.0, stats, "greater") == pytest.approx(3 / 5)  # 并列计入
    assert I.circular_shift_pvalue(3.0, stats, "less") == pytest.approx(4 / 5)


@pytest.mark.parametrize("stats, side", [([], "greater"), ([1.0, np.nan], "greater"), ([1.0], "two")])
def test_circular_shift_pvalue_bad_input(stats, side):
    with pytest.raises(ValueError):
        I.circular_shift_pvalue(1.0, stats, side)
