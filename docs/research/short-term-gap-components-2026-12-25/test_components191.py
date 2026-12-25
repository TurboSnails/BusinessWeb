import json

import numpy as np
import pandas as pd
import pytest

from components191 import HERE, NAMES, OLD, original, pack
from stats191 import decompose, publication


def test_multiple_reports():
    x = pd.DataFrame(
        {
            "t": [2] * 6,
            "j": [1, 1, 2, 2, 3, 3],
            "score": [0.8, 1.0, np.nan, 0.6, 1.01, 0.0],
            "record": ["between", "early", "early", "late", "absent", "late"],
        }
    )
    assert pack(x).scored.tolist() == [True, False, False]
    assert publication(x).to_numpy().tolist() == [[True, True], [True, False], [False, False]]


def test_decomposition():
    x = pd.DataFrame({"r": [0.05, -0.01], "mid_r": [0.01, 0.04], "ctrl_r": [0.0, 0.02]})
    d = decompose(x, "r")
    assert np.allclose(d.A_M, [0.04, -0.05])
    assert np.allclose(d.M_C, [0.01, 0.02])


def test_intermediate():
    u = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str})
    x = original()
    v = pd.read_csv(HERE / "reports.csv", dtype={"code": str})
    assert (u.t.to_numpy() == x.t.to_numpy()[u.key]).all()
    assert not set(zip(u.t, u.code)) & set(zip(x.t, x.code))
    assert (u.gap >= 0.02).all() and (u.intra >= 0).all()
    assert (v.avail_date <= v.buy).all() and (v.report_period < v.announce_date).all()
    s = u[u.kind == "S"][["t", "j"]].drop_duplicates()
    assert s.merge(v, on=["t", "j"]).score.le(1).all()
    assert not u.duplicated(["kind", "key", "j"]).any()
    assert u.groupby(["kind", "key"]).size().max() <= 5
    values = u.groupby(["t", "j"])[["net0", "net1", "stress0", *NAMES]].nunique()
    assert (values == 1).all().all()


@pytest.mark.parametrize("kind", ["S", "B"])
@pytest.mark.parametrize("dated", [True, False])
def test_rebuild_without_merge(kind, dated):
    u = pd.read_csv(HERE / "pairs.csv.gz")
    x = original()
    v = pd.read_csv(HERE / "timing.csv")
    timing = {
        (t, j): (all if kind == "S" else any)(rows.record.isin(["early", "between"]))
        for (t, j), rows in v.groupby(["t", "j"])
    }
    daily = {}
    for key, group in u[u.kind == kind].groupby("key"):
        r = x.loc[key]
        if not r.n or (dated and r.record not in ("early", "between")):
            continue
        net = [a.net0 for a in group.itertuples() if not dated or timing[a.t, a.j]]
        if net:
            daily.setdefault(r.day, []).append([r.net0, np.mean(net), r.ctrl_net0])
    z = json.loads((HERE / "results.json").read_text())[kind + ("_dated" if dated else "")]
    assert z["n"] == sum(len(a) for a in daily.values())
    assert z["days"] == len(daily)
    assert np.allclose(
        np.mean([np.mean(a, axis=0) for a in daily.values()], axis=0),
        [z["avgs"]["net0"][k] for k in ("A", "M", "C")],
    )
    assert z["account"]["n"] <= len(pd.read_csv(OLD / "orders.csv"))
