import gzip
import json
from collections import defaultdict

import numpy as np
import pandas as pd
import pytest

from calendar192 import GAP, HERE

R = json.loads((HERE / "results.json").read_text())
BOOK = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))


def test_dates_and_concurrent_reports():
    t = pd.read_csv(HERE / "timing.csv", dtype={"code": str})
    z = pd.read_csv(HERE / "roster.csv", dtype={"code": str})
    assert len(t) == 2624 and len(z) == 2309 and z.eligible.sum() == 2116
    assert not z.duplicated(["day", "code"]).any()
    assert (t.announce_date <= t.day).all() and (t.avail_date <= t.buy).all()
    assert (t.loc[t.eligible, "time"].str.slice(0, 19) < t.loc[t.eligible, "buy"] + " 09:15:00").all()
    ok = t.groupby(["day", "code"]).eligible.any()
    assert ok.equals(z.set_index(["day", "code"]).eligible.sort_index())
    assert z.loc[z.eligible, "day"].min() == "2013-03-22"
    old = pd.read_csv(GAP / "events.csv", dtype={"code": str})
    mixed = old.merge(z[z.eligible], on=["day", "code"])
    assert mixed.dated.sum() == old.dated.sum() == 982
    assert mixed[~mixed.dated].code.tolist() == ["601838"]


def test_same_quotes_and_controls():
    x = pd.read_csv(HERE / "events.csv", dtype={"code": str})
    a = pd.read_csv(GAP / "events.csv", dtype={"code": str})
    overlap = x.merge(a, on=["day", "code"])
    assert len(overlap) == 983
    for c in ["net0", "net1", "gross0", "stress0", "status0", "n", "ctrl_net0", "ctrl_gross0"]:
        assert np.allclose(overlap[c + "_x"], overlap[c + "_y"], equal_nan=True)
    assert (x.new_day == ~x.day.isin(a.day)).all()


def test_counters():
    x = pd.read_csv(HERE / "events.csv", dtype={"code": str})
    u = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str})
    assert not u.duplicated(["key", "code"]).any()
    assert not set(zip(u.loc[~u.signal, "t"], u.loc[~u.signal, "j"])) & set(zip(x.t, x.j))
    ctrl = u[~u.signal].groupby("key")
    assert ctrl.size().max() <= 5
    assert np.allclose(ctrl.net0.mean(), x.loc[ctrl.size().index, "ctrl_net0"])
    for label, f in [("matched", x[x.n > 0]), ("new", x[(x.n > 0) & x.new_day])]:
        assert f.day.nunique() == R[label]["days"]
        assert (f.net0 - f.ctrl_gross0).groupby(f.day).mean().mean() == pytest.approx(
            R[label]["edge"]["mean"]
        )


@pytest.mark.parametrize("label", list(BOOK))
def test_account(label):
    a = BOOK[label]
    r = R["accounts"][label]
    f = pd.DataFrame(a["trades"], columns=["day", "code", "buy", "sell", "qty", "paid", "received"])
    assert not f.duplicated(["day", "code"]).any()
    assert (f.day < f.buy).all() and (f.buy < f.sell).all()
    assert f.groupby("buy").size().max() <= 5 and (f.qty % 100 == 0).all()
    debit = defaultdict(float, f.groupby("buy").paid.sum().to_dict())
    credit = defaultdict(float, f.groupby("sell").received.sum().to_dict())
    cash = nav = 1e6
    for d, b, e, v in a["path"]:
        assert debit[d] <= cash + 1e-6 and debit[d] <= 0.10 * nav + 1e-6
        cash += credit[d] - debit[d]
        nav = cash + e
        assert abs(cash - b) < 1e-5 and abs(v - nav) < 1e-5
    assert abs(nav - r["end"]) < 1e-5 and r["open"] == 0
    if label == "old":
        q = pd.read_csv(GAP / "orders.csv", dtype={"code": str})
        rows = q.merge(f, on=["code", "day", "buy", "sell", "qty"], validate="1:1")
        assert len(rows) == len(f) == len(q) == 847
        assert np.allclose(rows.paid, rows.cost) and np.allclose(rows.received - rows.paid, rows.pnl)
    if label == "main":
        z = pd.read_csv(HERE / "events.csv", dtype={"code": str})
        assert len(f.merge(z, on=["code", "day", "buy"], validate="1:1")) == len(f)


def test_account_attribution():
    stats = json.loads((HERE / "attribution.json").read_text())
    delta = R["accounts"]["main"]["end"] - R["accounts"]["old_dated"]["end"]
    assert sum(v["diff"] for v in stats["transactions"].values()) == pytest.approx(delta)
    assert stats["transactions"]["new_date"]["n"] == 184
