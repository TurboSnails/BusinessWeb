"""Independently reconstruct events, reinvestment, matched controls and inference."""

import csv
import itertools
import json
import math
from datetime import date
from statistics import mean

import numpy as np
import pytest

from study257 import HERE, gross, hk, keep


def load(name):
    with (HERE / name).open() as f:
        return list(csv.DictReader(f))


m = load("daily.csv")
ds = [x["day"] for x in m]
o = np.array([float(x["open"]) for x in m])
c = np.array([float(x["close"]) for x in m])
div = np.array([float(x["div"]) for x in m])
adj = np.cumprod(1 + div / c)
episodes = load("episodes.csv")
orders = load("orders.csv")
summary = json.loads((HERE / "results.json").read_text())["stats"]


def test_calendar_from_transactions():
    for code in ["002", "004"]:
        actual = {
            r["TRADE_DATE"][:10]
            for r in hk.load("em-south-deal-" + code + ".json")
            if r["DEAL_AMT"]
            and r["DEAL_AMT"] > 0
            and "2017" <= r["TRADE_DATE"][:10] <= hk.END
        }
        assert actual == {x["day"] for x in m if not x["holiday"]}
    groups = [
        list(v) for b, v in itertools.groupby(ds, key=lambda x: x not in actual) if b
    ]
    assert len(ds) == 2438 and len(groups) == 46 and sum(map(len, groups)) == 163
    assert [ds[int(x["f"]) : int(x["r"])] for x in episodes] == groups
    assert all(
        ds.index(x["P"]) + 1 == ds.index(x["F"])
        and ds.index(x["R"]) == ds.index(x["L"]) + 1
        for x in episodes
    )


def test_changes():
    assert sum(x["status"] == "superseded" for x in load("calendar.csv")) == 5
    for d in [
        "2023-04-27",
        "2023-04-28",
        "2023-06-20",
        "2023-06-21",
        "2023-09-27",
        "2023-09-28",
    ]:
        assert not m[ds.index(d)]["holiday"]
    assert next(e for e in episodes if e["F"] == "2020-01-22")["R"] == "2020-02-03"
    assert next(e for e in episodes if e["F"] == "2021-12-29")["L"] == "2022-01-03"


def test_ex_dates():
    assert sum(div > 0) == 20
    assert {x["day"]: float(x["div"]) for x in m if float(x["div"])} == {
        "2017-04-27": 0.15,
        **hk.OFFICIAL,
    }
    tiny = [{"open": 10, "close": 10, "div": 1}, {"open": 10, "close": 9, "div": 1}]
    assert gross(tiny, 0, 1, "open") == pytest.approx(0)
    assert gross(tiny, 1, 1, "open") == pytest.approx(-0.1)


def test_windows_and_controls():
    year = np.array([d[:4] for d in ds])
    week = np.array([date.fromisoformat(d).weekday() for d in ds])
    free = np.ones(len(ds), dtype=bool)
    for e in episodes:
        free[ds.index(e["P"]) : ds.index(e["R"]) + 4] = False
    assert np.array_equal(free, [x["blocked"] == "False" for x in m])
    for r in orders:
        e = next(x for x in episodes if x["R"] == r["R"])
        i, j = ds.index(r["buy"]), ds.index(r["sell"])
        a, b = ds.index(e["F"]), ds.index(e["R"])
        assert (i, j, r["side"]) == {
            "A": (a, b - 1, "open"),
            "B": (b - 1, b, "close"),
            "C": (b, b, "open"),
            "D": (b, b + 3, "close"),
            "E": (a - 1, b, "close"),
        }[r["rule"]]
        n = j - i
        valid = np.flatnonzero(
            np.convolve(free.astype(int), np.ones(n + 1), mode="valid") == n + 1
        )
        px = o if r["side"] == "open" else c
        for lag in [0, 1]:
            buy = i + lag
            pool = valid[year[valid] == year[buy]]
            g = c[pool + n] * adj[pool + n] / (px[pool] * adj[pool]) - 1
            raw = c[buy + n] * adj[buy + n] / (px[buy] * adj[buy]) - 1
            val = (1 + raw) * 999 / 1001 - 1
            primary = g[week[pool] == week[buy]]
            key = "lag_" if lag else ""
            assert ds[buy] == r[key + "buy"] and ds[buy + n] == r[key + "sell"]
            assert float(r[key + "net"]) == pytest.approx(val, abs=1e-12)
            assert float(r[key + "diff"]) == pytest.approx(
                val - primary.mean(), abs=1e-12
            )
            if not lag:
                assert len(primary) == int(r["n_match"]) >= 30
                assert float(r["diff_year"]) == pytest.approx(val - g.mean(), abs=1e-12)
                assert float(r["diff_double"]) == pytest.approx(
                    (1 + raw) * 998 / 1002 - 1 - primary.mean(), abs=1e-12
                )


def test_account_paths():
    for k, s in summary.items():
        end = -1
        v = np.ones(len(ds))
        cash = 1.0
        skip = 0
        for r in orders:
            if r["rule"] != k:
                continue
            i, j = ds.index(r["buy"]), ds.index(r["sell"])
            if i <= end:
                skip += 1
                continue
            end = j
            v[i : j + 1] = (
                cash
                * (c[i : j + 1] * adj[i : j + 1])
                / ((o if r["side"] == "open" else c)[i] * adj[i] * 1.001)
            )
            cash *= 1 + float(r["net"])
            v[j:] = cash
        assert skip == s["account"]["skipped"] == int(k == "E")
        np.testing.assert_allclose(v, [float(x[k]) for x in m], rtol=1e-12)
        assert s["account"]["mdd"] == pytest.approx(
            min(v / np.maximum.accumulate(v) - 1)
        )
        assert s["account"]["cagr"] == pytest.approx(
            v[-1]
            ** (365.25 / (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days)
            - 1
        )


def test_year_inference():
    prev = 0
    for rank, (k, s) in enumerate(sorted(summary.items(), key=lambda t: t[1]["p"])):
        x = [r for r in orders if r["rule"] == k]
        a = np.array([float(r["diff"]) for r in x])
        y = np.array([int(r["buy"][:4]) for r in x])
        z = np.array([a[y == t].sum() for t in range(2017, 2027)])
        signs = np.where((np.arange(1024)[:, None] >> np.arange(10)) & 1, 1, -1)
        p = np.mean(signs @ z >= a.sum() - 1e-12)
        prev = max(prev, min(1.0, p * (5 - rank)))
        assert (s["p"], s["holm"]) == (p, prev)
        se = (
            np.linalg.norm(z - a.mean() * np.bincount(y - 2017))
            * math.sqrt(10 / 9)
            / 46
        )
        assert a.mean() / se == pytest.approx(s["t"])
        assert s["drop3"] == pytest.approx(mean(sorted(a)[:-3]))
        assert not s["watch"]
    assert summary["A"]["holm"] < 0.05 and summary["A"]["t"] < 3
    assert keep({**summary["A"], "t": 3.0})


def test_quotes():
    tx = [r for r in load("quote_differences.csv") if r["provider"] == "Tencent"]
    assert len(tx) == 2 and all(
        r["field"] == "open" and r["endpoint"] == "False" for r in tx
    )
    assert sum(r["endpoint"] == "True" for r in load("quote_differences.csv")) == 5


def test_flows():
    rows = {}
    for code in ["002", "004"]:
        for r in hk.load("em-south-deal-" + code + ".json"):
            if r["TRADE_DATE"][:10] < "2016-12-05" or not r["DEAL_AMT"]:
                continue
            rows.setdefault(r["TRADE_DATE"][:10], []).append(
                [r["BUY_AMT"], r["SELL_AMT"]]
            )
    days = sorted(rows)
    buy, sell = np.array([np.sum(rows[d], axis=0) for d in days]).T
    amount = buy + sell
    ratio = (buy - sell) / amount
    for x in episodes:
        i = days.index(x["R"])
        assert float(x["activity"]) == pytest.approx(
            amount[i] / np.mean(amount[i - 20 : i])
        )
        assert float(x["imbalance_change"]) == pytest.approx(
            ratio[i] - np.mean(ratio[i - 20 : i])
        )
