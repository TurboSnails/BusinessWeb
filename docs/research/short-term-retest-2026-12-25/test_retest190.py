import gzip
import json
from collections import defaultdict

import numpy as np
import pandas as pd
import pytest

from retest190 import HERE, RULES, decide, peers


def test_classification():
    c = np.array(
        [
            [105, 103, 105, 105, 105],
            [100, 99, 98, 101, 102],
            [101, 101, 99, 102, 103],
            [101, 102, 99, 105, 102],
        ]
    )
    v = np.array([[100] * 5, [50] * 5, [70] * 5, [60, 61, 60, 30, 30]])
    ok, h, q = decide(c, c - 1, v, np.full(5, 100))
    assert ok.tolist() == [True, True, False, False, True]
    assert h.tolist() == [True, False, False, True, True]
    assert q.tolist() == [True, False, True, True, True]


def test_low_must_retest():
    c = np.array([[110], [105], [104], [103]])
    assert not decide(c, c - 1, c, 100)[0][0]


def test_controls():
    x = np.zeros((8, 4))
    x[1, 0] = 0.0201
    x[4:, 0] = 0.02
    h = np.ones(8, bool)
    h[2] = False
    q = np.zeros(8, bool)
    q[[0, 3]] = True
    assert next(iter(peers(x, h, q))).tolist() == [4, 5, 6]


def test_independent():
    assert (HERE / "check.json").read_bytes() == (HERE / "replica/replica.json").read_bytes()


def test_pairs_and_fees():
    x = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "pairs": str})
    assert (x.net <= x.gross + 1e-10).all() and (x.stress <= x.net + 1e-10).all()
    y = x.dropna(subset=["pairs"]).copy()
    y["other"] = y.pairs.str.split("|")
    z = y.explode("other").merge(
        x, left_on=["date", "other"], right_on=["date", "code"], suffixes=("", "_b"), validate="m:1"
    )
    assert (z.rule.str[0] == z.rule_b.str[0]).all() and (z.rule.str[1] != z.rule_b.str[1]).all()
    for field, lim in [("impulse", 0.02), ("pullback", 0.015), ("above", 0.01)]:
        assert (z[field] - z[field + "_b"]).abs().max() <= lim + 1e-9
    assert (z.cap / z.cap_b).between(0.25, 4).all()
    m = z.groupby(["date", "code"])
    assert m.size().max() <= 3
    assert np.allclose(m.net_b.mean(), m.C_net.first())
    assert np.allclose(m.gross_b.mean(), m.C.first())


@pytest.mark.parametrize("k", RULES)
def test_cash(k):
    obj = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))[k]
    a = json.loads((HERE / "accounts.json").read_text())[k]
    debit = defaultdict(float)
    credit = defaultdict(float)
    for _, buy, sell, q, paid, received, late in obj["trades"]:
        assert q > 0 and q % 100 == 0 and sell > buy and late >= 0
        debit[buy] += paid
        credit[sell] += received
    cash = 1e6
    for d, left, market, nav in obj["path"]:
        assert cash >= debit[d]
        cash += credit[d] - debit[d]
        assert abs(left - cash) < 1e-5 and abs(cash + market - nav) < 1e-5
    assert abs(a["nav"] - cash) < 1e-5
    assert a["orders"] == len(obj["trades"]) + sum(a["missed"].values()) and not a["open"]
