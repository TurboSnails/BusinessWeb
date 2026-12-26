import gzip
import json

import numpy as np
import pandas as pd

from margin232 import HERE, RULES, choose, doubled, l173, nearest
from stats232 import hac, holm, sign_test


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"), dtype={"code": str}, float_precision="round_trip"
    )


def test_half_ranks_and_code_order():
    a = doubled(pd.Series([3, 0, 0, 2]))
    assert a.tolist() == [8, 3, 3, 6]
    for side in "+-":
        assert choose(np.ones(40), side).tolist() == list(range(10))
    assert nearest(np.ones((8, 4)), 2, np.array([7, 6, 4, 5, 0, 3])).tolist() == [
        0,
        3,
        4,
        5,
        6,
    ]


def test_same_candles_different_volume():
    signs = np.array([0, -1, 1] * 3 + [-1, 1])[:, None]
    v = np.where(signs > 0, 20.0, np.where(signs < 0, 10.0, 15.0))
    for vol, expected in [(v, True), (v * 0 + 10, False)]:
        hits, base = l173.patterns(vol, signs, np.ones((60, 1)))
        for k in (0, 2):
            assert base[k][0] and hits[k][0] == expected


def test_hac_with_calendar_gap():
    z = pd.Series(
        [0.015, 0.02, 0.001, 0.003], index=["2020-01", "2020-03", "2020-04", "2020-05"]
    )
    x = np.insert((z - z.mean()).values, 1, 0.0)
    variance = (x @ x + 4 / 3 * (x[1:] @ x[:-1]) + 2 / 3 * (x[2:] @ x[:-2])) / 16
    assert abs(hac(z) - z.mean() / np.sqrt(variance)) < 1e-12


def test_year_signs():
    z = pd.Series([1.0, 2.0, 4.0], index=["2020-01", "2020-03", "2021-02"])
    assert sign_test(z) == {"p": 0.25, "years": 2, "patterns": 4}
    assert holm({"a": 0.01, "b": 0.012, "c": 0.4}) == {"a": 0.03, "b": 0.03, "c": 0.4}


def test_files_and_calendar():
    a = read("inputs")
    assert len(a) == 176574 and a.date.nunique() == 129
    assert not a.duplicated(["date", "code"]).any()
    assert a.repay.notna().equals(a.code.str.startswith("6"))
    z = pd.read_csv(HERE / "coverage.csv")
    assert z[z.used == 0].month.tolist() == ["2013-01"] * 2
    assert z[z.used == 1].pool.min() >= 100 and z.error.max() < 1e-12
    assert z.planned.max() < "2023-11-01"
    prices = read("szprices")
    assert prices.date.nunique() == 129
    p = read("panel")
    assert p.merge(
        prices[~prices.agree].assign(month=lambda q: q.date.str[:7]),
        on=["month", "code"],
    ).empty
    assert len(p) == z[z.used == 1].pool.sum()


def test_independent_picks_peers_and_calendar():
    z = read("events")
    p = read("panel")
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    days = [x[0] for x in books["F+"]["path"]]
    for (month, venue), a in z.groupby(["month", "venue"]):
        assert days.index(a.entry.iloc[0]) - days.index(a.signal.iloc[0]) == 2
        assert days.index(a.planned.iloc[0]) - days.index(a.entry.iloc[0]) == 5
        if month not in ("2013-02", "2015-09", "2019-07", "2023-08"):
            continue
        b = p[(p.month == month) & (p.venue == venue)].set_index("code")
        b["D"] = b.P.rank() - b.Q.rank()
        ranks = b[["size", "adv", "r20", "r1"]].rank()
        for k, f in a.groupby("rule"):
            codes = b.sort_values(k[0], ascending=k[1] == "-", kind="stable").index[:10]
            assert list(codes) == list(f.code)
            other = b.drop(codes)
            assert np.allclose(other.gross.mean(), f.B_gross)
            for r in f.itertuples():
                dist = ((ranks.drop(codes) - ranks.loc[r.code]) ** 2).sum(axis=1)
                peer = dist.nsmallest(5).index
                assert r.A.split("|") == list(peer)
                assert abs(other.loc[peer].gross.mean() - r.A_gross) < 1e-12


def test_accounts_and_results():
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    e = read("events")
    results = json.loads((HERE / "results.json").read_text())["tests"]
    for k in RULES:
        b = books[k]
        r = results[k]
        path = np.array([row[1:] for row in b["path"]])
        assert path.min() >= 0 and np.allclose(path[:, :2].sum(1), path[:, 2])
        assert len(b["trades"]) + len(b["skips"]) == r["n"] == 2540
        assert abs(sum(t[5] - t[4] for t in b["trades"]) + 1e6 - path[-1, -1]) < 0.01
        assert path[-1, 1] == 0 and path[-1, 2] == r["account"]["nav"]
        assert (
            abs(
                r["account"]["dd"]
                - (path[:, 2] / np.maximum.accumulate(path[:, 2]) - 1).min()
            )
            < 1e-12
        )
        x = e[e.rule == k]
        assert (x.groupby("month").size() == 20).all()
        assert abs(r["net"] - x.net.mean()) < 1e-12
        for c in "AB":
            assert abs(r[c]["diff"] - x.net.mean() + x[c + "_gross"].mean()) < 1e-12


def test_pattern_weighting():
    results = json.loads((HERE / "results.json").read_text())["patterns"]
    p = read("panel")
    for k in [0, 2]:
        y = results["P" + str(k)]["all"]
        col = "pattern" + str(k)
        others = (p[col] == 0).groupby([p.month, p.venue]).transform("sum")
        a = p[(p[col] == 1) & (others >= 5)]
        assert len(a) == y["hits"]
        assert a.positive.isna().equals(a.venue == "sz")
        for f in ["positive", "growth", "P"]:
            z = a.groupby(["month", "venue"])[f].mean().unstack().mean(axis=1)
            assert abs(y[f]["hit"] - z.mean()) < 1e-12


def test_followups_are_on_later_days():
    files = json.loads((HERE / "adjacent.json").read_text())
    assert len(files) == len({x["sha256"] for x in files}) == 254
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    days = [x[0] for x in books["F+"]["path"]]
    for f in files:
        assert f["offset"] in (-1, 5)
        assert days.index(f["signal"]) + f["offset"] == days.index(f["day"])
    assert read("adjacent").code.str.startswith("6").all()
    f = pd.read_csv(HERE / "following.csv")
    assert f.month.max() == "2023-07"
    assert len(f.venue.unique()) == 2
