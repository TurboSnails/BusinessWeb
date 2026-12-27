import json

import pandas as pd
import pytest
from audit327 import run
from study327 import D, P, fee, fill, signal


def test_threshold():
    for s in (-1, 1):
        assert signal(D(100 + s), D(100)) == (s, True)
        assert signal(D(100) + s * D(".99"), D(100)) == (s, False)
    assert signal(D(100), D(100)) == (0, False)


def price(a, b, side=1, day="20230320"):
    return fill(300, day, D(4000), side, [D(a)], [D(b)], "standard")


def test_fees():
    assert fee(D(50), D(1)) == D(".01")
    assert price(4000, 4000)["commission"] == 488.4
    assert price(4000, 4000, day="20230317")["commission"] == 626.4
    assert price(4000, 4000)["pnl"] == -728.4


@pytest.mark.parametrize("s", [-1, 1])
def test_limit(s):
    r = price(4000 + 380 * s, 4000, s)
    assert not r["fill"] and not r["blocked"] and r["pnl"] == 0
    assert price(4000, 4000 - 380 * s, s)["blocked"]
    assert not price(4000, 4000 + 380 * s, s)["blocked"]


def test_direction():
    a, b = price(4000, 4010), price(4000, 4010, -1)
    assert a["gross"] == -b["gross"] == 25
    assert a["pnl"] - b["pnl"] == 6000


def test_replay():
    assert run() == json.loads((P / "audit.json").read_text())


def test_accounts():
    g = pd.read_csv(P / "orders.csv.gz")
    results = json.loads((P / "results.json").read_text())["tests"]
    assert len(results) == 8
    for k, r in results.items():
        h = g[g.key == k]
        nav = 3e6 + h.pnl.cumsum()
        assert (nav / nav.cummax().clip(lower=3e6) - 1).min() == pytest.approx(r["dd"])
        assert h[h.strict].net.mean() == pytest.approx(r["split"]["strict"]["mean"])
        assert r["holm"] == 1 and not r["watch"] and h.net.mean() < 0
