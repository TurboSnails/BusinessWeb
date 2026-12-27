from decimal import Decimal as D

from audit326 import audit, load
from quotes326 import legal, merge, trade
from stress326 import extreme, sequences


def test_contracts():
    z = load("results.json")
    assert len(z["tape"]) == 220
    assert sum(r["seen"] for r in z["tape"].values()) == 196
    assert len(z["rows"]) == 11
    assert z["stats"]["cny"]["strict"]["years"] == [2016, 2017, 2020, 2023, 2024]
    assert z["stats"]["cny"]["full"]["years"] == [2017, 2023, 2024]
    assert z["stats"]["common"]["strict"]["years"] == []


def test_prices():
    assert not legal(list(map(D, ["17.1", "18", "17", "17.2", "1"])))
    assert legal(list(map(D, ["17.2", "18", "17", "17.2", "1"])))
    assert merge([[1, 8, 1, 2, 0], [2, 4, 1, 3, 5], [3, 7, 2, 6, 2]]) == [2, 7, 1, 6, 7]


def test_fees():
    assert trade([D(5000), D(4000), D(5000), D(4000)])["net"] == -840
    assert trade([D(5000), D(4000), D(5001), D(3999)])["gross"] == 500


def test_deltas():
    q = {
        "valid": True,
        "daily": [20, 30, 12, 21, 400],
        "bars": [[20, 24, 17, 21, 20]],
        "delta": [0, -1, 2, 0, 0],
    }
    assert [extreme(q, i, 0, True) for i in range(4)] == [30, 12, 12, 30]
    q["delta"] = [-4, 0, 0, 2, 0]
    assert [extreme(q, i, 0, False) for i in range(4)] == [17, 24, 24, 17]
    q["valid"] = False
    assert extreme(q, 2, 0, True) == 12


def test_envelope():
    assert set(sequences("lag")) == {(0, 0), (1, 0), (0, 1)}
    z = load("stress.json")
    for i in range(11):
        a, b, c = [z[k]["rows"][i]["low"]["net"] for k in ["first", "lag", "wide"]]
        assert a >= b >= c
        if i == 10:
            assert a == b == c and z["lag"]["rows"][i]["low"]["slots"] is None
    assert z["wide"]["stats"]["ten"]["net"]["trim"] < 0


def test_replay():
    assert audit() == load("audit.json")
