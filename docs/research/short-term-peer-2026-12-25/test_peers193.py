import gzip
import json
from collections import defaultdict

import numpy as np
import pandas as pd
import pytest

from peers193 import HERE, RULES, nearest, triggers
from stats193 import load

F, U = load()
R = json.loads((HERE / "results.json").read_text())
P = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))


def test_unique_firms_and_current_quarter():
    x = pd.DataFrame(
        {"t": [1, 2, 3, 4, 5, 6, 6], "j": [0, 1, 1, 2, 3, 4, 5], "q": [20, 20, 20, 20, 20, 20, 19]}
    )
    sector = np.ones((7, 6))
    sector[4, 2] = 0
    _, _, groups = triggers(x, 6, sector)
    assert len(groups) == 1 and groups[0][:2] == (1, 20)
    assert groups[0][2].tolist() == [1, 3, 4]


def test_tie():
    assert nearest(np.zeros((7, 3)), np.array([6, 4, 1, 2, 3, 5]), 0).tolist() == [1, 2, 3, 4, 5]


def test_nonoverlap():
    assert not F.duplicated(["day", "code"]).any()
    assert (F.q - F.known).isin([1, 2]).all()
    assert (F.rule.str[1].eq("F") == (F.ret > F.avg)).all()
    assert (F.rule.str[0].eq("2") == (F.leaders >= 2)).all()
    assert not F.day.between("2021-07-30", "2021-08-06").any()
    assert not U.duplicated(["key", "code"]).any()
    g = U.join(F[["industry", "avg", "ret", "q", "code"]], on="key", rsuffix="_case")
    assert (g.code != g.code_case).all()
    assert (g.industry != g.industry_case).all()
    assert (g.q - g.known).isin([1, 2]).all()
    assert (g.industry.str.rsplit("|", n=1).str[0] == g.industry_case.str.rsplit("|", n=1).str[0]).all()
    assert ((g.ret > g.avg) == (g.ret_case > g.avg)).all()
    assert np.array_equal(F.n, U.groupby("key").size().reindex(F.index, fill_value=0))


def test_industry_events():
    v = pd.read_csv(HERE / "triggers.csv.gz", dtype={"codes": str})
    assert not v.duplicated(["t", "industry"]).any()
    assert v.n.sum() == len(F)
    z = F.merge(v, on=["t", "industry", "q"], validate="m:1")
    assert len(z) == len(F)
    assert all(
        r.code not in r.codes.split("|") and len(set(r.codes.split("|"))) == r.leaders
        for r in z.itertuples()
    )


@pytest.mark.parametrize("k", RULES)
def test_crosscheck(k):
    f = F[(F.rule == k) & F.a.notna() & F.n.gt(0)]
    assert R[k]["matched"] == len(f)
    assert (f.net - f.b_gross).groupby(f.day).mean().mean() == pytest.approx(R[k]["tests"]["B"]["mean"])
    assert (f.net - f.a).groupby(f.day).mean().mean() == pytest.approx(R[k]["tests"]["A"]["mean"])
    assert f.future.groupby(f.day).mean().mean() == pytest.approx(
        R[k]["recipient"]["full"]["filing_rate"]
    )
    assert f.b_future.groupby(f.day).mean().mean() == pytest.approx(
        R[k]["control"]["full"]["filing_rate"]
    )
    assert not R[k]["watch"]
    changes = defaultdict(float)
    debit = defaultdict(float)
    for d, _, buy, sell, qty, cost, real in P[k]["trades"]:
        assert d < buy < sell and qty > 0 and qty % 100 == 0
        changes[sell] += real
        debit[buy] += cost
    cash = 1e6
    for d, liquid, stock, nav in P[k]["path"]:
        assert cash >= debit[d]
        cash += changes[d] - debit[d]
        assert abs(cash - liquid) < 1e-5 and abs(cash + stock - nav) < 1e-5
    r = json.loads((HERE / "attribution.json").read_text())[k]
    assert cash == pytest.approx(1e6 + r["profit"])
    assert r["filled"]["n"] == len(P[k]["trades"])
