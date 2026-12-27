import csv
import gzip
import itertools
import json
from datetime import date
from math import isclose

import numpy as np
import pytest

from pair316 import FEES, HERE, active, blocks, fill, margin, pnl, signal, stats


def venue(rate):
    return {
        "marks": {i: (100, 110) for i in range(264)},
        "rates": {i: rate for i in range(0, 264, 8)},
        "trades": {i: (100, 20) for i in [17, 18, 257, 258]},
    }


def test_exact_threshold():
    assert not active(27000) and not active(-27000)
    assert active(27001) and active(-27001)
    a, b = venue(20000), venue(11000)
    a["rates"][24] = 90000000
    assert signal([a, b], 0) == (27000, 100)


def test_exclude_past_include_last():
    a, b = venue(0), venue(0)
    a["rates"][16] = 500000
    b["rates"][24] = 10000
    a["rates"][256] = 40000
    r = fill([a, b], 0, 500000, "base")
    assert r[0]["side"] == -1 and r[1]["side"] == 1
    assert isclose(r[0]["funding"], 0.04)
    assert isclose(r[1]["funding"], -0.01)
    assert isclose(pnl(r, 30)["net"], -7.2)


def test_convergence_and_friction():
    a, b = venue(0), venue(0)
    b["trades"][17] = (105, 20)
    a["trades"][257] = (120, 20)
    b["trades"][257] = (122, 20)
    z = pnl(fill([a, b], 0, -1, "base"), 1)
    assert z["price"] == 3 and z["fund"] == 0
    assert isclose(z["cost"], 220 * FEES[0] + 227 * FEES[1])
    assert isclose(pnl(fill([a, b], 0, -1, "double"), 1)["cost"], z["cost"] * 2)


def test_gaps():
    pair = [venue(0), venue(0)]
    del pair[0]["trades"][257]
    assert fill(pair, 0, 100, "base") is None
    assert [x["end"] for x in fill(pair, 0, 100, "base", True)] == [258, 258]
    del pair[1]["trades"][17]
    assert fill(pair, 0, 100, "base", True) is None


def test_margin_independent():
    a, b = venue(-10000), venue(-10000)
    a["marks"][150] = (100, 300)
    legs = fill([a, b], 0, 1, "base")
    assert margin(a, legs[0], 1, 150) < 0
    assert margin(b, legs[1], 1, 150) > 0
    assert isclose(legs[0]["bad"], -0.3)
    assert legs[1]["bad"] == 0


def test_month_blocks():
    z = blocks()
    assert z.shape == (19999, 64) and z.max() == 63
    assert np.all(np.diff(z[:, :7], axis=1) % 64 == 1)
    e = np.arange(64) - 31.5
    s = stats(1, e, np.array([2.0, 0.0, np.nan]))
    assert s["p"] == 0.75 and s["empty"] == 1
    w = np.maximum(0, 1 - abs(e[:, None] - e[None, :]) / 7)
    assert isclose(s["t"], 1 / np.sqrt(e @ w @ e))


@pytest.mark.parametrize("coin,n,orders", [("BTC", 192, 56), ("ETH", 162, 57)])
def test_account(coin, n, orders):
    r = json.loads((HERE / "results.json").read_text())[coin]
    check = json.loads((HERE / "audit.json").read_text())[coin]
    b = r["runs"]["base"]
    assert (
        b["events"]["n"] == n and r["ties"] + check["rows"] + len(b["missing"]) == 1938
    )
    assert all(not v["active"] for v in b["missing"])
    assert max(check["errors"].values()) < 1e-7
    assert len(check["days"]) == 10 and isclose(sum(check["days"]), b["events"]["fund"])
    assert b["account"]["n"] == orders == check["orders"]
    with gzip.open(HERE / "orders.csv.gz", "rt") as f:
        rows = [
            x for x in csv.DictReader(f) if x["coin"] == coin and x["mode"] == "base"
        ]
    assert len(rows) == orders
    assert all(
        date.fromisoformat(a["exit"]) < date.fromisoformat(c["day"])
        for a, c in itertools.pairwise(rows)
    )
    assert isclose(sum(float(x["net"]) for x in rows), b["account"]["pnl"])
    assert not r["watch"]
