import json
from itertools import combinations

import numpy as np
import pandas as pd
import pytest

from audit245 import condition, direct
from volume245 import CLOCK, HERE, PREV, I, J, compute, pairs


def example():
    x = dict.fromkeys(CLOCK, (10, 10, 10, 10, 100, 1000))
    x["0940"] = (10, 11, 10, 11, 200, 2100)
    x["0945"] = (11, 11, 10, 10, 50, 525)
    return x


def score(x):
    return tuple(compute(pairs(x), np.random.default_rng(1))[:, 0])


def test_hour():
    assert len(I) == 110 and ((I + 1) // 6 == (J + 1) // 6).all()
    assert (I < J).all() and I.min() == 0 and J.max() == 45


def test_first_last():
    x = example()
    x["0935"] = x["1500"] = None
    assert score(x) == direct(x) == (1, 7)


def test_noon():
    x = example()
    x["1305"] = x.pop("0945")
    x["0945"] = x["0950"]
    assert score(x)[0] == 0


def test_zero():
    x = example()
    x["0940"] = (10, 11, 10, 11, 0, 0)
    assert score(x) == (0, 0)


def test_inverse():
    x = example()
    x["0940"] = (10, 11, 10, 11, 50, 525)
    x["0945"] = (11, 11, 10, 10, 200, 2100)
    assert score(x) == (-1, -7)


def test_tied_positions():
    x = example()
    x["0940"] = (10, 12, 10, 11, 200, 2100)
    x["0945"] = (11, 11, 9, 10, 50, 525)
    assert score(x) == (1, 0)


def test_permutations():
    x = example()
    # In the five-bar opening bucket a lone high-range bar stays unpaired.
    # Move both non-flat candles to a six-bar bucket so they can swap.
    x["1005"], x["0940"] = x["0940"], x["1005"]
    x["1010"], x["0945"] = x["0945"], x["1010"]
    k, _ = condition(x, np.random.default_rng(2))
    assert k[:, :, 0].all()
    assert not k[:, 0].all()


def test_real_scores_and_draws():
    s = pd.read_csv(HERE / "signals.csv.gz")
    e = pd.read_csv(PREV / "events.csv.gz").merge(s, on=["code", "day"], validate="m:1")
    d = json.loads((HERE / "results.json").read_text())
    y = pd.read_csv(HERE / "shuffles.csv.gz")
    for key, r in d["tests"].items():
        g = e[e.book == key[0]]
        actual = []
        rand = []
        for _, t in g.groupby("day"):
            k = t[key[1]] > 0
            actual.append(t.O_main[k].sum() / len(t))
            rand.append(
                np.mean([sum(v) / len(t) for v in combinations(t.O_main, k.sum())])
            )
        assert np.mean(actual) == pytest.approx(r["net"])
        assert np.mean(rand) == pytest.approx(r["random_net"])
        c = y[y.rule == key]
        assert len(c) == 1000 and c.edge.iloc[0] == pytest.approx(
            np.mean(actual) - np.mean(rand)
        )
        assert c.selected.iloc[0] == r["selected"]


def test_tables():
    from report245 import render

    assert render() == (HERE / "RESULTS.md").read_text()
