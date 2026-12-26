"""Replay the fixed signal from the contract file and check execution and statistics."""

import csv
import gzip
import json
import math
from collections import defaultdict
from statistics import mean, quantiles

import numpy as np
import pandas as pd
import pytest

from spread229 import HERE, classify, holm, infer, influence, w

AUDIT = json.loads(gzip.decompress((HERE / "audit.json.gz").read_bytes()))
RESULTS = json.loads((HERE / "results.json").read_text())["tests"]
DAYS = AUDIT["days"]


def test_cutoff_before_signal():
    r = classify(pd.DataFrame({"delta": [-1] * 126 + [1] * 126 + [1, 2, -2]}))
    assert r.lo.iloc[:252].isna().all()
    assert list(r.signal.tail(3)) == [0, 1, -1]
    assert classify(pd.DataFrame({"delta": [-3] * 252 + [-1]})).signal.iloc[-1] == 0


@pytest.mark.parametrize("symbol", ["IF", "IC"])
def test_rebuild(symbol):
    by_day = defaultdict(dict)
    with gzip.open(HERE / "contracts.csv.gz", "rt") as stream:
        for r in csv.DictReader(stream):
            if r["code"].startswith(symbol):
                assert int(r["volume"]) > 0 and float(r["settle"]) > 0
                by_day[r["day"]][r["code"]] = float(r["close"])
    with (w.EXP / "cffex.csv").open() as stream:
        expiry = {r["expiry"].replace("-", "") for r in csv.DictReader(stream)}
    prev = {}
    history = []
    expected = {}
    for day, book in sorted(by_day.items()):
        a, b = sorted(book)[:2]
        if (
            "20150501" <= day <= "20261113"
            and day not in expiry
            and [a, b] == sorted(prev)[:2]
        ):
            diff = (book[b] / book[a] - prev[b] / prev[a]) * 10000
            if day >= "20170101":
                q = quantiles(history[-252:], n=10, method="inclusive")
                expected[day] = -1 if diff < min(0, q[0]) else int(diff > max(0, q[-1]))
            history.append(diff)
        prev = book
    assert expected == {
        r["date"].replace("-", ""): r["signal"]
        for r in AUDIT["products"][symbol]["panel"]
    }


@pytest.mark.parametrize("symbol,code", [("IF", "510300"), ("IC", "510500")])
def test_open_returns(symbol, code):
    days, bars, _ = w.inputs()
    data = bars[code][days.index(DAYS[0]) :]
    for offset, orders in enumerate(AUDIT["products"][symbol]["orders"], 1):
        for i, t in enumerate(orders):
            if t is None:
                continue
            j = i + offset
            if data[j].op / data[j].ref >= 1.095 - 1e-12:
                assert not t["filled"] and t["gross"] == t["net"] == 0
                continue
            assert t["end"] == j + 5 and t["start"] == j
            assert data[j + 5].op > data[j + 5].ref * 0.905
            units = (
                1.14539
                if code == "510500" and DAYS[j] < "2022-08-29" <= DAYS[j + 5]
                else 1.0
            )
            assert t["shares"] == units
            ratio = (
                data[j + 5].op * units + sum(b.cash for b in data[j + 1 : j + 6])
            ) / data[j].op
            assert t["net"] == pytest.approx(ratio * 9992 / 10008 - 1, abs=1e-12)
            assert t["gross"] == pytest.approx(ratio - 1, abs=1e-12)


@pytest.mark.parametrize("key", list(RESULTS))
def test_controls_and_cash(key):
    events = AUDIT["events"][key]
    p = AUDIT["products"][key[:2]]
    panel = {r["i"]: r for r in p["panel"]}
    orders = p["orders"][0]
    keys = list(map(int, events["pairs"]))
    assert keys == [
        i
        for i, r in panel.items()
        if r["signal"] == (-1 if key.endswith("weak") else 1)
    ]
    for label in ["A", "B"]:
        spreads = []
        for raw, g in events["pairs"].items():
            i = int(raw)
            assert len(set(g[label])) == 10
            for j in g[label]:
                assert abs(j - i) >= 7 and not panel[j]["signal"]
                if label == "A":
                    assert abs(j - i) <= 252
                else:
                    assert DAYS[i][:4] != DAYS[j][:4] and DAYS[i][5:7] == DAYS[j][5:7]
            spreads.append(
                orders[i]["net"] - mean(orders[j]["gross"] for j in g[label])
            )
        assert mean(spreads) == pytest.approx(RESULTS[key][label], abs=1e-13)
    balance = 1e6
    end = -1
    executed = 0
    for i, tr in zip(keys, events["account"]["orders"], strict=True):
        t = orders[i]
        qty = 0
        if i + 1 > end and t["filled"] and t["buy"] <= tr["cap"]:
            qty = math.floor(balance / (100 * tr["cap"] * 1.0008)) * 100
            end = t["end"]
            balance += qty * (t["receipts"] * 0.9992 - t["buy"] * 1.0008)
            executed += 1
        assert qty == tr["qty"]
    assert executed == RESULTS[key]["account"]["n"]
    assert balance == pytest.approx(RESULTS[key]["account"]["nav"], abs=1e-6)


def test_repeated_controls():
    score = influence(
        [0, 1],
        np.array([0.5, 1.5]),
        np.array([[2, 3], [2, 4]]),
        np.array([0, 0, 1, 2, 4]),
        5,
    )
    assert score == pytest.approx([-0.25, 0.25, 0.5, 0, -0.5])


def test_circular_blocks():
    scores = np.sin(np.arange(50))
    scores -= scores.mean()
    starts = np.random.default_rng(4).integers(50, size=(99, 3))
    samples = [
        sum([scores[(s + j) % 50] for s in row for j in range(21)][:50])
        for row in starts
    ]
    assert (
        infer(scores, 0.37, starts)["p"] == (1 + sum(s >= 0.37 for s in samples)) / 100
    )


def test_stepdown():
    rules = {k: {"p": p} for k, p in enumerate([0.03, 0.01, 0.011, 0.9])}
    holm(rules)
    assert [r["holm"] for r in rules.values()] == pytest.approx([0.06, 0.04, 0.04, 0.9])
