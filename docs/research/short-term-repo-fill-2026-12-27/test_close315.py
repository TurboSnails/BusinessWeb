import csv
import gzip
import json
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from math import isclose

import numpy as np
import pytest

from close315 import CLOCK, CODES, HERE, adjust, blocks, net, stamp, stats, tick, trade

R = json.loads((HERE / "results.json").read_text())


def test_units():
    assert stamp("15:05:00") == stamp("1505") == 905
    assert tick("1.355") == 1355
    assert net(1365, 1) == 274 and net(1365, 3) == 1022
    with pytest.raises(ValueError):
        net(0, 1)


def test_boundaries_and_linear_control():
    # 0.365% per step is exactly 100 cents/day on this principal.
    r = {
        i: [4000 - 365 * ((i - 890) // 10)] * 4 + [1]
        for i in [785, 890, 895, 900, 905, 910, 915, 920]
    }
    r[895] = [1] * 5
    t = trade(r, 1)
    assert t["D"] == t["A"] == t["B"] == 100
    assert t["J"] == 0 and t["early"] == net(3635, 1)
    r[910][-1] = 0
    with pytest.raises(AssertionError):
        trade(r, 1)


def test_cash_independent_raw_replay():
    raw = json.loads(gzip.decompress((CLOCK / "bars.json.gz").read_bytes()))
    with gzip.open(CLOCK / "panel.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    for m in CODES:
        bars = {row[0]: row[1] for row in raw[m + "5"]["rows"]}
        days = R["days"][m]
        assert len(days) == 89 and sum(t["n"] for t in days.values()) == 133
        for row in rows:
            d = row["day"]
            if d not in days:
                continue
            n = (
                date.fromisoformat(row["withdraw"]) - date.fromisoformat(row["usable"])
            ).days

            def gross(t, bars=bars, d=d, n=n):
                rate = Decimal(bars[d + " " + t + ":00"])
                return int(
                    (rate * 100000 * n / 365).quantize(Decimal(1), ROUND_HALF_UP)
                )

            t = days[d]
            assert n == t["n"]
            assert gross("15:00") - gross("15:10") == t["D"]
            assert gross("13:05") - gross("15:05") == t["noon"]
            assert (
                t["J"]
                == t["D"]
                - (gross("14:50") - gross("15:00") + gross("15:10") - gross("15:20"))
                / 2
            )
        assert sum(r["D"] for r in days.values()) == {"H": 420, "S": -670}[m]


def test_hac_matrix():
    x = np.arange(8.0) ** 2
    n = np.array([1, 3, 1, 2, 1, 1, 1, 1])
    idx = blocks(len(x))
    s = stats(x, n, idx)
    a = np.arange(len(x))
    w = np.maximum(0, 1 - abs(a[:, None] - a[None, :]) / 5)
    z = x - x.sum() / n.sum() * n
    assert isclose(s["t"], x.sum() / np.sqrt(z @ w @ z))
    assert idx.shape == (49999, 8)
    assert ((np.diff(idx[:, :5]) % 8) == 1).all()
    assert (idx == 7).any()


def test_holm_monotone_and_gate():
    r = {
        k: {
            "count": 82,
            "p": p,
            "D": {"t": 4, "bp": 5},
            "J": {"t": 4},
            "stress": {"low": 1},
        }
        for k, p in enumerate([0.021, 0.02])
    }
    adjust(r)
    assert all(t["holm"] == 0.04 and t["watch"] for t in r.values())
    r[0]["stress"]["low"] = 0
    adjust(r)
    assert not r[0]["watch"] and r[1]["watch"]


@pytest.mark.parametrize("m", list(CODES))
def test_minutes(m):
    x = R["minutes"][m]
    assert len(x) == 5
    assert [t["same_old"] for t in x.values()] == [True, True, None, None, None]
    assert all(t["same_close"] == 271 for t in x.values())
    assert all(t["D"]["opens"] == [None] * 5 for t in list(x.values())[:4])
    assert all(p is not None for p in x["2026-12-25"]["D"]["opens"])
    assert sum(t["sina"]["D"] for t in list(x.values())[2:]) == {"H": 48, "S": 14}[m]
    assert not R["summary"][m]["watch"]


def test_calibration():
    for m, val in [("H", 6.70), ("S", 7.17)]:
        assert round(R["summary"][m]["extra"]["noon"], 2) == val
