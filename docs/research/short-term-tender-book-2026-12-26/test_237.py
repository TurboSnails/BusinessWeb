import gzip
import json
from copy import deepcopy

import numpy as np
import pandas as pd
import pytest

from fetch237 import HERE, read
from run237 import acceptance, forecast, predict, select, table


def csv(file):
    return pd.read_csv(HERE / file, dtype={"code": str, "id": str})


def test_cap_and_loss():
    assert acceptance(0) == acceptance(0.9) == 1
    assert acceptance(2) == 0.5
    assert not select(0.4, 110, 100)[1]
    assert select(0.6, 110, 100)[1]
    assert select(None, 110, 100) == (None, False)
    assert select(0.6, 100, np.nan) == (None, False)


def test_no_same_day_in_history():
    hist = [{"end": str(i), "late": i, "load": 3 * i} for i in [1, 2, 3, 4]]
    assert "predicted" not in forecast(hist, "3", 0)
    assert forecast(hist, "4", 0)["predicted"] == 0.5


def test_changing_own_future_never_changes_decision():
    records = read()["records"]
    days = sorted(table("curves.csv.gz", ["date"]).date.unique())
    terms = table("calendar.csv.gz").set_index("id")
    expected = predict(records, terms, days).set_index("id")
    for i, r in enumerate(records):
        edited = deepcopy(records)
        key = expected.loc[r["id"], "asof"]
        for v in edited[i]["daily"]:
            if v["aoDate"] > key:
                v["allShares"] = 10**11
        new = predict(edited, terms, days).set_index("id")
        pd.testing.assert_series_equal(expected.loc[r["id"]], new.loc[r["id"]])


def test_daily_and_final():
    daily = csv("daily.csv")
    assert len(daily) == 673 and not daily.duplicated(["id", "aoDate"]).any()
    rebuilt = (
        (daily.todayShareTotal - daily.todayWithdrawShare).groupby(daily.id).cumsum()
    )
    np.testing.assert_array_equal(rebuilt, daily.allShares)
    a = csv("forecast_audit.csv")
    assert len(a) == 29 and list(a[a.shares != a.exchange].code) == ["600239"]
    assert a.predicted.count() == 26 and a.eligible.sum() == 13
    assert (a.loc[a.eligible, "spot"] == 1).all()


def test_decisions_do_not_have_settlement_fields():
    a = csv("decisions.csv")
    assert not {"net", "actual", "final_load", "result_id", "shares", "pnl"} & set(
        a.columns
    )
    assert (a["asof"] < a.day).all() and (a.day < a.end).all()
    assert (a.latest_prior.dropna() < a.loc[a.latest_prior.notna(), "day"]).all()


def test_main():
    b = csv("trades.csv")
    stats = json.loads((HERE / "results.json").read_text())
    assert not stats["watch"]
    for k, s in stats["scenarios"].items():
        v = b[b.scenario == k]
        w = v[v["take"]]
        assert s["n"] == len(v) == 13 and s["filled"] == len(w) == 6
        assert s["net"] == pytest.approx(w.net.sum() / 13)
        assert s["test"]["mean"] == pytest.approx(-v[~v["take"]].net.sum() / 13)
        assert s["pnl"] == pytest.approx(s["selected_cash"] - 1e6)
        assert s["pnl"] == pytest.approx(w.pnl.sum())


def test_cash():
    f = csv("cash.csv.gz")
    assert f.cash.min() >= 0 and f.unsettled_cost.min() > -1e-6
    assert (f.groupby(["scenario", "rule"]).unsettled_cost.last().abs() < 1e-6).all()


def test_checks():
    f = csv("attribution.csv")
    np.testing.assert_allclose(f.iloc[:, 3:-1].sum(axis=1), f.net, atol=1e-10)
    s = csv("sensitivity.csv")
    assert list(s[s.changed].id) == ["1207404413"]


def test_settlement():
    d = csv("timing.csv")
    assert (d.shifted > d.done_by).all() and (d.shifted >= d.planned).all()
    assert (d.shifted != d.planned).sum() == 3
    assert (d[d["take"]].shifted == d[d["take"]].planned).all()
    with gzip.open(HERE / "notices.json.gz", "rt") as f:
        docs = json.load(f)
    with gzip.open(HERE / "transfer.json.gz", "rt") as f:
        docs.extend(json.load(f)["docs"])
    assert len(docs) == 26 and all(r["chars"] and len(r["sha256"]) == 64 for r in docs)
    assert set(d.clear) | set(d.evidence) == {
        "https://static.cninfo.com.cn/" + r["path"] for r in docs
    }
