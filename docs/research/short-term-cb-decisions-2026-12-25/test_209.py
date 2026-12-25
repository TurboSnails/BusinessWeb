"""Offline audit of announcements, independent pricing, accounts and calendar tests."""

from collections import Counter
from statistics import mean

import numpy as np
import pytest

from events209 import DS, HERE, IX, RULES, align, keep, load, market, read, sample
from stats209 import DATES, events, watch
from trade209 import trade


@pytest.fixture(scope="module")
def panel():
    return market()


@pytest.fixture(scope="module")
def records():
    return read(HERE / "orders.json.gz")


def test_search_and_mapping():
    chunks = read(HERE / "notices.json.gz")
    z = load()
    assert all(
        len(p["rows"]) == p["n"] == len({r["id"] for r in p["rows"]}) for p in chunks
    )
    assert len(z) == 4318 and z.id.nunique() == 4315
    assert z.loc[z.id.eq("1225089140"), "status"].item() == "prelisting"
    ok = z[z.status.eq("ok")]
    assert ok.id.is_unique and not ok.duplicated(["code", "entry"]).any()
    assert set(sample(z).id) == {
        r["id"] for r in read(HERE / "audit.json") if r["found"] and r["mentions"] > 0
    }
    assert len(read(HERE / "unique.json")) == 208
    for _, g in ok.groupby(["code", "kind"]):
        assert (g.entry.map(IX).diff().dropna() > 10).all()
    a = z[z.id.eq("1215627686")].set_index("kind")
    assert a.loc["P", "status"] == "title" and a.loc["N", "status"] == "ok"
    assert not keep("证券公司关于不提前赎回某转债的核查意见公告", "不提前赎回")


def test_dates():
    p = "finalpage/2025-03-03/1.PDF"
    i = IX["2025-03-03"]
    assert align("2025-03-03T09:14:59+08:00", p)[1:] == (i, i + 1)
    assert align("2025-03-03T09:15:00+08:00", p)[1:] == (i + 1, i + 1)
    assert align("2025-03-01T15:00:00+08:00", p)[1:] == (i, i + 1)
    assert align("2025-03-01T00:00:00+08:00", "finalpage/2025-03-01/a.PDF")[1:] == (
        i,
        i,
    )


def test_halts_and_late_cap():
    i = IX["2025-03-03"]
    q = {d: (100.0, 100.0, 7.0) for d in DS[i - 1 : i + 17]}
    q[DS[i]] = (105.001, 110.0, 9.0)
    q[DS[i + 1]] = (110.0, 110.0, 6.0)
    assert trade(q, i, 5)["status"] == trade(q, i, 1, 1)["status"] == "limit"
    q[DS[i]] = (105.0, 100.0, 9.0)
    q[DS[i + 1]] = (80.0, 95.0, 5.0)
    del q[DS[i + 2]]
    assert trade(q, i, 1)["end"] == DS[i + 3]
    for d in DS[i + 3 : i + 16]:
        del q[d]
    t = trade(q, i, 5)
    assert (
        t["net"] == -1
        and len(t["marks"]) == 15
        and t["last"] == pytest.approx(95 / 105 - 1)
    )


def test_selection(panel):
    info, q, em, meta = panel
    assert meta["overlap"] == 6946 and meta["extended"] == 201386
    z = load()
    ok = z[z.status.eq("ok")]
    for v in ok.itertuples():
        peers = set(v.A.split() + v.B.split())
        assert len(v.B.split()) == len(v.A.split()) == 5 and v.code not in peers
        assert IX[v.prev] + 1 == IX[v.entry] and v.strict >= v.entry
        assert all(k[:2] == v.code[:2] for k in v.B.split())
        for k in peers | {v.code}:
            assert info[k]["listed"] <= DS[IX[v.entry] - 21]
            assert not info[k]["notice"] or info[k]["notice"] > v.prev
            assert abs(q[k][v.prev][1] / em[k][v.prev][0] - 1) <= 0.005
    for r in ok.iloc[::113].itertuples():
        d = r.prev
        b = DS[IX[r.entry] - 21]
        exclude = set(z.loc[z.entry.eq(r.entry), "code"].dropna()) - {r.code}
        vals = {}
        for k, t in info.items():
            if (
                k in exclude
                or t["listed"] > b
                or not t["size"]
                or (t["notice"] and t["notice"] <= d)
            ):
                continue
            if b not in q.get(k, {}) or d not in q[k] or d not in em[k]:
                continue
            c = q[k][d][1]
            if abs(c / em[k][d][0] - 1) > 0.005 or em[k][d][1] <= 0:
                continue
            vals[k] = [c, em[k][d][1], t["size"], c / q[k][b][1] - 1]
        assert (
            sorted(set(vals) - {r.code}, key=lambda k: (abs(vals[k][1] - r.parity), k))[
                :5
            ]
            == r.A.split()
        )
        ids = sorted(k for k in vals if k[:2] == r.code[:2])
        x = np.array([vals[k] for k in ids])
        rank = (x[:, None, :] > x[None, :, :]).sum(axis=1) + (
            x[:, None, :] >= x[None, :, :]
        ).sum(axis=1)
        squared = dict(
            zip(ids, ((rank - rank[ids.index(r.code)]) ** 2).sum(axis=1), strict=True)
        )
        assert (
            sorted(set(ids) - {r.code}, key=lambda k: (squared[k], k))[:5]
            == r.B.split()
        )


def test_prices(panel, records):
    q = panel[1]
    for r in records:
        code = r["code"]
        i = IX[r["primary"][code]["entry"]]
        for j, name in enumerate(["primary", "late"]):
            for k, t in r[name].items():
                x = q[k]
                d = DS[i + j]
                ref = x[DS[i - 1]][1]
                cap = round(1000 * ref) * 105 // 100
                prev = x.get(DS[i], (0, ref))[1] if j else ref
                if (
                    d not in x
                    or round(1000 * x[d][0]) > cap
                    or (
                        d >= "2022-08-01"
                        and round(x[d][0] * 1000) >= (round(prev * 1000) * 12 + 5) // 10
                    )
                ):
                    assert t["net"] == 0 and "buy" not in t
                    continue
                sell = 0
                for m in range(int(r["rule"][1]) + 11):
                    day = DS[i + j + m]
                    if day not in x:
                        continue
                    op, cl, _ = x[day]
                    if m >= int(r["rule"][1]) and (
                        day < "2022-08-01"
                        or round(op * 1000) > (round(prev * 1000) * 8 + 5) // 10
                    ):
                        sell = op
                        break
                    prev = cl
                assert (
                    t["sell"] == sell
                    and t["end"] == day
                    and t["net"]
                    == pytest.approx(sell * 0.9985 / (x[d][0] * 1.0015) - 1)
                )


def test_event_means(records):
    y = events().set_index(["rule", "id"])
    assert len(y) == len(records)
    for r in records:
        x = y.loc[(r["rule"], r["id"])]
        for group in ["A", "B"]:
            val = mean(r["primary"][k]["gross"] for k in r[group])
            assert val == pytest.approx(x[group + "_gross"])
        strict = r["late" if x.entry != x.strict_day else "primary"]
        assert strict[r["code"]]["net"] == pytest.approx(x.strict)


def test_accounts(panel):
    quotes = panel[1]
    data = read(HERE / "accounts.json.gz")
    z = events()
    for k, books in data.items():
        for key, b in books.items():
            fee = 0.003 if key == "double" else 0.0015
            assert Counter(
                [r["id"] for r in b["orders"]] + [r[0] for r in b["missed"]]
            ) == Counter(z.loc[z.rule.eq(k), "id"])
            ix = {d: i for i, (d, *_) in enumerate(b["daily"])}
            cash = np.zeros(len(ix))
            marks = np.zeros(len(ix))
            for r in b["orders"]:
                i = ix[r["entry"]]
                j = ix[r["end"]]
                q = quotes[r["code"]]
                cost = r["qty"] * q[r["entry"]][0] * (1 + fee)
                sale = (
                    0
                    if r["pnl"] == -r["cost"]
                    else r["qty"] * q[r["end"]][0] * (1 - fee)
                )
                cash[i] -= cost
                cash[j] += sale
                assert sale - cost == pytest.approx(r["pnl"])
                prev = None
                for h in range(i, j):
                    prev = q.get(b["daily"][h][0], (0, prev))[1]
                    marks[h] += prev * r["qty"]
            nav = cash.cumsum() + 1e6 + marks
            assert min(nav - marks) >= -1e-5
            np.testing.assert_allclose(nav, [v[-1] for v in b["daily"]], atol=1e-5)
            assert min(nav / np.maximum.accumulate(nav)) - 1 == pytest.approx(
                b["summary"]["dd"]
            )


def test_stats():
    x = events()
    summary = read(HERE / "results.json")
    assert list(summary) == RULES
    for k, r in summary.items():
        g = x[x.rule.eq(k)].groupby("entry").mean(numeric_only=True)
        assert g.net.mean() == pytest.approx(r["net"])
        for name in "AB":
            y = (g.net - g[name + "_gross"]).reindex(DATES)
            v = (y - y.mean()).fillna(0).to_numpy()
            se = (
                np.sqrt(
                    v @ v
                    + 2 * sum((1 - l / 21) * (v[:-l] @ v[l:]) for l in range(1, 21))
                )
                / y.count()
            )
            assert y.mean() / se == pytest.approx(r[name]["t"])
            rng = np.random.default_rng(209)
            n = len(y)
            count = 0
            for j in range(0, 9999, 500):
                starts = rng.integers(n, size=(min(500, 9999 - j), (n + 20) // 21))
                ids = ((starts[:, :, None] + np.arange(21)) % n).reshape(
                    len(starts), -1
                )[:, :n]
                count += int(
                    np.sum(np.nanmean(y.to_numpy()[ids], axis=1) >= 2 * y.mean())
                )
            assert r[name]["p"] == (count + 1) / 10000
        assert r["watch"] == watch(r)
    adj = 0
    for j, r in enumerate(sorted(summary.values(), key=lambda t: t["p"])):
        adj = max(adj, min(1, (6 - j) * max(r["A"]["p"], r["B"]["p"])))
        assert adj == r["holm"]


def test_time_and_issuer():
    import pandas as pd

    from time209 import clean

    docs = {v[-1]: v for g in read(HERE / "index.json.gz") for v in g["docs"]}
    timetable = pd.read_csv(HERE / "timing.csv", dtype=str)
    z = load()
    records = z[z.status.eq("ok") & z.kind.eq("R")].set_index("id")
    assert len(records) == len(timetable) == timetable.art.nunique() == 843
    for r in timetable.itertuples():
        a = records.loc[r.id]
        codes, d, title, stamp, _ = docs[r.art]
        assert (
            a.stock in codes
            and clean(a.title) == clean(title)
            and d in {a.stamp[:10], a.path.split("/")[1]}
        )
        assert (
            r.timing == "early"
            and stamp == r.eiTime
            and r.eiTime[:19] < r.entry + " 09:15:00"
        )


def test_tails_and_concentration():
    import pandas as pd

    p = pd.read_csv(HERE / "path.csv", dtype={"code": str, "id": str})
    vals = p.groupby("entry").pnl.sum().sort_values()
    d = read(HERE / "diagnosis.json")
    assert len(p) == 779 and p.buy_check.all() and p.sell_check.all()
    assert d["full"]["drop20"] == pytest.approx(vals.iloc[:-20].sum())
    np.testing.assert_allclose(
        p["first"] + p.overnight + p.rest + p.fees, p.pnl, atol=1e-6
    )
    assert p.pnl.sum() == pytest.approx(d["timing"]["early"]["profit"])
    tx = read(HERE / "prices.json")
    assert set(tx) == set(p.nlargest(10, "pnl").id) | set(p.nsmallest(10, "pnl").id)
    assert set(tx) == {
        a["id"] for a in read(HERE / "tails.json") if a["found"] and a["mentions"] >= 2
    }
    for r in p[p["tail"]].itertuples():
        q = {z[0]: float(z[1]) for z in tx[r.id]["rows"]}
        assert r.pnl == pytest.approx(r.qty * (q[r.end] * 0.9985 - q[r.entry] * 1.0015))


def test_last_valuation():
    z = events()
    s = read(HERE / "results.json")
    x = z[z.rule.eq("P5")].copy()
    (r,) = x[x.status.eq("unresolved")].itertuples()
    assert r.code == "123015" and r.net == -1
    x.loc[x.id.eq(r.id), "net"] = (r.last + 1) * 0.9985 / 1.0015 - 1
    assert x.groupby("entry").net.mean().mean() == pytest.approx(
        s["P5"]["A"]["last_net"]
    )
    assert s["P5"]["A"]["last"] < 0 and s["P5"]["B"]["last"] < 0
