"""Frozen definitions, material edge cases, replica and output reconciliation."""

import gzip
import json

import numpy as np
import pandas as pd
import pytest

from audit239 import cases, get, read, thin
from checks239 import evaluate_path
from explain239 import endpoints
from ordered239 import HERE, RULES, WIDTH, masks, match, preflight
from replica.verify239 import rules
from replica.verify239 import test_rules as replica_cases


def blank():
    c = np.ones((60, 1)) * 100
    return c, c.copy(), c.copy()


def signal(c, o, v, k, market=-0.015):
    pair = masks(c, o, v, np.sign(c - o), market)[0][k]
    return bool((pair[0] & pair[1])[0])


def test_two_nonoverlapping_windows():
    c, o, v = blank()
    c[:40] = 118
    v[-20:, 0] = [130, 100] * 10
    o[-20:, 0] = [99, 101] * 10
    assert signal(c, o, v, "L")
    v[-20:-10] = 100
    assert not signal(c, o, v, "L")


def test_price_midpoint_and_strict_sequence():
    c, o, v = blank()
    c[-4:, 0] = [104, 103, 102, 104]
    o[-4:, 0] = [100, 104, 103, 102]
    v[-4:, 0] = [150, 140, 130, 131]
    assert signal(c, o, v, "M")
    c[-2] = 101.99
    assert not signal(c, o, v, "M")
    c[-2] = 102
    v[-1] = 130
    assert not signal(c, o, v, "M")


def test_z_does_not_count_the_last_day_in_prior_pattern():
    c, o, v = blank()
    o[-11:-1, 0] = [99, 101] * 5
    v[-11:-1, 0] = [130, 100] * 5
    o[-1] = 99
    v[-1] = 200
    assert signal(c, o, v, "Z")
    v[-1] = 199
    assert not signal(c, o, v, "Z")


def test_prior_market_crash():
    c, o, v = blank()
    c[-3:, 0] = [99, 99, 100]
    o[-1] = 99
    v[-3:, 0] = [75, 100, 150]
    assert signal(c, o, v, "R")
    assert not signal(c, o, v, "R", -0.0149)
    v[-3] = 76
    assert not signal(c, o, v, "R")


def test_replica_and_fuzz():
    replica_cases()
    rng = np.random.default_rng(239)
    for crash in (True, False):
        c = np.cumprod(1 + rng.normal(0, 0.02, (60, 3000)), axis=0)
        o = c * (1 + rng.normal(0, 0.02, c.shape))
        v = rng.integers(1, 1000, size=c.shape)
        s = np.sign(c - o)
        ref = rules(o, c, v, s, crash)
        for k, (price, active) in masks(c, o, v, s, -0.02 if crash else 0.01)[
            0
        ].items():
            np.testing.assert_array_equal(price & active, ref[k])
    assert get("check") == get("replica/replica")


def test_matching_tie_and_caliper():
    x = np.zeros((7, 5))
    x[1:5] = WIDTH
    x[5] = WIDTH * 1.01
    rows = list(
        match(x, np.ones(7, dtype=bool), np.array([1, 0, 0, 0, 0, 0, 1], dtype=bool))
    )
    assert all(list(y) == [1, 2, 3] for _, y in rows)


def test_cooldown():
    f = pd.DataFrame({"t": [5, 6, 9, 10, 11], "code": ["A", "B", "A", "A", "B"]})
    assert list(thin(f)) == [0, 1, 3, 4]


def test_first_break():
    c = np.ones((20, 3)) * 10
    c[0] = [9, 11, 10]
    c[1] = [8, 12, 10]
    c[5] = [12, 8, 10]
    assert endpoints(c, np.array([9] * 3), np.array([11] * 3)).tolist() == [
        [1, 1, 1, 0, 0],
        [0, 1, 0, 1, 0],
        [0, 0, 0, 0, 1],
    ]


def test_guarded_stats():
    cal = pd.bdate_range("2015-01-01", periods=800)
    for x in (pd.Series(0.01, index=cal[::2]), pd.Series(0.015625, index=cal)):
        with pytest.raises(ValueError, match="Degenerate"):
            preflight(x)
        assert not evaluate_path(x, cal)["valid"]
    with pytest.raises(ValueError, match="segment"):
        preflight(pd.Series(np.arange(400), index=cal[:400]))
    d = pd.Series(np.sin(np.arange(400)) * 0.05, index=cal[::2])
    preflight(d)
    assert evaluate_path(d, cal)["valid"]


def test_complete_files():
    f = read("events")
    p = read("pairs")
    cases(f, p)
    path = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))
    for k in RULES:
        z = f[f.rule == k]
        r = get("results")[k]
        assert z.date.nunique() == r["dates"] and len(z) == r["n"]
        assert z.groupby("date").net.mean().mean() == pytest.approx(r["net"])
        assert get("accounts")[k]["closed"] == len(path[k]["trades"])
        assert not r["watch"] and get("checks")["calendar"][k]["full_holm"] == r["holm"]
