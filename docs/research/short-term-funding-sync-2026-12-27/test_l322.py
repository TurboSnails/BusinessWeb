"""Independent replay from compressed seconds without using the execution loop."""

import csv
import gzip
import io
import json
from collections import defaultdict
from pathlib import Path

import pandas as pd
import pytest
from compare322 import rebuild
from run322 import charge, fills

ROOT = Path(__file__).parent


def read(name):
    with gzip.open(ROOT / name, "rt") as f:
        yield from csv.DictReader(f)


def test_direction_and_size():
    ticks = pd.DataFrame(
        {
            "buyAtoms": [9999999, 10000000, 0],
            "sellAtoms": [0, 0, 50000000],
            "buyQuote": [19999.998, 20000, 0],
            "sellQuote": [0, 0, 100000],
        }
    )
    opposite = ticks.rename(
        columns={
            "buyAtoms": "sellAtoms",
            "sellAtoms": "buyAtoms",
            "buyQuote": "sellQuote",
            "sellQuote": "buyQuote",
        }
    )
    m = {"BTC-d-s": ticks, "BTC-d-p": opposite}
    assert fills("BTC", "d", "active", 10, True, m, {}) == [(1, 1, 200000, 200000)]
    assert fills("BTC", "d", "active", 3, False, m, {}) == [(2, 3, 200000, 200000)]
    assert fills("BTC", "d", "active", 3, True, dict(m, **{"BTC-d-p": ticks}), {}) == []


def test_no_tail_assumption():
    ticks = pd.DataFrame(
        {
            "buyAtoms": [100000000, 100000000],
            "sellAtoms": [100000000, 100000000],
            "buyQuote": [11000] * 2,
            "sellQuote": [11000] * 2,
        }
    )
    m = {"ETH-d-s": ticks, "ETH-d-p": ticks}
    assert fills("ETH", "d", "ticket", 13, False, m, {}) == [(0, 10, 11000, 11000)]
    assert fills("ETH", "d", "active", 13, False, m, {})[-1][1] == 3


def test_charge():
    assert charge([(0, 2), (80, 1)], [(0, 1), (80, 2)], 10000, 4) == pytest.approx(
        2500
        * (2 * (1.04 ** (10 / 365.25) - 1) + 1.04 ** ((10 + 80 / 86400) / 365.25) - 1)
    )


@pytest.fixture(scope="module", params=["", "raw-"])
def prefix(request):
    return request.param


@pytest.fixture(scope="module")
def data(prefix):
    return json.loads((ROOT / (prefix + "results.json")).read_text())


def test_sources(data, prefix):
    if prefix:
        raw = json.loads((ROOT / "trades.json").read_text())
        counts, source = raw["counts"], raw["sources"]
    else:
        counts = json.loads((ROOT / "counts.json").read_text())
        source = json.loads((ROOT / "sources.json").read_text())
    assert {r["key"]: r["sha256"] for r in counts} == {
        k: v["sha256"] for k, v in source.items()
    }
    assert len(source) == len(data["checks"]) == 248
    assert len(data["orders"]) == 310
    assert all(v["inWindow"] > 0 and v["timeBackwards"] == 0 for v in counts)


def independent(tape, c, d, mode, enter, cap, units):
    # Index both legs independently by time. Select the correct initiating side.
    q = defaultdict(lambda: [0, 0, 0, 0])
    for j, leg in enumerate("sp"):
        for sec, b, bq, s, sq in tape[c + "-" + d + "-" + leg]:
            if mode == "bar":
                sec -= sec % 300
            if mode in ("active", "ticket"):
                amount, val = (b, bq) if enter == (j == 0) else (s, sq)
            else:
                amount, val = b + s, bq + sq
            q[sec][2 * j] += amount
            q[sec][2 * j + 1] += val
    out = []
    for sec, (s, sq, p, pq) in sorted(q.items()):
        n = min(min(s, p) * units // 10**10, cap)
        if not n:
            continue
        a, b = sq / s * 1e8, pq / p * 1e8
        if mode == "ticket" and min(a, b) * n < 100 * units - 1e-7:
            continue
        out.append((sec, n, a, b))
        cap -= n
        if not cap:
            break
    return out


@pytest.fixture(scope="module")
def tape(prefix):
    rows = defaultdict(list)
    for r in (
        csv.DictReader(io.TextIOWrapper(rebuild()))
        if prefix
        else read("seconds.csv.gz")
    ):
        rows[r["key"]].append(
            (
                int(r["second"]),
                int(r["buyAtoms"]),
                float(r["buyQuote"]),
                int(r["sellAtoms"]),
                float(r["sellQuote"]),
            )
        )
    return rows


@pytest.mark.parametrize("coin", ["BTC", "ETH", "BCH", "XRP"])
def test_cashflow(data, tape, coin):
    prior = "funding" if coin in ["BTC", "ETH"] else "funding-risk"
    original = {
        r["date"]: r
        for r in read("../short-term-" + prior + "-2026-12-27/orders.csv.gz")
        if r["mode"] == "normal"
        and (r.get("rule") == coin + "10" or r.get("coin") == coin)
        and r["date"] >= "2023"
    }
    unit = 1 if coin == "XRP" else 1000
    for row in data["orders"]:
        if row["coin"] != coin:
            continue
        d = row["date"]
        r = original[d]
        mode = row["mode"]
        if mode == "ideal":
            assert row["net"] == pytest.approx(float(r["pnl"]), abs=1e-7)
            continue
        plan = round(float(r["quantity"]) * unit)
        entry = independent(tape, coin, d, mode, True, plan, unit)
        amount = sum(o[1] for o in entry)
        assert row["size"] == amount / unit
        exits = independent(tape, coin, r["exit"], mode, False, amount, unit)
        assert row["unclosed"] == (amount - sum(o[1] for o in exits)) / unit
        if row["unclosed"]:
            assert row["net"] is None and row["after"] is None
            continue
        assert row["closeLast"] == (exits[-1][0] if exits else None)
        a = sum(n * (p * 0.99935 - s * 1.00115) for _, n, s, p in entry) / unit
        b = sum(n * (s * 0.99885 - p * 1.00065) for _, n, s, p in exits) / unit
        gross = a + b + float(r["funding"]) * amount / plan
        assert row["net"] == pytest.approx(gross, abs=1e-7)

        # Expand both sides into ordered lot timestamps for independent FIFO cost.
        def expand(legs):
            return [t for t, n, *_ in legs for _ in range(n)]

        cost = (
            sum(
                1.04 ** ((864000 + y - x) / 31557600) - 1
                for x, y in zip(expand(entry), expand(exits), strict=True)
            )
            * float(r["initial"])
            / plan
        )
        assert row["after"] == pytest.approx(gross - cost, abs=1e-7)
    for mode, summary in data["summary"][coin].items():
        rows = [r for r in data["orders"] if r["coin"] == coin and r["mode"] == mode]
        assert summary["n"] == len(rows) == len(original)
        if summary["unclosed"]:
            assert summary["after"] is None
        else:
            assert summary["dropBest"] == pytest.approx(
                sum(sorted(r["after"] for r in rows)[:-1])
            )


def test_minutes_and_trade_counts():
    import numpy as np

    raw = pd.read_csv(rebuild())
    candles = pd.read_csv(ROOT / "minutes.csv.gz")
    assert len(candles) == 15500 and candles.key.nunique() == 248
    tape = raw.groupby(["key", raw.second // 60])[
        ["buyAtoms", "sellAtoms", "buyQuote", "sellQuote"]
    ].sum()
    bars = candles.set_index(["key", "minute"])
    assert bars.index.is_unique and tape.index.difference(bars.index).empty
    tape = tape.reindex(bars.index, fill_value=0)
    for a, b, tol in [
        (tape.buyAtoms / 1e8, bars.buy, 1e-8),
        ((tape.buyAtoms + tape.sellAtoms) / 1e8, bars.qty, 1e-8),
        (tape.buyQuote, bars.buyQuote, 1e-6),
        (tape.buyQuote + tape.sellQuote, bars.quote, 1e-6),
    ]:
        np.testing.assert_allclose(a, b, rtol=0, atol=tol)
    counts = json.loads((ROOT / "trades.json").read_text())["counts"]
    assert candles.groupby("key")["count"].sum().to_dict() == {
        r["key"]: r["inWindow"] for r in counts
    }
