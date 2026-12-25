"""Independent unit-based accounting, calendar and combinatorics checks."""

from decimal import Decimal as D
from itertools import permutations
from math import factorial
from statistics import mean

import numpy as np
import pytest

from data202 import HERE, PAIRS, TAPE, read
from exact202 import count
from seollal202 import breakeven, edge, prepare, trade

T = read(TAPE)
R = read(HERE / "results.json")
E = read(HERE / "events.json")
A = read(HERE / "alignment.json")


def test_cash_and_signs():
    q = [str(i) for i in range(7)]
    a = {
        d: {
            "o": 100,
            "c": 100,
            "v": 10,
            "ok": True,
            "cash": 2 if d in ("0", "6") else 0,
        }
        for d in q
    }
    b = {
        d: {
            "o": 101,
            "c": 101,
            "v": 10,
            "ok": True,
            "cash": 5 if d in ("0", "1") else 0,
        }
        for d in q
    }
    t = trade([a, b], q, 0, 0.002)
    assert t["mid"]["div"] == 5 and t["base"]["div"] == 2
    assert t["net"] == pytest.approx(
        (0.998 / 1.002) * (101 * 0.998 + 5) / (101 * 1.002) - 1.02
    )
    f = breakeven(t["base"], t["mid"])
    assert edge(t["base"], t["mid"], f) == pytest.approx(0)
    assert breakeven(t["mid"], t["base"]) < 0


def test_no_trade_in_between():
    r = E["KR"][2]
    assert r["full"] is None and r["ends"] and r["invalid"] == ["2020-01-22"]
    days, pair, _ = prepare(T, "KR")
    j = days.index(r["days"][0])
    pair[1][days[j + 6]]["ok"] = False
    assert trade(pair, days, j, 0.001, endpoints=True) is None


@pytest.mark.parametrize("m", ["US", "KR"])
def test_replay_every_year(m):
    data = T[m]
    b, t = PAIRS[m]

    def bar(k, d):
        return (data[k]["raw"] if m == "KR" else data[k]["yahoo"])[d]

    def div(k, dates):
        return sum(D(str(data[k]["div"].get(d, 0))) for d in dates[1:])

    fee = D("0.001") if m == "KR" else D("0.0005")

    def calc(days, f, pos):
        x, z = days[0], days[-1]

        def px(k, d):
            return D(str(bar(k, d)[pos]))

        units = px(b, x) * (1 - f) / (px(t, x) * (1 + f))
        cash = units * (px(t, z) * (1 - f) + div(t, days))
        shares = cash / (px(b, z) * (1 + f))
        return float((shares * px(b, z) - px(b, z) - div(b, days)) / px(b, x))

    vals = []
    for r in E[m]:
        ds = data["days"]
        d = r["anchor"]
        w = [x for x in ds if x < d][-4:] + [x for x in ds if x >= d][:3]
        assert w == r["days"]
        assert r["ends"]["net"] == pytest.approx(calc(w, fee, 3))
        assert r["ends"]["gross"] == pytest.approx(calc(w, D(0), 3))
        if r["full"] is None:
            continue
        a = r["full"]
        vals.append(a["net"])
        assert all(bar(k, dt)[-1] > 0 for dt in w for k in (b, t))
        assert a["double"] == pytest.approx(calc(w, 2 * fee, 3))
        assert calc(w, D(str(a["fee_limit"])), 3) == pytest.approx(0)
        assert r["next_open"] == pytest.approx(
            calc(w[1:] + [ds[ds.index(w[-1]) + 1]], fee, 0)
        )
        assert all(abs(int(h)) >= 7 for h in a["controls"])
        for key in ["base", "mid"]:
            assert np.prod(np.array(a[key]["segments"]) + 1) == pytest.approx(
                1 + a[key]["gross"]
            )
    assert mean(vals) == pytest.approx(R["stats"][m]["net"]["mean"])


def test_feed_and_splits():
    assert R["audit"]["IVV_fix"]["net"] == 0 and R["audit"]["IVV_fix"]["quarter"] < 0
    assert "2025-01-27" not in T["KR"]["days"]
    for key in PAIRS["KR"]:
        dif = R["audit"]["KR"][key]["differences"]
        assert dif["open"] == dif["close"] == []
    p = T["US"]["IJH"]["yahoo"]
    assert 0.9 < p["2024-02-22"][0] / p["2024-02-21"][3] < 1.1


@pytest.mark.parametrize("n", [3, 4, 6, 7, 8])
def test_count_vs_direct(n):
    grid = np.random.default_rng(n).integers(-2, 5, (n, n)) / 100
    out = count(grid)
    sums = [
        sum(round(100 * grid[i, j]) for i, j in enumerate(c))
        for c in permutations(range(n))
    ]
    assert out["higher"] == sum(x > sums[0] for x in sums)
    assert out["tied"] == sums.count(sums[0])
    assert out["total"] == len(sums)


def test_alignment():
    z = A["paired"]
    for i, r in enumerate(z["rows"]):
        assert r["cn"] == pytest.approx(z["grid"][i][i])
        assert r["us_open"] == max(d for d in T["US"]["days"] if d < r["start"])
        assert r["us_end"] == max(d for d in T["US"]["days"] if d < r["end"])
    exact = read(HERE / "exact.json")
    assert exact["total"] == factorial(13)
    assert exact["tied"] >= 1
    assert abs(z["tail"] - exact["share"]) < 0.002
    assert mean(np.ravel(z["grid"])) == pytest.approx(z["ordinary"])


def test_holm():
    s = R["stats"]
    assert s["US"]["holm"] == pytest.approx(2 * s["US"]["sign"])
    assert s["KR"]["holm"] == s["KR"]["sign"]
    assert all(not r["gate"] for r in s.values())
