import math
from statistics import mean

import numpy as np
import pytest

from fetch214 import HERE, needed, read
from intraday214 import check, grid, impact
from match214 import DAY, EVENTS, A, D, F, I, Q, components, eligible, net
from summarize214 import STARTS, N, blocks

ROWS = read(HERE / "matched.json.gz")


def test_calendar():
    assert len(ROWS) == 447
    for z in ROWS:
        i = I[z["entry"]]
        k = z["code"]
        p = z["peer"]
        assert D[i + 1] == z["ex"]
        assert z["notice"] == A[k, z["ex"]]["notice"] < z["entry"]
        for g in ("single", "pair"):
            r = z[g]
            u = r["ordinary"]
            assert (len(u) >= 6) == ("diff" in r)
            assert u == sorted(set(u), reverse=True) and len(u) <= 12
            for a in u:
                j = I[a]
                assert 0 < i - j <= 126 and D[j + 1] < z["notice"]
                assert DAY[j + 1].weekday() == DAY[i + 1].weekday()
                assert DAY[j + 1] - DAY[j] == DAY[i + 1] - DAY[i]
                for code in [k, p] if g == "pair" else [k]:
                    assert (
                        eligible(code, j)
                        and (code, a) not in A
                        and (code, D[j + 1]) not in A
                    )
                    assert all(
                        not D[j - 20] <= d <= D[j + 1] for d, *_ in F[code]["splits"]
                    )


def test_independent_effect():
    def calc(k, a, d):
        s = Q[k]["bars"][d][0]
        b = Q[k]["bars"][a][0]
        return (s * 0.9992 + A.get((k, d), {}).get("cash", 0)) / (1.0008 * b) - 1

    for z, e in zip(ROWS, EVENTS, strict=True):
        k, a, d, p = z["code"], z["entry"], z["ex"], z["peer"]
        assert calc(k, a, d) == pytest.approx(e["trades"]["open"]["net"])
        for g in ("pair", "single"):
            if "diff" not in z[g]:
                continue

            def measure(t, code=k, peer=p, paired=g == "pair"):
                u = D[I[t] + 1]
                return calc(code, t, u) - (calc(peer, t, u) if paired else 0)

            r = z[g]["diff"]
            assert measure(a) - mean(
                measure(t) for t in z[g]["ordinary"]
            ) == pytest.approx(r["net"])
            assert r["net"] == pytest.approx(r["holding"] + r["night"] + r["fees"])
            assert r["night"] == pytest.approx(r["closing"] + r["sell"])


def test_where_dividend_is_counted():
    z = ROWS[0]
    a = z["entry"]
    d = z["ex"]
    k = z["code"]
    x = components(k, a, d)
    b = Q[k]["bars"][a][0]
    s = Q[k]["bars"][d][0]
    assert x["gross"] + 1 - s / b == pytest.approx(A[k, d]["cash"] / b)
    assert x["net"] + 1 == pytest.approx((s * 0.9992 + A[k, d]["cash"]) / (b * 1.0008))


def test_grid_and_mismatch():
    for m in (5, 30, 60):
        assert (
            len(grid(m)) == 240 // m
            and grid(m)[-1] == "15:00"
            and "12:00" not in grid(m)
        )
    b = [[t, 1, 1, 1, 1, 10000] for t in grid(60)]
    assert check(b, [1, 1, 1, 1, 400, 0], 60)["issues"] == []
    assert "grid" in check(b[:-1], [1, 1, 1, 1, 400, 0], 60)["issues"]
    assert "open" in check(b, [1.1, 1, 1, 1, 400, 0], 60)["issues"]
    assert "volume" in check(b, [1, 1, 1, 1, 40, 0], 60)["issues"]
    assert "first" in check(b[1:], [1, 1, 1, 1, 300, 0], 60)["issues"]
    assert check([], [1] * 6, 30)["issues"] == ["absent"]


def test_rounded_fee_and_size():
    a, b = ["09:35", 1, 1.03, 0.99, 1.01, 2000], ["09:35", 1, 1.02, 0.99, 0.99, 2400]
    t = {"end": "X", "qty": 100, "net": net(1, 1, 0), "gross": 0, "sell": 1, "buy": 1}
    r = impact("mock", t, "A", "X", a, b)
    assert r["limit"] and r["later"] == pytest.approx(
        0.99 * 0.9992 / (1.01 * 1.0008) - 1
    )
    a[-1] -= 1
    assert not impact("mock", t, "A", "X", a, b)["limit"]


def test_circular_bootstrap():
    v = np.arange(N)
    x = blocks(v)
    for i in [0, 500, 9998]:
        rows = np.concatenate([(j + np.arange(21)) % N for j in STARTS[i]])[:N]
        assert x[i] == v[rows].sum()


def test_daily_reconstruction():
    data = read(HERE / "intraday.json.gz")
    assert len(needed()) == len(data)
    for key, dates in needed().items():
        bars = data["{}-{}".format(*key)]["bars"]
        assert set(bars) == dates
        assert max(dates) <= "2026-11-27"


@pytest.mark.parametrize("m", ["60", "30", "5"])
def test_segments(m):
    data = read(HERE / "diagnostic.json.gz")["details"][m]
    summary = read(HERE / "results.json")[m]
    assert len(data) == summary["n"]
    good = [r for r in data if not r["self"]["flags"]]
    assert len(good) == summary["strict"]["n"]
    for r in good:
        v = r["self"]
        assert v["worst"] <= v["later"] <= v["best"]
        assert v["worst"] - 1e-12 <= v["opening"] <= v["best"] + 1e-12
        assert math.isclose(
            v["buy"] + v["sell"], v["later"] - v["opening"], abs_tol=1e-12
        )
    for field in ("opening", "later", "sell", "buy"):
        daily = {}
        for r in good:
            daily.setdefault(r["entry"], []).append(r["self"][field])
        assert mean(map(mean, daily.values())) == pytest.approx(
            summary["strict"]["mean"][field]
        )


def test_same_orders():
    common = read(HERE / "common.json")
    data = read(HERE / "diagnostic.json.gz")["details"]
    for mode in ("loose", "strict"):
        panel = common[mode]
        sets = []
        for m, records in data.items():
            sets.append(
                {
                    (e["code"], e["entry"])
                    for e in records
                    if "later" in e["self"]
                    and (mode == "loose" or not e["self"]["flags"])
                }
            )
        assert set.intersection(*sets) == {
            (r["code"], r["entry"]) for r in panel["rows"]
        }
        for r in panel["rows"]:
            for m in data:
                assert r["open"] + r["buy_" + m] + r["sell_" + m] == pytest.approx(
                    r["both_" + m]
                )
