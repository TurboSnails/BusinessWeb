from math import floor

import pandas as pd
import pytest

from calibrate199 import validate
from fetch199 import AUDIT, HERE, read
from replay199 import check, labels, simulate


def test_session():
    assert labels(60) == ["10:30", "11:30", "14:00", "15:00"]
    assert labels(5)[23:25] == ["11:30", "13:05"]
    assert len(labels(5)) == 48


def test_calibration():
    got = validate()
    assert len(got) == 16 and all(got.values())
    c = pd.read_csv(HERE / "coverage.csv")
    assert (c.daily_volume - c.qq_volume).abs().max() == 5
    assert c.verified.all() and not c.outside.any()
    assert (c.daily_open == c.qq_open).all() and (c.daily_close == c.qq_close).all()


def test_variants():
    rows = [[tag, 100, 101, 98, 99, 20] for tag in labels(60)]
    flags = {("113710", "60"): True, ("111026", "60"): True}

    def result(data, close=100.0, units=flags):
        return check(data, 60, "113710", "2026-10-23", (close, 99.0, 800), {}, units)[0]

    assert result(rows)["full"]
    assert result(rows, 100.001)["status"] == "ok"
    assert result(rows, 100.002)["status"] == "price"
    assert result(rows[1:])["status"] == "absent"
    assert result(rows + [rows[1]])["status"] == "duplicate"
    assert not result(rows, units={})["first_volume"]
    assert result(rows + [["16:00", 90, 90, 90, 90, 0]])["close_1500"] == 99
    assert not result(rows[:2])["verified"]


def test_bounds_and_exit():
    ds = ["d" + str(i) for i in range(30)]
    r = {
        "entry": ds[1],
        "end": ds[11],
        "buy": 99.0,
        "sell": 101.0,
        "marks": [100.0] * 10,
        "cap": 105.0,
    }
    q = {d: (100.0, 100.0, 30) for d in ds}

    def scenario(case, x=105.0, y=101.0, low=100.0):
        return simulate(
            r,
            [[None, 99.0, 106.0, 96.0], [None, x]],
            [[None, 101.0, 106.0, low], [None, y]],
            ds,
            q,
            case,
            0.0015,
        )

    assert scenario("both")["buy"] == 105.0
    assert scenario("both", 105.001) is None
    assert scenario("sell", 106.0)["buy"] == 99.0
    post = scenario("both", 105.0, 80.0)
    assert post["end"] == ds[12] and len(post["marks"]) == 11
    assert scenario("adverse", low=100.0)["net"] < 0
    assert scenario("adverse", low=106.0) is None
    q[ds[0]] = (80.0, 80.0, 100.0)
    assert scenario("both", 96.0) is None
    assert scenario("both", 95.999)["buy"] == 95.999


def test_new_prices():
    q = read(HERE / "bars.json.gz")
    a = pd.read_csv(HERE / "trades.csv", dtype={"code": str})
    for t in a[a.used].itertuples():
        day = q[str(t.minutes)][t.code]["days"]
        b = day[t.entry][1][1]
        s = day[t.end][1][1]
        assert b == t.next_buy and s == t.next_sell
        assert t.both_filled == (b <= t.cap)
        for fee, net in [(0.0015, t.both15), (0.003, t.both30)]:
            assert net == pytest.approx(
                (1 - fee) * s / ((1 + fee) * b) - 1 if b <= t.cap else 0
            )
        assert t.adverse15 <= t.base15 + 1e-12


def test_overlap():
    stats = read(HERE / "results.json")
    for m in ("60", "30", "15", "5"):
        for x in stats[m]["grid"].values():
            assert x["n"] == x["same"]
        assert stats[m]["samples"]["all"] == stats[m]["samples"]["complete"]
    tab = read(HERE / "overlap.json")
    for m, row in tab.items():
        assert len({z["n"] for z in row.values()}) == 1
        assert len({z["base"] for z in row.values()}) == 1
        assert row[m]["avg"] == pytest.approx(
            stats[m]["samples"]["all"]["average"]["both15"]
        )
    assert (
        tab["15"]["30"]["missed"] == tab["15"]["15"]["missed"] == ["110101", "113697"]
    )


def test_aggregate():
    stats = read(HERE / "results.json")
    table = pd.read_csv(HERE / "trades.csv")
    orig = read(AUDIT / "book.json.gz")["later"]["15"]
    assert set(table[~table.used].code) == {123237, 127105}
    for m in [60, 30, 15, 5]:
        a = table[(table.minutes == m) & (table.used)]
        sample = stats[str(m)]["samples"]["all"]
        assert sample["diff"] == pytest.approx(
            (a.both15 - a.base15).groupby(a.date).mean().mean()
        )
        assert sample["profit"]["both15"] == pytest.approx(a.both15_pnl.sum())
        assert (a.both15_pnl - a.base15_pnl).sum() == pytest.approx(
            sum(sample[c] for c in ["matched_buy", "matched_sell", "missed"])
        )
    assert stats["60"]["original_profit"] == pytest.approx(orig["summary"]["profit"])


def test_replay_accounts():
    trades = pd.read_csv(HERE / "trades.csv", dtype={"code": str})
    rows = trades[(trades.minutes == 60) & trades.used].set_index("code")
    for bps, books in read(HERE / "books.json.gz").items():
        fee = int(bps) / 10000
        for case, book in books.items():
            assert {r["code"] for r in book["orders"]} == set(
                rows[rows[case + "_filled"] == True].index
            )
            daily = {}
            for order in book["orders"]:
                r = rows.loc[order["code"]]
                qty = 10 * floor(10000 / (r.cap * (1 + fee)))
                assert order["qty"] == qty
                u, v = (
                    (r.open_buy, r.open_sell)
                    if case == "base"
                    else (r.next_buy, r.next_sell)
                )
                daily[r.entry] = daily.get(r.entry, 0) - u * (1 + fee) * qty
                daily[r.end] = daily.get(r.end, 0) + v * (1 - fee) * qty
            funds = 1e6
            for d, c, m, nav in book["path"]:
                funds += daily.get(d, 0)
                assert abs(c - funds) < 1e-6 and nav == pytest.approx(c + m)
            assert m == 0 and funds - 1e6 == pytest.approx(book["summary"]["profit"])
