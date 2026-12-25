"""Unit boundaries and independent aggregation of the published order tape."""

import numpy as np
import pandas as pd
import pytest

from fetch211 import FROM, HERE, read, requests
from replay211 import assess, capacity, check, labels, price_check

# isort: split
from events209 import market

from stats211 import estimate


def bars():
    return [[lab, 100, 102, 96, 99, 100] for lab in labels(60)]


def test_checks():
    def verify(x, k="110000", op=100, vol=4000):
        return check(60, k, "d", x, (op, 99, vol))

    a = bars()
    assert verify(a)["shares"] == 1000
    assert verify(a, "123000", vol=400)["shares"] == 100
    assert verify(a, op=100.001)["status"] == "ok"
    assert verify(a, op=100.002)["status"] == "open"
    assert verify(a[:-1])["status"] == "labels"
    assert verify(a + a[-1:])["status"] == "labels"
    a[1][2] = 99
    assert verify(a)["status"] == "bar"
    assert verify(bars(), vol=3700)["status"] == "volume"
    assert verify(bars() + [["15:30", 99, 99, 99, 99, 15]])["status"] == "ok"


def test_capacity():
    assert capacity(170, 999, 5000, 1) == 0
    assert capacity(170, 999, 5000, 5) == 40
    assert capacity(170, 20000, 1000, 1) == 10
    assert capacity(170, 20000, 30000, 1) == 170


def test_shift_limits():
    a, b = "2024-01-03", "2024-01-10"
    rec = {
        "entry": a,
        "end": b,
        "net": 0.0,
        "buy": 100,
        "sell": 101,
        "cap": 105,
        "marks": [100] * 5,
        "status": "exit",
    }
    q = {"x": {"2024-01-02": (99, 100, 1)}}
    x = {"status": "ok", "price": 105, "high": 107, "low": 99, "shares": 100000}
    y = dict(x, price=106, low=102)
    p = {(60, "x", a): x, (60, "x", b): y}

    def run():
        return assess("x", rec, 60, p, q, 500)

    assert run()["allowed"]
    x["price"] = 105.001
    assert run()["both"] == run()["buy_only"] == 0
    assert run()["sell_only"] > 0 and run()["worst"] < 0
    y["price"] = 80
    assert run()["status"] == "floor"
    y["status"] = "volume"
    assert run()["status"] == "incomplete"
    assert assess("x", {"gross": 0}, 60, {}, q)["shift"] == 0


def test_date_weighting():
    dates = [f"2024-{i:02d}-02" for i in range(1, 11)] + ["2024-01-02"] * 9
    x = pd.DataFrame(
        {
            "entry": dates,
            "opening": 0.0,
            "delayed": [1] + [0] * 9 + [1] * 9,
            "original": 0.0,
            "shift": 0.0,
            "control_original": 0.0,
            "control_shift": 0.0,
        }
    )
    result = estimate(x)
    assert result["means"]["delayed"] == pytest.approx(0.1)
    assert result["drop_top5"] == 0.0


@pytest.fixture(scope="module")
def tape():
    return (
        pd.read_csv(HERE / "targets.csv", dtype={"code": str}),
        pd.read_csv(HERE / "peers.csv", dtype={"code": str}),
        read(HERE / "results.json"),
    )


def test_sources(tape):
    t, p, _ = tape
    data = requests()
    assert len(data) == 415
    assert set(t[t.scale == 60].uid) == set(data)
    assert len(p) == 279 * 5 + 136 * 3
    groups = p.groupby("uid").code.agg(set)
    for uid, (r, _, m) in data.items():
        assert set(m) == groups[uid] | {r.code}
    assert len(t) == sum(
        r.entry >= d for r, _, _ in data.values() for d in FROM.values()
    )


@pytest.mark.parametrize("scale", [60, 15, 5])
def test_amounts(tape, scale):
    t, _, s = tape
    z = t[(t.scale == scale) & (t.status == "ok")]
    for leg in ["R", "M", "MR"]:
        a = z[z.leg.isin(list(leg))]
        r = s[str(scale)][leg]
        np.testing.assert_allclose(
            a.qty * (a.open_sell * 0.9985 - a.open_buy * 1.0015),
            a.pnl,
            atol=1e-6,
            rtol=0,
        )
        pnl = a.qty * (a.later_sell * 0.9985 - a.later_buy * 1.0015)
        np.testing.assert_allclose(
            np.where(a.allowed, pnl, 0), a.both, atol=1e-6, rtol=0
        )
        assert abs(r["both"] - a.both.sum()) < 1e-5
        assert abs(r["both"] - r["pnl"] - r["buy"] - r["sell"] + r["missed"]) < 1e-5
        for pct in (1, 5):
            size = np.floor(np.minimum(a.buy_volume, a.sell_volume) * pct / 1000) * 10
            np.testing.assert_array_equal(
                a[f"qty{pct}"], np.where(a.allowed, np.minimum(size, a.qty), 0)
            )


def test_pairs(tape):
    t, p, s = tape
    controls = p.groupby("uid")["shift"].agg(["count", "mean", "size"])
    good = controls[controls["count"] == controls["size"]]
    for leg in ["M", "R", "MR"]:
        a = t[(t.scale == 60) & (t.status == "ok") & t.leg.isin(list(leg))].set_index(
            "uid"
        )
        z = a.join(good, how="inner")
        np.testing.assert_allclose(z["mean"], z.control_shift, atol=1e-10, rtol=0)
        r = s["60"][leg]["paired"]
        assert r["n"] == len(z)
        assert (z["shift"] - z["mean"]).groupby(z.entry).mean().mean() == pytest.approx(
            r["means"]["delayed"]
        )


def test_bar_archive():
    q = market()[1]
    z = read(HERE / "bars.json.gz")
    x, _ = price_check(z, q)
    assert len(x) == len(pd.read_csv(HERE / "checks.csv"))
    for (s, k, d), r in x.items():
        if r["status"] != "ok":
            continue
        raw = z[f"{s}-{k}"]["days"][d]
        assert r["price"] == raw[1][1]
        assert abs(raw[0][1] - q[k][d][0]) <= 0.001001
        assert abs(r["ratio"] - 1) <= 0.050001


def test_vendor(tape):
    t, _, _ = tape
    cache = read(HERE / "vendor.json.gz")
    tx = {
        (k, r[0]): float(r[1])
        for k, batches in cache.items()
        for item in batches
        for r in item["rows"]
    }
    rows = pd.read_csv(HERE / "vendor_check.csv", dtype={"code": str}).set_index("uid")
    for r in t[t.scale == 60].itertuples():
        if (r.code, r.entry) in tx and (r.code, r.end) in tx:
            alt = r.qty * (tx[r.code, r.end] * 0.9985 - tx[r.code, r.entry] * 1.0015)
            assert rows.loc[r.uid, "alt"] == pytest.approx(alt, abs=1e-6)
        else:
            assert pd.isna(rows.loc[r.uid, "alt"])
    assert rows.missed.sum() == 43


def test_fine(tape):
    t, _, _ = tape
    bars = read(HERE / "bars.json.gz")
    rows = pd.read_csv(HERE / "fine.csv", dtype={"code": str})
    for (coarse, fine), x in rows.groupby(["coarse", "fine"]):
        a = t[(t.scale == coarse) & t.allowed.eq(True)].set_index("uid")
        b = t[(t.scale == fine) & (t.status == "ok")]
        assert set(x.uid) == set(a.index) & set(b.uid)
        for v in x.itertuples():
            assert (
                v.end_label
                == {(60, 5): "10:35", (60, 15): "10:45", (15, 5): "09:50"}[coarse, fine]
            )
            for day, frac in [(v.entry, v.buy_share), (v.end, v.sell_share)]:
                seg = next(
                    p
                    for p in bars[f"{fine}-{v.code}"]["days"][day]
                    if p[0] == v.end_label
                )
                assert frac * seg[-1] * (
                    10 if v.code.startswith("11") else 1
                ) == pytest.approx(a.loc[v.uid, "qty"])
            assert v.worst <= v.both + 1e-6


def test_years(tape):
    t, _, s = tape
    y = read(HERE / "cross.json")["leave_out"]
    for leg in y:
        a = t[t.leg.isin(list(leg)) & (t.scale == 60) & (t.status == "ok")]
        for year, result in y[leg].items():
            assert result["profit"] + a[
                a.entry.str.startswith(year)
            ].both.sum() == pytest.approx(s["60"][leg]["both"])
