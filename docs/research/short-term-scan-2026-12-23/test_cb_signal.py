"""cb_signal 的测试，全部用合成数据。运行：research-py/.venv/bin/python -m pytest <本文件>"""
import copy
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

import cb_signal as C


def panel(n_bonds=60, n_days=200, seed=0):
    rng = np.random.default_rng(seed)
    days = pd.bdate_range("2019-01-01", periods=n_days)
    codes = np.array([f"11{i:04d}" for i in range(n_bonds)])
    f = lambda a: pd.DataFrame(a, index=days, columns=codes)
    stock = 10 * np.exp(np.cumsum(rng.normal(0, 0.02, (n_days, n_bonds)), axis=0))
    cv = stock * 10
    rs = np.diff(np.log(cv), axis=0, prepend=np.log(cv[:1]))
    close = 110 * np.exp(np.cumsum(0.6 * rs + rng.normal(0, 0.005, rs.shape), axis=0))
    return SimpleNamespace(
        days=days, codes=codes, stock_of={c: c for c in codes},
        open=f(close * 1.001), high=f(close * 1.01), low=f(close * 0.99), close=f(close), volume=f(np.full(close.shape, 1e5)),
        premium=f((close / cv - 1) * 100), conv_price=f(np.full(close.shape, 10.0)), conv_value=f(cv),
        stock_close=f(stock), stock_open=f(stock), listed_days=f(np.arange(1, n_days + 1)[:, None] * np.ones(n_bonds, int)),
        notice=pd.Series(pd.NaT, index=codes), maturity=pd.Series(pd.Timestamp("2030-01-01"), index=codes),
    )


FRAMES = ("open", "high", "low", "close", "volume", "premium", "conv_price", "conv_value", "stock_close", "stock_open", "listed_days")


def at(p, t):
    s = C.signals(p, start="2019-01-01")
    return s[s.t == t].reset_index(drop=True)


def test_truncation_and_future_scramble():
    p = panel()
    for t in C.week_ends(p.days, "2019-05-01")[:4]:
        t = int(t)
        cut, bad = copy.copy(p), copy.copy(p)
        for k in FRAMES:
            setattr(cut, k, getattr(p, k).iloc[: t + 1])
            x = getattr(p, k).astype(float)
            x.iloc[t + 1:] = np.random.default_rng(1).uniform(1, 1000, x.iloc[t + 1:].shape)
            setattr(bad, k, x)
        cut.days = p.days[: t + 1]
        want = at(p, t)
        assert len(want) == 10
        pd.testing.assert_frame_equal(at(cut, t), want)
        pd.testing.assert_frame_equal(at(bad, t), want)
        pd.testing.assert_frame_equal(C.controls2(cut, want), C.controls2(p, want))


@pytest.mark.parametrize("n,k", [(9, 0), (10, 10), (52, 10), (101, 11), (150, 15), (300, 20)])
def test_pick_count(n, k):
    assert C.pick_count(n) == k


def test_selects_the_oversold_one():
    p = panel()
    t = int(C.week_ends(p.days, "2019-06-01")[0])
    p.close.iloc[t, 7] *= 0.90
    s = at(p, t)
    assert s.code.iloc[0] == p.codes[7] and s.score.iloc[0] < -0.08


def test_filters_use_only_known_information():
    p = panel()
    t = int(C.week_ends(p.days, "2019-06-01")[0])
    d = p.days[t]
    for j in (1, 2, 3, 4, 5, 6):
        p.close.iloc[t, j] *= 0.90
    p.close.iloc[t - 5: t + 1, 1] *= 0.5                  # 价格 < 90
    p.listed_days.iloc[t, 2] = 59
    p.notice.iloc[3] = d                                   # 当天公告：剔除
    p.notice.iloc[4] = d + pd.Timedelta(days=1)            # 次日公告：t 日不知道
    p.maturity.iloc[5] = d + pd.Timedelta(days=20)
    p.volume.iloc[t, 6] = 0
    got = set(at(p, t).j)
    assert 4 in got and not got & {1, 2, 3, 5, 6}


def test_beta_excludes_t_and_needs_40_days():
    p = panel()
    t = 100
    b = C.features(p, t)["beta"]
    p.close.iloc[t] *= 1.3
    np.testing.assert_allclose(C.features(p, t)["beta"], b)
    x = np.tile(np.linspace(-0.02, 0.02, 60)[:, None], (1, 2))
    y = 0.5 * x + 0.001
    y[:21, 1] = np.nan                                     # 只剩 39 天
    got = C.beta_at(y, x)
    assert got[0] == pytest.approx(0.5) and np.isnan(got[1])


def test_controls_and_groups():
    p = panel(n_bonds=200)
    s = C.signals(p, start="2019-06-01")
    c = C.controls2(p, s)
    assert len(c)
    assert not set(zip(c.t, c.ctl_j)) & set(zip(s.t, s.j))
    t = int(s.t.iloc[0])
    f = C.features(p, t)
    for r in c[c.t == t].itertuples():
        assert abs(f["r5_stock"][r.ctl_j] - f["r5_stock"][r.j]) <= C.CTL_BAND
    g = C.groups(p, t)
    assert set(g) == set(range(9)) and s.group.between(0, 8).all()


def test_fills():
    p = panel()
    sig = pd.DataFrame({"t": [50, 60, 70, 80, 197], "j": [0, 1, 2, 3, 4]})
    p.volume.iloc[51, 0] = 0                               # 买不进，不顺延
    p.volume.iloc[66, 1] = 0                               # 卖出顺延一天
    p.volume.iloc[76:, 2] = 0                              # 之后再没成交
    f = C.fills(p, sig)
    assert f.status.tolist() == ["no_buy", "deferred", "no_exit", "ok", "past"]
    assert f.exit.tolist()[1] == 67 and f.entry.tolist()[3] == 81 and f.exit.tolist()[3] == 86


def test_limit_only_after_2022_08():
    p = panel()
    sig = pd.DataFrame({"t": [50], "j": [0]})
    p.open.iloc[51, 0] = p.close.iloc[50, 0] * 1.3
    assert C.fills(p, sig).status.iloc[0] == "ok"
    q = copy.copy(p)
    q.days = pd.bdate_range("2023-01-02", periods=len(p.days))
    for k in FRAMES:
        setattr(q, k, getattr(p, k).set_axis(q.days, axis=0))
    assert C.fills(q, sig).status.iloc[0] == "no_buy"


def test_load_refuses_lockbox():
    with pytest.raises(AssertionError):
        C.load(end="2023-11-30")
