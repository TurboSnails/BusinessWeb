import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from book223 import inputs, replicate, run
from compare223 import bootstrap, data

HERE = Path(__file__).resolve().parent
days = ["2024-04-01", "2024-04-02", "2024-04-03", "2024-04-08"]


def sample(leg="N", code="123001", a=0, b=2, size=1):
    return {
        "leg": leg,
        "code": code,
        "entry": days[a],
        "end": days[b],
        "size": size,
        "cap": 100,
        "buy": 100,
        "sell": 101,
        "marks": [100] * (b - a),
    }


def obj(filename):
    return json.loads((HERE / filename).read_text())


def test_original():
    r, _ = inputs()
    assert replicate(r) == obj("books.json")["original"]


def test_same_open_miss_still_uses_reservation():
    row = sample()
    row.pop("buy")
    f, _ = run(days, [sample("M"), row, sample("M", "123002")], "NM", 15, None)
    assert f.status.tolist() == ["no_fill", "same_open", "fill"]
    f, _ = run(days, [row, sample("M")], "MN", 15, None)
    assert f.leg.tolist() == ["M", "N"] and f.status.tolist() == ["fill", "same_open"]


def test_hold_handoff():
    for i, status in [(1, "held"), (2, "handoff")]:
        f, _ = run(days, [sample(), sample("M", a=i, b=3)], "NM", 15, None)
        assert f.status.tolist() == ["fill", status]


def test_proceeds():
    rows = [sample(code=str(i), size=i) for i in range(10)]
    rows.extend([sample("M", code="2", a=2, b=3), sample("M", code="10", a=2, b=3)])
    f, d = run(days, rows, "NM", 15, None)
    assert f.code.iloc[0] == "9"
    assert f.status.tail(2).tolist() == ["cash", "handoff"]
    assert f.qty.iloc[0] == 990
    assert d.cash.iloc[0] == pytest.approx(1e6 - 10 * 990 * 100 * 1.0015)
    assert d.nav.iloc[-1] == pytest.approx(1e6 + 9900 * (101 * 0.9985 - 100 * 1.0015))


def test_overnight_and_fund():
    f, d = run(days, [sample(b=3)], "N", 15, {days[0]: 10, days[-1]: 11})
    assert f.carry[0] == pytest.approx(f.cost[0] * 0.02 * 7 / 365)
    assert f.benchmark[0] == pytest.approx(0.1 * f.cost[0])
    assert d.value[3] == 0


def test_shared():
    x = pd.read_csv(HERE / "shared.csv.gz")
    assert len(x) == 1141 and x.code.nunique() == 287
    assert not x.duplicated(["code", "day"]).any()
    assert np.allclose(
        x.common_gross, (x.out_N - x.open_N) * np.minimum(x.qty_N, x.qty_M)
    )
    for k in "NM":
        assert np.allclose(
            x["pnl_" + k] + x["fees_" + k], x["qty_" + k] * (x.out_N - x.open_N)
        )


def test_ledger_bridge():
    f = pd.read_csv(HERE / "conflicts.csv")
    books = obj("books.json")
    g = lambda k: books["all_15_" + k]["profit"]
    assert f.delta.sum() == pytest.approx(g("NM") - g("M") - g("N"))


def test_aggregate():
    t, d = data()
    books = obj("books.json")
    audit = obj("audit.json")
    assert len(audit["accounts"]) == 24
    for k, r in audit["accounts"].items():
        a = d[d.book == k]
        assert a.value.iloc[-1] == 0 and a.cash.min() >= 0
        assert r["error"] < 1e-6 and r["profit"] == pytest.approx(books[k]["profit"])
        assert t[t.book == k].pnl.sum() == pytest.approx(r["profit"])
        assert sum(books[k]["annual"].values()) == pytest.approx(r["profit"])
        assert a.nav.iloc[-1] - 1e6 == pytest.approx(r["profit"])


def test_bootstrap():
    v = bootstrap(np.array([0.0, 1.0, 2.0]), np.array([[0, 1, 2], [2, 0, 1]]))
    assert v["interval"] == [1, 1] and v["mean"] == 1


def test_months():
    f = pd.read_csv(HERE / "months.csv")
    r = obj("comparison.json")["months"]
    for (period, bp), g in f.groupby(["period", "bp"]):
        assert len(g) == (80 if period == "all" else 35)
        for k in ["NM", "MN"]:
            for leg in "NM":
                a = r[f"{period}_{bp}_{k}-{leg}"]
                assert a["raw"]["total"] == pytest.approx((g[k] - g[leg]).sum())
                assert a["_ex"]["total"] == pytest.approx(
                    (g[k + "_ex"] - g[leg + "_ex"]).sum()
                )


def test_hour():
    x = obj("audit.json")["execution"]["recent_15_NM"]
    assert x["matched"] == 138 and x["n"] == 139
    assert x["net"] - x["missed_pnl"] + x["change"] == pytest.approx(x["late"])


def test_view():
    html = (HERE / "viewer.html").read_text()
    assert "__PAYLOAD__" not in html and "https://" not in html
    payload = json.loads(html.split("const data=")[1].split(";")[0])
    assert len(payload) == 24 and len(payload["all_15_NM"]["rows"]) == 1268
