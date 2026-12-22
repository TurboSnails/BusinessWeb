"""运行（在 research-py 下）：PYTHONPATH=. .venv/bin/python -m pytest ../docs/research/short-term-theme-2026-12-23/chan/test_chan.py -q"""
import importlib.util
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

_spec = importlib.util.spec_from_file_location("signals_mid", Path(__file__).with_name("signals_mid.py"))
mid = importlib.util.module_from_spec(_spec)
sys.modules["signals_mid"] = mid
_spec.loader.exec_module(mid)
chan = mid.chan


def path(*turns, step=None):
    """折线 → (high, low, close)。turns = 价格拐点，相邻拐点之间走 5 根（无包含关系）。"""
    px = [float(turns[0])]
    for a, b in zip(turns, turns[1:]):
        px += list(np.linspace(a, b, 6)[1:])
    px = np.array(px)
    return px + 0.3, px - 0.3, px


def run(*turns, confirm="fx"):
    h, l, c = path(*turns)
    return chan.Chan(h, l, c, confirm)


def kinds(st, k):
    return [(s.bar, s.known) for s in st.signals if s.kind == k]


# ---------------------------------------------------------------- 手工小序列
def test_inclusion_merge():
    # 向上时包含：取高高、高低
    st = chan.Chan([10, 11, 10.8], [9, 10, 10.2], [9.5, 10.5, 10.5])
    assert (st.mh, st.ml) == ([10, 11], [9, 10.2])
    # 向下时包含：取低高、低低
    st = chan.Chan([11, 10, 10.2], [10, 9, 8.8], [10.5, 9.5, 9])
    assert (st.mh, st.ml) == ([11, 10], [10, 8.8])


def test_fractal_and_stroke():
    st = run(15, 10, 16, 11, 14)
    assert [(p.typ, p.raw) for p in st.pts] == [(chan.BOT, 5), (chan.TOP, 10), (chan.BOT, 15)]
    # 笔端在分型第三根 K 收盘时确认
    assert kinds(st, "bot")[0] == (15, 16)   # 第一个端点不算笔端，从第二笔起


def test_new_stroke_needs_three_bars_between():
    base_h = [12, 11, 10, 11, 12, 11, 10]
    st = chan.Chan(base_h, [x - 0.5 for x in base_h], base_h)
    # 底（第 2 根）与顶（第 4 根）之间只隔 1 根，不成笔
    assert [p.typ for p in st.pts] == [chan.BOT]


def test_b3_and_center():
    # 进入段 上涨 → 中枢(16-13,13-15.5,15.5-13.5) → 离开 → 回试不进中枢
    st = run(12, 8, 16, 13, 15.5, 13.5, 20, 17, 19)
    assert st.center is None or st.center.zg < 17
    got = kinds(st, "b3")
    assert len(got) == 1
    bar, known = got[0]
    assert bar == 35 and known == 36
    # 回试跌回中枢则没有三买
    assert kinds(run(12, 8, 16, 13, 15.5, 13.5, 20, 15, 19), "b3") == []


def test_b1_b2_trend_divergence():
    # 两个下移、互不重叠的中枢，末段跌势放缓（面积小）→ 一买；随后不破低点 → 二买
    st = run(38, 40, 30, 34, 31, 33, 20, 24, 21, 23, 18.5, 22, 19.5, 23)
    assert len(st.centers) >= 1
    assert len(kinds(st, "b1")) == 1
    assert len(kinds(st, "b2")) == 1
    assert kinds(st, "b1")[0][0] == 50 and kinds(st, "b2")[0][0] == 60


def test_sell_mirror():
    turns = (38, 40, 30, 34, 31, 33, 20, 24, 21, 23, 18.5, 22, 19.5, 23)
    st = run(*[60 - x for x in turns])
    assert kinds(st, "s1") == kinds(run(*turns), "b1")


def test_lock_mode_later_than_fx():
    turns = (12, 8, 16, 13, 15.5, 13.5, 20, 17, 21)
    fx, lock = kinds(run(*turns), "b3"), kinds(run(*turns, confirm="lock"), "b3")
    assert lock == [] or lock[0][1] > fx[0][1]
    lock = kinds(run(*turns, 18, 22, confirm="lock"), "b3")
    assert lock[0][0] == fx[0][0] and lock[0][1] > fx[0][1]


# ---------------------------------------------------------------- 截断不变性（真实股票）
NSTOCK = 60


@pytest.fixture(scope="module")
def sample():
    d = mid.base.load()
    n = np.isfinite(d["close_adj"]).sum(axis=0)
    cols = np.random.default_rng(1).choice(np.flatnonzero(n > 750), NSTOCK, replace=False)
    sub = {k: (v[:, cols] if getattr(v, "ndim", 1) == 2 else v) for k, v in d.items()}
    sub["codes"] = d["codes"][cols]
    sub["week_end"] = mid.week_ends(pd.DatetimeIndex(d["days"]))   # 交易日历事先公布
    return sub


def cut(d, T):
    out = {k: (v[:T] if k not in ("codes",) else v) for k, v in d.items()}
    return out


CUTS = [400, 901, 1333, 1777, 2222, 2503, 2999, 3344, 3601, 4000, 4300]


@pytest.mark.parametrize("freq,confirm", [("D", "fx"), ("W", "fx"), ("D", "lock"), ("W", "lock")])
def test_truncation_events(sample, freq, confirm):
    full = mid.build(sample, freq, confirm, nproc=1)
    assert len(full) > 100
    for T in CUTS:
        part = mid.build(cut(sample, T), freq, confirm, nproc=1)
        want = full[full["known_date"] <= sample["days"][T - 1]].reset_index(drop=True)
        pd.testing.assert_frame_equal(part, want)


def test_truncation_many_points(sample):
    """单股逐点截断：每只 40 个随机截断点。"""
    a = mid.adjusted(sample)
    rng = np.random.default_rng(2)
    for j in range(NSTOCK):
        rows = np.flatnonzero(a["bar"][:, j])
        h, l, c = a["h"][rows, j], a["l"][rows, j], a["c"][rows, j]
        full = chan.signals(h, l, c)
        for T in rng.integers(1, len(rows), 40):
            assert chan.signals(h[:T], l[:T], c[:T]) == [s for s in full if s.known < T]


@pytest.mark.parametrize("variant", mid.VARIANTS)
def test_truncation_t0(sample, variant):
    full, uni = mid.t0_signals(variant, sample), mid.t0_universe(sample)
    assert len(full) > 20
    for T in CUTS[1:]:
        day = sample["days"][T - 1]
        part = mid.t0_signals(variant, cut(sample, T))
        key = ["code", "episode", "known_date"]
        pd.testing.assert_frame_equal(part.sort_values(key).reset_index(drop=True),
                                      full[full["known_date"] <= day].sort_values(key).reset_index(drop=True))
        pd.testing.assert_frame_equal(mid.t0_universe(cut(sample, T)),
                                      uni[uni["known_date"] <= day].reset_index(drop=True))


def test_t0_state_machine(sample):
    s = mid.t0_signals("main", sample).sort_values(["code", "episode", "known_date"])
    for _, g in s.groupby(["code", "episode"]):
        acts = list(g["action"])
        assert acts == ["sell", "buy"] * (len(acts) // 2) + ["sell"] * (len(acts) % 2)
        assert (g["known_date"] > g["episode"]).all()
        assert g["known_date"].is_unique
