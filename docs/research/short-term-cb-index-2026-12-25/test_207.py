"""Offline cross-checks against frozen data. No HTTP or ledger writes."""

from collections import Counter
from copy import deepcopy
from datetime import date
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from events207 import HERE, data, days, read, trade
from mechanism207 import classify
from stats207 import assess, events
from verify_pcf207 import decode

ds = days()
ix = {d: i for i, d in enumerate(ds)}
orders = read(HERE / "orders.json.gz")
res = read(HERE / "results.json")
books = read(HERE / "accounts.json.gz")
z = events()


@pytest.fixture(scope="module")
def market():
    return data()


def test_calendar(market):
    info, q, em, count = market
    assert count == 14496
    first = [
        min(d for d in ds if d.startswith(m))
        for m in pd.period_range("2020-05", "2026-10", freq="M").astype(str)
    ]
    for key, panels in orders.items():
        assert list(panels) == first
        for d, g in panels.items():
            cohort = str(pd.Period(d, "M") - int(key[1]))
            cut = ix[d] - (6 if key.endswith("P") else 1)
            s = ds[cut]
            new, old = set(), set()
            for k, v in info.items():
                if (
                    v["listed"] > s
                    or not v["size"]
                    or (v["notice"] and v["notice"] <= s)
                ):
                    continue
                if s not in q.get(k, {}) or s not in em.get(k, {}):
                    continue
                close, par = em[k][s]
                if abs(q[k][s][1] - close) > 0.005 * close + 1e-10 or par <= 0:
                    continue
                if v["listed"].startswith(cohort):
                    new.add(k)
                elif (
                    v["listed"] <= ds[cut - 50]
                    and (date.fromisoformat(s) - date.fromisoformat(v["issue"])).days
                    <= 270
                ):
                    old.add(k)
            assert new == set(g["matches"]) and old == set(g["old"])
            for t in g["trades"].values():
                assert t["entry"] == ds[cut + 1]


def test_matching(market):
    info, q, em, _ = market
    for r in z.iloc[::19].itertuples():
        g = orders[r.rule][r.roll]
        s = ds[ix[r.entry] - 1]
        ids = [k for k in g["old"] if k[:2] == r.code[:2]] + [r.code]
        values = {k: [q[k][s][1], em[k][s][1], info[k]["size"]] for k in ids}

        def rank(k, values=values):
            return np.array(
                [
                    sum((v[j] < a) + (v[j] <= a) for v in values.values())
                    for j, a in enumerate(values[k])
                ]
            )

        base = rank(r.code)
        assert (
            sorted(ids[:-1], key=lambda k: (sum((rank(k) - base) ** 2), k))[:3]
            == g["matches"][r.code]
        )


def test_limits_and_halts():
    i = ix["2025-03-03"]
    q = {d: (100, 100, 20) for d in ds[i - 1 : i + 17]}
    q[ds[i]] = (105.001, 110, 7)
    assert trade(ds, q, i)["status"] == "limit"
    q[ds[i + 1]] = (106, 100, 5)
    assert trade(ds, q, i, True)["status"] == "limit"
    del q[ds[i]]
    assert trade(ds, q, i)["status"] == "missing"
    q[ds[i]] = (105, 100, 5)
    q[ds[i + 5]] = (80, 100, 5)
    del q[ds[i + 6]]
    assert trade(ds, q, i)["end"] == ds[i + 7]
    for j in range(i + 7, i + 16):
        del q[ds[j]]
    t = trade(ds, q, i)
    assert (
        t["net"] == -1
        and t["status"] == "unresolved"
        and len(t["marks"]) == 15
        and t["last"] == pytest.approx(100 / 105 - 1)
    )


def test_events_and_controls():
    for r in z.itertuples():
        g = orders[r.rule][r.roll]
        for peers, v in [(g["old"], r.A_gross), (g["matches"][r.code], r.B_gross)]:
            assert v == pytest.approx(mean(g["trades"][c]["gross"] for c in peers))
        t = g["trades"][r.code]
        assert r.net == pytest.approx(
            t["sell"] * 0.9985 / (t["buy"] * 1.0015) - 1 if "buy" in t else 0
        )


def test_nav(market):
    _, q, _, _ = market
    for name, b in (books | read(HERE / "stress_books.json.gz")).items():
        fee = int(name) / 10000 if name.isnumeric() else 0.0015
        cash = 1e6
        open_pos = {}
        rows = {r["code"]: r for r in b["orders"]}
        assert len(rows) == b["summary"]["n"]
        k = name if name in books else "M1P"
        assert Counter(list(rows) + b["unfilled"] + b["skipped"]) == Counter(
            z[z.rule.eq(k)].code
        )
        history = []
        for d, money, value, nav in b["daily"]:
            for c, r in rows.items():
                if d == r["entry"]:
                    prev = ds[ix[d] - 1 - int(name == "late")]
                    limit = (round(q[c][prev][1] * 1000) * 105 // 100) / 1000
                    n = 10 * int(1e5 / (limit * (1 + fee) * 10))
                    assert r["qty"] == n
                    cost = n * q[c][d][0] * (1 + fee)
                    assert cost == pytest.approx(r["cost"])
                    cash -= cost
                    open_pos[c] = n
            assert cash >= 0
            mark = 0
            for c in list(open_pos):
                if d == rows[c]["end"]:
                    cash += open_pos.pop(c) * q[c][d][0] * (1 - fee)
                else:
                    i = ix[d]
                    while ds[i] not in q[c]:
                        i -= 1
                    mark += open_pos[c] * q[c][ds[i]][1]
            assert (
                max(abs(cash - money), abs(value - mark), abs(nav - mark - cash)) < 1e-5
            )
            history.append(cash + mark)
        assert not open_pos
        assert min(history / np.maximum.accumulate(history)) - 1 == pytest.approx(
            b["summary"]["drawdown"]
        )
        assert cash - 1e6 == pytest.approx(b["summary"]["profit"])


def test_statistics():
    for k, r in res.items():
        x = z[z.rule.eq(k)]
        for h in "AB":
            y = (
                (x.net - x[h + "_gross"])
                .groupby(x.month)
                .mean()
                .reindex([s[:7] for s in orders[k]])
                .to_numpy()
            )
            avg = np.nanmean(y)
            c = np.nan_to_num(y - avg)
            scale = (
                np.linalg.norm(np.convolve(c, np.ones(3)))
                / np.sqrt(3)
                / np.isfinite(y).sum()
            )
            assert avg / scale == pytest.approx(r[h]["t"])
            start = np.random.default_rng(207).integers(78, size=(9999, 26))
            draws = np.nanmean(
                np.concatenate([np.roll(y, -i)[start] for i in range(3)], axis=1),
                axis=1,
            )
            assert (1 + sum(draws >= 2 * avg)) / 10000 == r[h]["p"]
        assert not assess(r)
    t = deepcopy(res["M1P"])
    assert t["holm"] == 4 * t["B"]["p"] == 0.0148
    t["B"]["t"] = 3
    assert assess(t)


def test_membership():
    p = read(HERE / "pcf.json.gz") | read(HERE / "extra.json.gz")
    v = read(HERE / "verified.json")
    assert len(v) == len(p) == 314 and classify(None, {}, "1") == "unknown"
    for d, x in p.items():
        assert len(x["basket"]) == v[d]["n"]
        assert {a[1] for a in x["basket"].values()} == set(v[d]["flags"].values())
    lag = pd.read_csv(HERE / "lag.csv", dtype={"code": str})
    assert len(lag) == 706
    for r in lag.itertuples():
        i = ix[r.roll]
        end = max(j for j in range(i, i + 26) if ds[j][:7] == r.roll[:7])
        indices = [i - 1, i, i + 1, i + 5, end]
        flags = [r.code in p[ds[j]]["basket"] for j in indices]
        assert flags == [r.prev, r.D, r.D1, r.D5, r.last]
        assert r.first == (
            ["prev", "D", "D1", "D5", "last"][flags.index(True)]
            if any(flags)
            else "none"
        )


def test_parser():
    text = b"TradingDay=20230103\r\nRecordnum=1\r\n123456  | XX | 11 | 1 |"
    assert decode(text) == ("20230103", 1, {"123456": [11, "1"]})
    xml = b"<SSEPortfolioCompositionFile><FundInstrumentID>511380</FundInstrumentID><TradingDay>20230103</TradingDay><RecordNumber>1</RecordNumber><ComponentList><Component><InstrumentID>123456</InstrumentID><Quantity>11</Quantity><SubstitutionFlag>1</SubstitutionFlag></Component></ComponentList></SSEPortfolioCompositionFile>"
    assert decode(xml) == decode(text)


def test_age(market):
    info = market[0]
    a = pd.read_csv(HERE / "age.csv", dtype={"code": str})
    assert len(a) == 562
    for r in a.itertuples():
        assert len(set(r.donors.split())) == 3
        for c, d in zip(r.donors.split(), r.dates.split(), strict=True):
            assert r.code != c and c[:2] == r.code[:2] and ds[ix[d] + 5][:7] == d[:7]
            assert (
                ix[d] - ix[info[c]["listed"]]
                == r.age
                == ix[r.entry] - ix[info[r.code]["listed"]]
            )
            assert (
                abs((date.fromisoformat(r.entry) - date.fromisoformat(d)).days) <= 183
            )


def test_attribution():
    p = pd.read_csv(HERE / "path.csv")
    o = pd.read_csv(HERE / "original.csv")
    np.testing.assert_allclose(o.pre + o.post + o.other, o.pnl, atol=1e-6)
    assert len(o) == 573 and len(p) == 5 * 454
    assert (p.daytime + p.overnight - p.fees).sum() == pytest.approx(
        res["M1P"]["account"]["profit"]
    )
    assert p.groupby("code").pnl.sum().to_dict() == pytest.approx(
        {int(r["code"]): r["pnl"] for r in books["M1P"]["orders"]}
    )


def test_bars():
    f = pd.read_csv(HERE / "fill.csv", dtype={"code": str})
    b = read(HERE / "bars.json.gz")
    assert len(f) == 106 and f.filled.sum() == 102
    for r in f.itertuples():
        a, e = [b[r.code]["days"][d][1] for d in (r.entry, r.end)]
        assert a[0] == e[0] == "11:30"
        assert r.late == pytest.approx(
            r.qty * (e[1] * 0.9985 - a[1] * 1.0015) if r.filled else 0
        )
