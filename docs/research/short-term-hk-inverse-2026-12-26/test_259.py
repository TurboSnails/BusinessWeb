"""Independent reconciliation of entries, amounts, matching and annual inference."""

import gzip
import json
import math
from datetime import date
from statistics import mean, median

import numpy as np
import pytest

from fetch259 import HERE, OLD, START
from inverse259 import passed, pnl, rows, size, valid

ORD = rows(HERE / "orders.csv")
DATA = json.loads(gzip.decompress((HERE / "quotes.json.gz").read_bytes()))
RESULT = json.loads((HERE / "results.json").read_text())
STATS = RESULT["stats"]
DAYS = [x["day"] for x in rows(OLD / "daily.csv")]
E = rows(OLD / "episodes.csv")


def test_scope():
    assert len(ORD) == 79
    for code, n in [("7300", 45), ("7500", 34)]:
        assert [x["buy"] for x in ORD if x["code"] == code] == [
            e["R"] for e in E if e["R"] >= START[code]
        ]
        assert STATS[code]["n"] == n and STATS[code]["missing"] == []
        assert min(DATA[code]["tx"]) == START[code]
        assert {d for d, y in DATA[code]["tx"].items() if y[4] > 0} == {
            d for d in DAYS if d >= START[code]
        }


def test_matches():
    ex = {d for e in E for d in DAYS[DAYS.index(e["P"]) : DAYS.index(e["R"]) + 4]}
    track = {
        x["day"]: float(x["close"]) / float(x["open"]) - 1
        for x in rows(OLD / "daily.csv")
    }
    for r in ORD:
        code = r["code"]
        q = DATA[code]["tx"]
        d = r["buy"]
        pool = [
            p[1] / p[0] - 1
            for day, p in q.items()
            if day not in ex
            and p[4] > 0
            and day[:4] == d[:4]
            and date.fromisoformat(day).weekday() == date.fromisoformat(d).weekday()
        ]
        assert len(pool) == int(r["controls"])
        o, c = q[d][:2]
        net = c * 999 / (o * 1001) - 1
        assert float(r["diff"]) == pytest.approx(net - mean(pool))
        assert float(r["double"]) == pytest.approx(c * 998 / (o * 1002) - 1)
        assert float(r["extra"]) == pytest.approx(
            (c - 0.01) * 999 / ((o + 0.01) * 1001) - 1
        )
        m = -1 if code == "7300" else -2
        h = DATA["HSI"]["tx"][d]
        assert float(r["tracker_inverse"]) == pytest.approx(m * track[d])
        assert float(r["tracking"]) == pytest.approx(c / o - 1 - m * (h[1] / h[0] - 1))


def test_sizes():
    bar = [3, 4, 4, 3, 2_000_000]
    assert size(100000, 1, [None] * 11 + [bar] * 9)[0] == 0
    assert size(100000, 1, [bar] * 19 + [None])[0] == 0
    assert size(100000, 1, [bar] * 20)[0] == 2000
    assert size(441, 1, [bar] * 20)[0] == 0
    assert size(450, 1, [bar] * 20)[0] == 100
    assert pnl(0, 1, 2) == 0
    assert pnl(100, 1, 2) == 80
    assert not valid([3, 4, 4, 3.1, 100]) and not valid(None)


@pytest.mark.parametrize("code,mult", [("7300", 1), ("7500", 2)])
def test_account(code, mult):
    q = DATA[code]["tx"]
    money = peak = 100000
    dd = stress = 0
    profits = [[], [], []]
    for r in ORD:
        if r["code"] != code:
            continue
        d = r["buy"]
        i = DAYS.index(d)
        assert float(r["prior"]) == pytest.approx(money)
        volumes = [q.get(t, [0] * 5)[4] for t in DAYS[i - 20 : i]]
        limit = q[DAYS[i - 1]][1] * 1.1
        assert float(r["limit"]) == pytest.approx(limit)
        qty = int(r["qty"])

        def can_afford(n, volumes=volumes, limit=limit, money=money):
            return (
                n <= median(volumes) / 1000
                and n * limit + max(10, n * limit / 1000) <= money / mult
            )

        assert (
            qty > 0 and qty % 100 == 0 and can_afford(qty) and not can_afford(qty + 100)
        )
        o, c, _, low, _ = q[d]
        assert o <= limit

        def cashflow(buy, sell, rate, qty=qty):
            return (
                qty * sell
                - max(10, qty * sell * rate)
                - (qty * buy + max(10, qty * buy * rate))
            )

        for j, (cost, spread) in enumerate([(0.001, 0), (0.002, 0), (0.001, 0.01)]):
            profits[j].append(cashflow(o + spread, c - spread, cost))
        stress = min(stress, (money + cashflow(o, low, 0.001)) / peak - 1)
        money += profits[0][-1]
        peak = max(peak, money)
        dd = min(dd, money / peak - 1)
        assert money == pytest.approx(float(r["nav"]))
    a = STATS[code]["account"]
    for key, v in zip(
        ["profit", "double_profit", "extra_profit"], profits, strict=True
    ):
        assert sum(v) == pytest.approx(a[key])
    assert a["drop3"] == pytest.approx(sum(sorted(profits[0])[:-3]))
    assert a["mdd"] == pytest.approx(dd)
    assert a["low_dd"] == pytest.approx(stress)
    assert a["cagr"] == pytest.approx(
        (money / 100000)
        ** (
            365.25
            / (date.fromisoformat(DAYS[-1]) - date.fromisoformat(START[code])).days
        )
        - 1
    )


def test_cluster_and_holm():
    prev = 0
    for i, (k, a) in enumerate(sorted(STATS.items(), key=lambda x: x[1]["p"])):
        g = [x for x in ORD if x["code"] == k]
        y = np.array([int(x["buy"][:4]) for x in g])
        r = np.array([float(x["diff"]) for x in g])
        n = len(set(y))
        z = np.bincount(y - min(y), weights=r)
        u = np.bincount(y - min(y), weights=r - r.mean())
        assert np.linalg.norm(u) * math.sqrt(n / (n - 1)) / len(r) * a[
            "t"
        ] == pytest.approx(r.mean())
        signs = 2 * ((np.arange(2**n)[:, None] >> np.arange(n)) & 1) - 1
        p = np.mean(signs @ z >= r.sum() - 1e-12)
        prev = max(prev, min(1, p * (2 - i)))
        assert (a["p"], a["holm"]) == (p, prev)
        assert a["drop3"] == pytest.approx(mean(sorted(r)[:-3]))
        assert not a["watch"]
    good = {**STATS["7500"], "t": 3, "holm": 0.05}
    assert passed(good) and not passed({**good, "missing": ["2023-10-09"]})


def test_shared():
    for k in STATS:
        subset = [r for r in ORD if r["code"] == k and r["buy"] >= START["7500"]]
        assert len(subset) == RESULT["common_n"] == 34
        assert mean(float(r["net"]) for r in subset) / (
            1 if k == "7300" else 2
        ) == pytest.approx(RESULT["common"][k])
        common = [r for r in ORD if r["code"] == k and r["sina_net"] and r["yh_net"]]
        assert len(common) == STATS[k]["common_sources"]
        for name in ["net", "sina_net", "yh_net"]:
            assert mean(float(r[name]) for r in common) == pytest.approx(
                STATS[k]["mean_sources"][name]
            )


def test_edge_records():
    edge = rows(HERE / "edges.csv")
    bars = rows(HERE / "bars.csv")
    assert len(edge) == 20
    for r in edge:
        z = [x for x in bars if all(x[k] == r[k] for k in ["code", "interval", "day"])]
        a, b = min(z, key=lambda x: x["time"]), max(z, key=lambda x: x["time"])
        assert (min(int(a["volume"] or 0), int(b["volume"] or 0)) >= int(r["qty"])) == (
            r["reported_volume_covers"] == "True"
        )
        ref = next(x for x in ORD if x["code"] == r["code"] and x["buy"] == r["day"])
        assert (
            abs(float(a["open"]) - float(ref["open"])) < 0.0005
            and abs(float(b["close"]) - float(ref["close"])) < 0.0005
        ) == (r["prices_agree"] == "True")
