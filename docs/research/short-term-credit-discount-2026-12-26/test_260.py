"""Replay raw prices independently of the event loop, including overlapping cash orders."""

import csv
import json
from collections import defaultdict

import numpy as np
import pytest

from credit260 import panel, passed
from fetch260 import HERE, read

DATA = read(HERE / "data.json.gz")
S = json.loads((HERE / "results.json").read_text())
CURVES = read(HERE / "curves.json.gz")
with (HERE / "events.csv").open() as f:
    EVENTS = list(csv.DictReader(f))


def test_coverage():
    for k, x in DATA.items():
        assert len(x["market"]) == {"HYG": 4941, "LQD": 6123}[k]
        assert len(x["official"]) == 477 and x["market"].keys() <= x["hist"].keys()
        assert len(x["div"]) == {"HYG": 235, "LQD": 291}[k]
        assert x["div"].keys() <= x["market"].keys()
        assert (
            max(
                abs(x["market"][d][1] / x["hist"][d][0] - 1 - p)
                for d, p in x["official"].items()
            )
            < 1e-7
        )
        assert x["div"]["2012-11-01"] > 0 and "2012-11-01" not in x["yahoo_cash"]


@pytest.mark.parametrize("code", ["HYG", "LQD"])
def test_signal_and_cash(code):
    x = DATA[code]
    days = sorted(x["market"])
    spread = [x["market"][d][1] / x["hist"][d][0] - 1 for d in days]
    expected = defaultdict(list)
    for i in range(240, len(days) - 7):
        hist = sorted(spread[max(i - 252, 0) : i])

        def quantile(v, hist=hist):
            t = (len(hist) - 1) * v
            j = int(t)
            return hist[j] + (t - j) * (hist[j + 1] - hist[j])

        if spread[i] < min(0.0, quantile(0.05)):
            expected["D"].append(i)
            if x["hist"][days[i]][1] < x["hist"][days[i - 1]][1]:
                expected["R"].append(i)
        if spread[i] > max(0.0, quantile(0.95)):
            expected["P"].append(i)
    for k, ids in expected.items():
        g = [r for r in EVENTS if r["code"] == code and r["rule"] == k]
        assert [int(r["i"]) for r in g] == ids
        assert len(g) == S[code + "-" + k]["n"]
        for r, i in zip(g, ids, strict=True):
            assert (r["day"], r["buy"], r["sell"]) == (
                days[i],
                days[i + 2],
                days[i + 6],
            )
            o = x["market"][days[i + 2]][0]
            c = x["market"][days[i + 6]][1]
            div = sum(x["div"].get(d, 0) for d in days[i + 3 : i + 7])
            assert float(r["net"]) == pytest.approx(
                (c * 9995 + div * 10000) / (o * 10005) - 1, abs=1e-12
            )
            for step in (1, 6):
                a, b = days[i], days[i + step]
                cash = sum(x["div"].get(d, 0) for d in days[i + 1 : i + step + 1])
                principal = x["market"][a][1]
                nav = (x["hist"][b][0] + cash - x["hist"][a][0]) / principal
                price = (x["market"][b][1] + cash) / principal - 1
                assert float(r["nav" + str(step)]) == pytest.approx(nav, abs=1e-12)
                assert float(r["gap" + str(step)]) == pytest.approx(
                    price - nav, abs=1e-12
                )


@pytest.mark.parametrize("code", ["HYG", "LQD"])
def test_matches(code):
    df = panel(DATA[code])
    for k in "DRP":
        g = [r for r in EVENTS if r["code"] == code and r["rule"] == k]
        banned = {int(r["i"]) for r in g}
        all_rows = df[df.eligible]
        for y, t in all_rows.groupby("year"):
            controls = t.drop(index=list(banned.intersection(t.index)))
            ranks = t[["vol20", "r5"]].rank().to_numpy()
            for r in [row for row in g if int(row["day"][:4]) == y]:
                i = int(r["i"])
                base = t.index[0]
                d = ((ranks[controls.index - base] - ranks[i - base]) ** 2).sum(axis=1)
                sub = controls.iloc[np.argsort(d, kind="stable")[:20]]
                assert float(r["A"]) == pytest.approx(controls.g.mean())
                assert list(sub.day) == r["matched"].split()
                assert float(r["B"]) == pytest.approx(sub.g.mean())
                assert float(r["diff_B"]) == pytest.approx(
                    float(r["net"]) - sub.g.mean()
                )
                days = sorted(DATA[code]["market"])
                x = DATA[code]
                c = x["market"][days[i + 7]][1]
                o = x["market"][days[i + 3]][0]
                div = sum(x["div"].get(d, 0) for d in days[i + 4 : i + 8])
                assert float(r["delay_B"]) == pytest.approx(
                    (c * 0.9995 + div) / (o * 1.0005) - 1 - sub.delayed.mean()
                )


def test_replay_books():
    for name, stat in S.items():
        code, k = name.split("-")
        x = DATA[code]
        d = sorted(x["market"])
        nav = np.full(len(d), 100000.0)
        end = -1
        gains = []
        for r in [r for r in EVENTS if r["code"] == code and r["rule"] == k]:
            i = int(r["i"]) + 2
            j = i + 4
            if i <= end:
                assert r["status"] == "overlap"
                continue
            end = j
            qty = int(nav[i - 1] / (x["market"][d[i - 1]][1] * 1.05 * 1.0005))
            assert qty == int(r["qty"]) and r["status"] == "filled"
            cost = x["market"][d[i]][0] * 1.0005
            for h in range(i, j + 1):
                div = sum(x["div"].get(day, 0) for day in d[i + 1 : h + 1])
                nav[h] = nav[i - 1] + qty * (
                    x["market"][d[h]][1] * (0.9995 if h == j else 1) + div - cost
                )
            nav[j + 1 :] = nav[j]
            gains.append(nav[j] - nav[i - 1])
        assert len(gains) == stat["account"]["n"]
        assert sum(sorted(gains)[:-5]) == pytest.approx(stat["account"]["drop5"])
        assert np.min(nav / np.maximum.accumulate(nav) - 1) == pytest.approx(
            stat["account"]["mdd"]
        )
        np.testing.assert_allclose(nav[242:], CURVES[name], rtol=1e-11)


def test_statistics():
    running = 0
    for num, (name, s) in enumerate(sorted(S.items(), key=lambda v: v[1]["p"])):
        rows = [x for x in EVENTS if x["code"] + "-" + x["rule"] == name]
        year = np.array([int(r["day"][:4]) for r in rows])
        t = np.array([int(r["i"]) for r in rows])
        weights = np.maximum(0, 1 - np.abs(t[:, None] - t) / 21)
        for tag in "AB":
            x = np.array([float(r["diff_" + tag]) for r in rows])
            z = x - x.mean()
            v = np.array([z[year == y].sum() for y in sorted(set(year))])
            test = s["test" + tag]
            assert test["hac"] == pytest.approx(x.sum() / np.sqrt(z @ weights @ z))
            assert test["cluster"] == pytest.approx(
                x.sum() / np.sqrt((v @ v) * len(v) / (len(v) - 1))
            )
        assert s["p"] == max(s["testA"]["p"], s["testB"]["p"])
        running = max(running, min(1, s["p"] * (6 - num)))
        assert s["holm"] == running
        assert not s["watch"]
    candidate = {
        **S["HYG-D"],
        "testA": {"t": 3},
        "testB": {"t": 3},
        "holm": 0.05,
        "late": 0.0001,
        "account": {"n": 60, "profit": 100, "drop5": 50},
    }
    assert passed(candidate) and not passed({**candidate, "late": 0})


def test_year_randomization():
    from itertools import product

    for name, s in S.items():
        for tag in "AB":
            totals = defaultdict(float)
            for row in EVENTS:
                if row["code"] + "-" + row["rule"] == name:
                    totals[row["day"][:4]] += float(row["diff_" + tag])
            v = np.array(list(totals.values()))
            n = len(v)
            # Enumerate the two halves independently. Count nonpositive
            # subset sums, equivalent to beating the all-plus statistic.
            if n <= 20:
                a, b = np.array_split(v, 2)
                left = np.array(list(product([0, 1], repeat=len(a)))) @ a
                right = np.sort(np.array(list(product([0, 1], repeat=len(b)))) @ b)
                p = np.searchsorted(right, 5e-13 - left, side="right").sum() / 2**n
            else:
                rng = np.random.default_rng(260)
                count = 1
                for size in [10000] * 9 + [9999]:
                    change = (1 - rng.integers(0, 2, size=(size, n))) * v
                    count += (change.sum(axis=1) <= 5e-13).sum()
                p = count / 100000
            assert s["test" + tag]["p"] == p
