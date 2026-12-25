from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest
from measure198 import complete, split
from path198 import AUDIT, FEE, HERE, account, attempt, position, read


def setup_prices():
    ds = [(date(2024, 1, 1) + timedelta(days=i)).isoformat() for i in range(25)]
    return ds, dict.fromkeys(ds, (100.0, 100.0))


def test_lag_admission_and_price():
    ds, q = setup_prices()
    q[ds[2]] = (105.0, 106.0)
    assert attempt(q, ds, 0, False) == ("filled", 105.0)
    assert attempt(q, ds, 0, True) == ("filled", 105.0)
    q[ds[3]] = (105.001, 100.0)
    assert attempt(q, ds, 0, True)[0] == "over"
    q[ds[2]] = (105.001, 105.0)
    q[ds[3]] = (95.0, 95.0)
    assert "buy" not in position(q, ds, 0, late=True)
    q[ds[1]] = (100.0, 106.0)
    assert attempt(q, ds, 0, True)[0] == "prior"


def test_ceiling():
    ds, q = setup_prices()
    q[ds[2]] = (100.0, 80.0)
    q[ds[3]] = (96.0, 90.0)
    assert attempt(q, ds, 0, True)[0] == "ceiling"
    q[ds[3]] = (95.999, 90.0)
    assert attempt(q, ds, 0, True) == ("filled", 96.0)


def test_parts():
    ds, q = setup_prices()
    q[ds[2]] = (103.0, 109.0)
    q[ds[3]] = (105.0, 107.0)
    q[ds[12]] = (113.0, 109.0)
    x = position(q, ds, 0)
    z = split(x)
    cost = 103 * (1 + FEE)
    assert z["intraday"] == pytest.approx(8 / cost)
    assert z["overnight"] == pytest.approx(2 / cost)
    assert z["day1"] == pytest.approx(2 / cost)
    assert z["fees"] == pytest.approx(-216 * FEE / cost)
    assert z["net"] == pytest.approx(113 * (1 - FEE) / cost - 1)
    lag = position(q, ds, 0, late=True)
    assert len(lag["marks"]) == 9 and lag["end"] == x["end"]
    assert lag["net"] == pytest.approx(113 * (1 - FEE) / (105 * (1 + FEE)) - 1)


def test_missing_and_postponement():
    ds, q = setup_prices()
    del q[ds[3]]
    assert attempt(q, ds, 0, True)[0] == "missing"
    q[ds[4]] = (104.0, 100.0)
    q[ds[12]] = (80.0, 83.0)
    q[ds[13]] = (87.0, 88.0)
    x = position(q, ds, 0, 0.0)
    assert x["gaps"] == 1 and x["end"] == ds[13]
    assert x["parts"][1] == pytest.approx([0, 0.04])
    assert x["extra"] == pytest.approx(0.07)
    assert x["net"] == pytest.approx(-0.13)


def test_last_visible_mark():
    ds, q = setup_prices()
    q[ds[11]] = (100.0, 108.0)
    for d in ds[12:]:
        del q[d]
    pos = position(q, ds, 0, 0.0)
    assert pos["marked"] and pos["sell"] == 108.0
    assert pos["net"] == pytest.approx(0.08)
    assert pos["extra"] == 0.0


def test_no_cash_recycling():
    ds, q = setup_prices()
    x = position(q, ds, 0, late=True)
    orders = [x | {"size": 1, "code": str(k)} for k in range(10)]
    orders.append(x | {"entry": ds[12], "end": ds[21], "code": "x", "size": 100})
    assert account(ds, orders, 15)["skipped"] == ["x"]


def test_source_reconciliation():
    detail = read(HERE / "flows.json.gz")
    old = read(AUDIT / "book.json.gz")["all"]["15"]
    ref = {r["code"]: r for r in read(AUDIT / "trades.json.gz")}
    assert len(detail) == 776 and sum(map(complete, detail.values())) == 742
    assert len({r["date"] for r in old["orders"]}) == 602
    for r in old["orders"]:
        u = detail[r["code"]]
        assert r == u["order"]
        assert r["pnl"] == pytest.approx(u["base"]["net"] * r["cost"])
        assert set(ref[r["code"]]["controls"]) == {v["code"] for v in u["peers"]}
        assert np.mean(
            [p["base"].get("net", 0.0) for p in u["peers"]]
        ) == pytest.approx(ref[r["code"]]["matched_mark"])


def test_aggregation():
    df = pd.read_csv(HERE / "contributions.csv")
    z = read(HERE / "results.json")
    for name in ("new", "peer", "edge"):
        a = df[
            [name + "_" + k for k in ["intraday", "overnight", "fees", "extra"]]
        ].sum(axis=1)
        assert np.allclose(a, df[name + "_net"])
    assert np.allclose(df.new_net - df.peer_net, df.edge_net)
    assert np.allclose(df.lag - df.new_net, df.repriced + df.lost_missed)
    assert np.allclose(
        df.edge_day1 + df.edge_rest, df.edge_intraday + df.edge_overnight
    )
    assert df.groupby("date").edge_net.mean().mean() == pytest.approx(
        z["all"]["avg"]["edge_net"]
    )
    assert z["all"]["amount"]["new_net"] == pytest.approx(
        z["accounts"]["15"]["base"]["profit"]
    )
    assert df.nlargest(78, "pnl").pnl.sum() + z["misses"]["10"][
        "worst"
    ] == pytest.approx(df.pnl.sum())


def test_delayed_ledger():
    x = read(HERE / "delayed.json.gz")
    z = read(HERE / "results.json")
    entries = {v["code"]: v for v in x["signals"]}
    for fee, b in x["accounts"].items():
        costs = {}
        sales = {}
        f = int(fee) / 10000
        for order in b["orders"]:
            r = entries[order["code"]]
            paid = order["qty"] * r["buy"] * (1 + f)
            costs[r["entry"]] = costs.get(r["entry"], 0) + paid
            sales[r["end"]] = sales.get(r["end"], 0) + order["qty"] * r["sell"] * (
                1 - f
            )
        balance = 1e6
        for day, cash, mv, nav in b["path"]:
            assert balance >= costs.get(day, 0)
            balance += sales.get(day, 0) - costs.get(day, 0)
            assert abs(cash - balance) < 1e-6 and nav == pytest.approx(cash + mv)
        assert balance - 1e6 == pytest.approx(z["accounts"][fee]["late"]["profit"])
