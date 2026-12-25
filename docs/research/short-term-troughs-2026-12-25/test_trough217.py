import gzip
import json

import numpy as np
import pandas as pd
import pytest

from attribution217 import candidates
from audit217 import first, load, match
from replica.verify217 import classify
from trough217 import HERE, RULES, breakdown, detect, peers, replicate


def read(name):
    raw = (HERE / name).read_bytes()
    return json.loads(gzip.decompress(raw) if name.endswith(".gz") else raw)


def test_troughs():
    x = np.full((36, 7), 95.0)
    x[:20] = 100
    x[[21, 27, 34]] = 92
    v = np.full_like(x, 10.0)
    v[21] = 40
    v[27] = 20
    x[24, 1] = 92
    v[33, 2] = 20
    x[21, 3] = 93
    x[35, 4] = 92
    v[0, 5] = np.nan
    x[28:34, 6] = 93.83
    idx, h, q, f = detect(x, v)
    assert idx.tolist() == [0, 1, 2, 3] and h.tolist() == [True, True, True, False]
    assert q.tolist() == [True, False, False, True]
    assert f["a"][1] == 11


def test_scalar_agreement():
    rng = np.random.default_rng(217)
    x = rng.integers(89, 96, (36, 2500)).astype(float)
    x[:20] = 100.0
    v = rng.integers(1, 12, x.shape).astype(float)
    ix, h, q, _ = detect(x, v)
    got = {
        int(i): ("3" if a else "2") + ("Q" if b else "N")
        for i, a, b in zip(ix, h, q, strict=True)
    }
    assert set(got.values()) == set(RULES)
    for i in range(x.shape[1]):
        assert classify(x[:, i], v[:, i]) == got.get(i)


def test_future():
    x = np.ones((5, 4))
    v = x.copy()
    x[3, 0] = 0.99
    x[0, 1] = 0.98
    x[4, 1] = 0.96
    v[2, 1] = np.nan
    x[4, 2] = 0.9
    assert breakdown(x, v, np.ones(4)).tolist() == [4, -1, 5, 0]


def test_neighbors():
    d = np.zeros((7, 5))
    d[6, 0] = 0.061
    y = next(peers(d, np.array([0, 1, 0, 0, 0, 0, 0]), np.arange(7) > 0))
    assert list(y) == [2, 3, 4]
    x = np.zeros((6, 4))
    x[1, 0] = 0.0051
    x[2, 1] = 0.005
    assert list(candidates(x, 0, np.arange(1, 5))) == [3, 4, 2]


def test_nonoverlap():
    d = pd.DataFrame({"t": [0, 1, 4, 5, 9, 10], "j": [1, 2, 1, 1, 1, 1]})
    assert list(first(d).t) == [0, 1, 5, 10]


@pytest.fixture(scope="module")
def events():
    return load()


def test_replica(events):
    x = events.copy()
    x.date = x.date.dt.strftime("%F")
    assert replicate(x) == read("check.json") == read("replica/check.json")
    assert len(x) == 124865 and not x.duplicated(["t", "j"]).any()
    assert x.date.max() <= "2023-08-15"
    assert x.date.min() >= "2010-01-04"
    assert (x[x.status == 1].net == 0).all()


def test_peers(events):
    x = match(events)
    assert x.C.notna().equals(x.peers.notna())
    for k, s in x.groupby("rule"):
        z = s.dropna(subset=["peer_risk", "risk"])
        assert (z.risk - z.peer_risk).groupby(z.date).mean().mean() == pytest.approx(
            read("audit.json")[k]["breach_difference"]["mean"]
        )


@pytest.mark.parametrize("k", RULES)
def test_accounts(events, k):
    x = events[events.rule == k]
    res = read("results.json")[k]
    assert x.groupby("date").net.mean().mean() == pytest.approx(res["net"])
    assert not res["watch"] and res["holm"] == 1
    for c in ["A", "B", "C", "C_net"]:
        assert (x.net - x[c]).groupby(x.date).mean().mean() == pytest.approx(
            res["tests"][c]["mean"]
        )
    a = read("accounts.json")[k]
    p = read("paths.json.gz")[k]
    assert len(p["trades"]) == a["closed"] and not a["open"]
    assert a["orders"] == a["closed"] + sum(a["missed"].values())
    assert all(t[1] < t[2] and t[3] % 100 == 0 and t[6] >= 0 for t in p["trades"])
    assert sum(t[5] - t[4] for t in p["trades"]) == pytest.approx(
        a["nav"] - 1e6, abs=1e-4
    )
    path = pd.DataFrame(p["path"], columns=["day", "cash", "exposure", "nav"])
    assert path.day.iloc[-1] == "2023-09-28" and path.day.iloc[0] == "2010-01-04"
    np.testing.assert_allclose(path.nav, path.cash + path.exposure)
    assert (path.nav / path.nav.cummax() - 1).min() == pytest.approx(a["maxdd"])
    assert path.nav.iloc[-1] == pytest.approx(a["nav"])


def test_pairs(events):
    pairs = pd.read_csv(
        HERE / "pairs.csv.gz", dtype={"code": str, "peers": str}, parse_dates=["date"]
    )
    table = events.set_index(["date", "code"])
    for name, x in pairs.groupby("signal"):
        ids = x.peers.str.split("|").explode()
        p = table.loc[pd.MultiIndex.from_arrays([x.date.loc[ids.index], ids])]
        p.index = ids.index
        assert not p[name].any() and p.breach.min() >= 0
        assert (p.rule.to_numpy() == x.rule.loc[ids.index].to_numpy()).all()
        np.testing.assert_allclose((p.breach > 0).groupby(level=0).mean(), x.matched)
        stats = read("attribution.json")[name]["all"]
        assert (x.own - x.matched).groupby(x.date).mean().mean() == pytest.approx(
            stats["mean"]
        )
        assert stats["mean"] == pytest.approx(
            read("selection.json")[name]["matched"]["diff"]
        )
