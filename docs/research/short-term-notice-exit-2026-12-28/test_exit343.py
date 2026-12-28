from types import SimpleNamespace as Row

import numpy as np
import pandas as pd
from exit343 import digest, riskset, screen
from original343 import HERE, RULES, load, read

tests = load(HERE / "results.json")["tests"]
b = read("inventory")
d = read("decisions")
q = read("comparisons")
h = read("timing")
r = load(HERE / "timing.json")


def test_time_boundaries():
    portfolio = pd.DataFrame([{"i": 5, "j": 0}])
    news = {
        (i, 0): Row(kind=k, t=i)
        for i, k in [(4, "U"), (5, "D"), (8, "D"), (13, "U"), (14, "D")]
    }
    peers, hits = riskset(portfolio, news)
    assert set(peers) == {6, 7, 9, 10, 11, 12}
    assert [a.t for a, _ in hits["D"]] == [5] and [a.t for a, _ in hits["U"]] == [13]


def test_originals():
    assert digest() == load(HERE / "results.json")["hash"]
    assert len(b[b["mode"] == "base"]) == 22285
    assert not b.duplicated(["mode", "book", "buy", "code"]).any()
    assert ((b.o - b.i) >= 10).all() and b.sold.max() < "2023-11-01"


def test_clock():
    assert (d.i <= d.t).all() and (d.t - d.i <= 8).all()
    assert (d.exit >= d.t + 1 + (d["mode"] == "late").astype(int)).all()
    assert (d.exit <= d.o).all() and (d.early <= d.sold).all()
    assert (d[d.exit == d.o].gain == 0).all()
    assert not d.duplicated(["rule", "mode", "buy", "code"]).any()
    assert (h.buy[h["mode"] == "marked"] <= h.date[h["mode"] == "marked"]).all()
    assert (h.buy[h["mode"] == "after"] < h.date[h["mode"] == "after"]).all()


def test_same_day_peer():
    assert not q.duplicated(["rule", "id", "code"]).any()
    x = q.merge(
        d[d["mode"] == "base"],
        on=["rule", "id"],
        suffixes=("_peer", ""),
        validate="many_to_one",
    )
    assert (
        (x.code_peer != x.code).all()
        and (x.buy_peer <= x.day).all()
        and (x.sold_peer > x.day).all()
    )
    assert (x.exit_peer > x.t).all()
    by = ["rule", "id"]
    units = x.assign(whatif=x.gain_peer / x.paid_peer).groupby(by).whatif.mean()
    a = d[(d["mode"] == "base") & (d.peers > 0)].set_index(by).sort_index()
    np.testing.assert_allclose(a.edge, a.gain - a.paid * units, atol=1e-7)
    np.testing.assert_array_equal(a.peers, x.groupby(by).size())
    assert a.peers.between(1, 5).all()


def test_pair_selection():
    # Rebuild every comparison set from the original inventory.
    import original343

    notices = pd.read_csv(
        original343.A / "events.csv.gz", usecols=["code", "t"], dtype={"code": str}
    )
    exclude = notices.groupby("t").code.agg(set).to_dict()
    picks = q.groupby(["rule", "id"]).code.agg(list).to_dict()
    for book, g in b[b["mode"] == "base"].groupby("book"):
        rows = d[(d["mode"] == "base") & (d.rule.str[:-1] == book)]
        available = {}
        for trade in g.itertuples():
            for i in range(trade.i, trade.i + 9):
                if trade.code not in exclude.get(i, ()):
                    available.setdefault(i, []).append((trade.i, trade.code))
        for trade in rows.itertuples():
            rank = sorted(
                (abs(i - trade.i), code) for i, code in available.get(trade.t, [])
            )
            assert [code for _, code in rank[:5]] == picks.get(
                (trade.rule, trade.id), []
            )


def test_correction():
    assert list(tests) == RULES
    p = 0
    for i, k in enumerate(sorted(tests, key=lambda k: tests[k]["p"])):
        t = tests[k]
        assert t["p"] == max(t["direct"]["p_boot"], t["pair"]["p_boot"])
        p = max(p, min(1, (14 - i) * t["p"]))
        assert abs(t["holm"] - p) < 1e-12 and t["watch"] == screen(t)
    assert not any(t["watch"] for t in tests.values())


def test_paths():
    curves = read("curves")
    old = read("original")
    for (k, mode), g in curves.groupby(["rule", "mode"]):
        r = tests[k][mode]
        orig = old[
            (old.book == k[:-1])
            & (old["mode"] == ("stress" if mode == "stress" else "base"))
        ]
        assert (g.day.values == orig.day.values).all()
        assert g.cash2.min() > 0 and r["cashFloor"] >= 0
        assert abs((g.nav2 / g.nav2.cummax() - 1).min() - r["dd"]) < 1e-11
        assert abs(g.nav2.iloc[-1] - orig.nav.iloc[-1] - r["gain"]) < 1e-6
        assert abs(r["gain"] - r["avoided"] + r["missed"]) < 1e-6


def test_stricter_cases():
    for k, t in r.items():
        assert t["before"] + t["same"] == int(
            (d[(d.rule == k) & (d["mode"] == "base")].eval("i==t")).sum()
        )
        for case in ["after", "marked"]:
            a = h[(h.rule == k) & (h["mode"] == case)]
            assert len(a) == t[case]["hits"]
            assert abs(a.gain.sum() - t[case]["gain"]) < 1e-6
    assert sum(v["before"] for v in r.values()) == 40


def test_concentration():
    by_group = load(HERE / "check.json")
    for k, v in by_group.items():
        assert abs(v["entryGain"] + v["laterGain"] - tests[k]["base"]["gain"]) < 1e-6
        assert (
            v["tail"] <= tests[k]["base"]["hits"]
            and v["tailAfter"] <= tests[k]["base"]["hits"]
        )
