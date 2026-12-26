import gzip
import json
from itertools import product

import numpy as np
import pandas as pd
import pytest

from rebalance221 import HERE, calendar, pick
from source221 import checked
from stats221 import holm, sign_test, table


def read(name):
    return json.loads((HERE / name).read_text())


def test_notice_sets():
    notices = read("notices.json")
    assert len(notices) == len({r["id"] for r in notices}) == 27
    assert (
        len({(r["announced"][:4], r["announced"][5:7] < "07") for r in notices}) == 27
    )
    for k, n, batch, late in [("300", 593, 27, 3), ("500", 800, 16, 8)]:
        records = [a["indices"][k] for a in notices if k in a["indices"]]
        assert sum(len(r["I"]) for r in records) == n and len(records) == batch
        assert sum(r["uncertain"] for r in records) == late
        for r in records:
            checked({v: r[v] for v in "IOB"}, k, r["expected"])
            assert not r["different"] and not set(r["B"]) & set(r["I"] + r["O"])


def test_invalid_sources():
    with pytest.raises(AssertionError):
        checked(
            {"I": ["000001"], "O": ["000001"], "B": [f"{i:06}" for i in range(2, 17)]},
            "300",
            1,
        )


def test_date_logic():
    days = pd.bdate_range("2022-01-03", "2022-01-31")
    a = {
        "announced": "2022-01-07",
        "ref": "2022-01-14",
        "after": True,
        "first_session": False,
    }
    assert calendar(days, a) == (5, 10)
    assert calendar(days, {**a, "after": False}) == (5, 9)
    assert calendar(
        days, {**a, "ref": "2022-01-15", "first_session": True, "after": False}
    ) == (5, 10)


def test_ordered_rank_tie():
    v = np.array(
        [
            [0.0, 0.0, 0.0],
            [0.1, 0.2, 0.3],
            [0.3, 0.2, 0.1],
            [0.5, 0.7, 0.6],
            [0.4, 0.2, 0.1],
        ]
    )
    assert list(pick(v, 0, np.array([4, 3, 2, 1]))) == [1, 2, 4, 3]


def test_partitions_and_windows():
    cov = table("coverage").fillna("")
    e = table("events")
    src = {r["id"]: r for r in read("notices.json")}
    assert len(cov) == 86 and len(e) == 2376
    assert not e.duplicated(["entry", "rule", "code"]).any()
    days = pd.DatetimeIndex(
        [
            p[0]
            for p in json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))[
                "300I"
            ]["path"]
        ]
    )
    for r in cov.itertuples():
        x = e[(e.id == r.id) & (e.rule == r.rule)]
        rec = src[r.id]
        roster = rec["indices"][r.rule[:3]]
        assert len(x) == r.eligible and set(x.code) | set(r.skip.split()) == set(
            roster[r.rule[-1]]
        )
        assert len(x) + len(r.skip.split()) == r.listed
        assert set(x.B.iloc[0].split()) | set(r.skip_reserve.split()) == set(
            roster["B"]
        )
        entry = days.get_loc(r.entry)
        assert days.get_loc(r.exit) == entry + 5
        assert (
            r.entry > r.announced and days[entry - 1] <= pd.Timestamp(r.announced)
            if r.rule.endswith("I")
            else r.entry == r.effective
        )
        assert entry == calendar(days, rec)[int(r.rule.endswith("O"))]
        banned = set(roster["B"] + roster["I"] + roster["O"])
        assert all(
            len(set(a.split())) == 5 and not banned & set(a.split()) for a in x.A
        )


def test_reconstruct_controls():
    x = table("events")
    legs = table("legs")
    assert not legs.duplicated(["rule", "id", "code"]).any()
    for k in ["A", "B"]:
        ids = ["id", "rule", "code"]
        matches = (
            x.assign(ref=x[k].str.split())
            .explode("ref")
            .merge(
                legs.rename(columns={"code": "ref"})[
                    ["ref", "id", "rule", "gross", "net", "late_gross"]
                ],
                on=["id", "rule", "ref"],
                suffixes=("", "_ref"),
                validate="m:1",
            )
        )
        g = matches.groupby(ids)
        assert g.ngroups == len(x)
        for key, field in [
            ("gross", "gross_ref"),
            ("net", "net_ref"),
            ("late", "late_gross"),
        ]:
            np.testing.assert_allclose(
                g[k + "_" + key].first(), g[field].mean(), atol=1e-13
            )


def test_cluster_and_holm():
    s = pd.Series(
        [0.2, -0.1, 0.4, 0.3], index=["2019-05", "2019-11", "2020-05", "2021-05"]
    )
    vals = [a * 0.1 + b * 0.4 + c * 0.3 for a, b, c in product([-1, 1], repeat=3)]
    assert sign_test(s)["p"] == sum(x >= 0.8 - 1e-12 for x in vals) / 8
    assert sign_test(s)["patterns"] == 8
    assert holm({"x": 0.01, "y": 0.012, "z": 0.4}) == {"x": 0.03, "y": 0.03, "z": 0.4}


def test_account_replay():
    for k, b in json.loads(
        gzip.decompress((HERE / "books.json.gz").read_bytes())
    ).items():
        p = pd.DataFrame(b["path"], columns=["day", "cash", "stock", "nav"]).set_index(
            "day"
        )
        x = pd.DataFrame(
            b["trades"],
            columns=["buy", "sell", "code", "qty", "paid", "received", "delay"],
        )
        assert (x.qty % 100 == 0).all() and (x.buy < x.sell).all()
        assert (
            x.paid.to_numpy() <= p.nav.shift(1).loc[x.buy].to_numpy() * 0.05 + 1e-6
        ).all()
        assert (
            p.index.get_indexer(x.sell) - p.index.get_indexer(x.buy) == x.delay + 5
        ).all()
        flow = x.groupby("sell").received.sum().reindex(
            p.index, fill_value=0
        ) - x.groupby("buy").paid.sum().reindex(p.index, fill_value=0)
        np.testing.assert_allclose(p.cash, 1e6 + flow.cumsum(), atol=1e-5, rtol=0)
        np.testing.assert_allclose(p.cash + p.stock, p.nav)
        assert p.nav.iloc[-1] == pytest.approx(
            read("results.json")["tests"][k]["account"]["nav"]
        )


def test_summary_and_fund():
    funds = pd.read_csv(HERE / "fund.csv")
    assert len(funds) == 66
    np.testing.assert_allclose(
        funds.fund,
        (funds.sell * funds.units + funds.dividend) / funds.buy * 0.9992 / 1.0008 - 1,
        atol=1e-13,
    )
    for k, r in read("results.json")["tests"].items():
        a = read("audit.json")["portfolio"][k]
        assert a["A_component"] + a["selection"] + a["cost"] == pytest.approx(r["net"])
        assert r["holm"] == 1 and not r["watch"]
        z = table("events").query("rule==@k")
        assert z.groupby("entry").net.mean().mean() == pytest.approx(r["net"])


def test_offline_page():
    from render221 import render

    assert render() == (HERE / "viewer.html").read_text()
    assert "DATA_HERE" not in render()
