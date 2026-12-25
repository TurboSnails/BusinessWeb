import gzip
import json

import numpy as np
import pandas as pd
import pytest
from newcb195 import HERE, Market, assign, decode, flag, limit, peers, ticket
from stats195 import account, holm
from stats195 import test_mean as infer


def fixture_market():
    m = Market.__new__(Market)
    m.days = pd.bdate_range("2022-08-02", periods=30).strftime("%F").tolist()
    m.ix = {d: i for i, d in enumerate(m.days)}
    m.q = {"a": {d: (100.0, 100.0, 1) for d in m.days}}
    return m


def test_decode():
    assert list(decode([None, 2000, None, -10], 100)) == [None, 20, None, 19.9]
    assert flag("", (10, 11, 0), (11, 10)) == "missing_sina"
    assert flag("", (10, 11, 1), (12, 10)) == "close_conflict"
    assert flag("", (10, 11, 1), (11, None)) == "missing_parity"


def test_equalities():
    assert assign("2022-08-01", 100, 97, 100) == ["A5", "D5", "W5", "P5", "R10"]
    assert assign("2022-08-01", 97, 97, 100) == ["A5", "D5", "P5", "R10"]
    assert assign("2022-07-29", 100, 157.3, 115) == ["A5", "R10"]
    assert assign("2022-08-01", 100, 157.3, 115) == ["A5", "H5", "R10"]
    assert ticket(100.123)[0] == 105.129
    assert limit(101.234, "buy") == 121.481


def test_two_distances():
    book = {str(i): (110 + i, 80) for i in range(6)}
    book["x"] = (115.0, 80.0)
    a, b = peers(book, "x", set(book) - {"x"})
    assert a == list("01234") and b == list("54321")


@pytest.mark.parametrize(
    ("op", "status"), [(120, "up"), (105.001, "over"), (105, "filled")]
)
def test_entry_cap(op, status):
    m = fixture_market()
    m.q["a"][m.days[1]] = (op, 103.0, 3)
    x = m.trade("a", m.days[0])
    assert x["status"] == status
    if status != "filled":
        assert x["net"] == x["stress"] == 0
    else:
        assert x["sell_day"] == m.days[6] and len(x["marks"]) == 5
        assert x["net"] == pytest.approx(100 * 0.9985 / (105 * 1.0015) - 1)


def test_halts_and_lower_limit():
    m = fixture_market()
    del m.q["a"][m.days[6]]
    m.q["a"][m.days[7]] = (80.0, 85.0, 2)
    x = m.trade("a", m.days[0])
    assert x["status"] == "late" and x["wait"] == 2 and x["marks"][-2:] == [100, 85]
    for d in m.days[7:]:
        del m.q["a"][d]
    y = m.trade("a", m.days[0])
    assert y["status"] == "zero" and y["wait"] == 10 and y["net"] == -1


def test_delay_and_close():
    m = fixture_market()
    m.q["a"][m.days[1]] = (110, 103, 8)
    m.q["a"][m.days[2]] = (108, 107, 9)
    m.q["a"][m.days[12]] = (100, 121, 9)
    x = m.trade("a", m.days[0], True, 1)
    assert x["quote"] == 107 and x["ref"] == 103 and x["sell"] == 121
    assert m.trade("a", m.days[0])["qty"] == 0
    assert m.trade("a", m.days[0], True)["quote"] == 103


def test_calendar_hac():
    cal = np.arange(48)
    x = pd.Series([0.1, 0.2, -0.1, 0.3], index=[0, 1, 2, 47])
    r = infer(x, cal)
    g = x.reindex(cal).sub(x.mean()).fillna(0).to_numpy()
    weights = np.maximum(1 - np.abs(cal[:, None] - cal[None, :]) / 21, 0)
    assert r["t"] == pytest.approx(x.sum() / np.sqrt(g @ weights @ g))
    assert r["p"] == 1
    assert holm({"a": 0.01, "b": 0.011, "c": 0.9}) == {"a": 0.03, "b": 0.03, "c": 0.9}


def test_no_sale_cash_and_no_replacement():
    m = fixture_market()

    def item(i, d, miss=False):
        k = str(i)
        x = m.trade("a", m.days[d])
        x["code"] = k
        if miss:
            x["qty"] = 0
        return ({"code": k, "size": 20 - i}, {"main": {k: x}})

    a = account([item(i, 0) for i in range(10)] + [item(10, 5)], m.days)
    assert a["buys"] == 10 and a["missed"] == ["10"]
    b = account([item(i, 0, miss=i == 0) for i in range(11)], m.days)
    assert b["buys"] == 9 and b["missed"] == ["10"]


def test_real_signals():
    raw = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
    assert len(raw) == len({r["code"] for r in raw}) == 762
    market = Market()
    bydate = {d: i for i, d in enumerate(market.days)}
    for r in raw:
        if r["status"] != "ok":
            continue
        k, d = r["code"], r["date"]
        assert market.info[k]["listed"] == d
        for col in ["a", "b"]:
            assert len(set(r[col])) == 5 and k not in r[col]
            for peer in r[col]:
                item = market.info[peer]
                assert (pd.Timestamp(d) - pd.Timestamp(item["issue"])).days <= 300
                assert item["listed"] <= market.days[bydate[d] - 20]
                assert not item["call"] or item["call"] > d
        for n, h in [("five", 5), ("ten", 10)]:
            for x in r[n]["main"].values():
                assert bydate[x["buy_day"]] == bydate[d] + 1
                if x["qty"]:
                    assert bydate[x["sell_day"]] == bydate[d] + 1 + h + x["wait"]
                    assert x["stress"] <= x["net"] <= x["gross"]


def test_bootstrap_against_explicit_blocks():
    dates = np.arange(55)
    y = pd.Series(np.sin(dates / 4) + 0.04, index=dates).drop([1, 5, 9, 24, 30, 34])
    result = infer(y, dates)
    starts = np.random.default_rng(195).integers(0, len(dates), size=(9999, 3))
    indices = ((starts[:, :, None] + np.arange(21)) % len(dates)).reshape(9999, -1)[
        :, : len(dates)
    ]
    centered = y.reindex(dates).to_numpy() - y.mean()
    replicas = np.nanmean(centered[indices], axis=1)
    assert result["valid_blocks"] == 9999
    assert result["p"] == pytest.approx((1 + np.sum(replicas >= y.mean())) / 10000)


def test_separate_parity_and_premium():
    from attribute195 import components

    gross, parity, other = components({"quote": 120.0, "sell": 121.0}, 100.0, 110.0)
    assert gross == pytest.approx(1 / 120)
    assert parity == pytest.approx(0.1)
    assert other == pytest.approx(-0.1 + 1 / 120)


def test_attribution_totals():
    data = json.loads((HERE / "attribution.json").read_text())
    result = json.loads((HERE / "results.json").read_text())["R10"]
    assert data["n"] + sum(data["excluded"].values()) == result["n"]
    assert data["pnl"] == pytest.approx(result["account"]["nav"] - 1e6)
    assert data["pnl"] == pytest.approx(sum(data["venue"].values()))
    assert data["pnl"] == pytest.approx(sum(data["calendar"].values()))
    assert data["pnl"] == pytest.approx(data["pnl_ex10"] + sum(data["top10"].values()))
    for name in ["new", "a", "b"]:
        q = data["means"]
        assert q[name + "_gross"] == pytest.approx(
            q[name + "_other"] + q[name + "_parity"]
        )


def test_later_bonds_only(monkeypatch):
    import newcb195
    from replay195 import FINAL, FIRST, LAST, QUOTES, calendar

    def forbid_stocks():
        raise AssertionError("post-period must use bond dates only")

    monkeypatch.setattr(newcb195, "calendar", forbid_stocks)
    ds = calendar()
    m = Market(
        start=FIRST, end=LAST, cut=FINAL, quotes=QUOTES, days=ds, n=174, prefix="later_"
    )
    saved = json.loads(gzip.decompress((HERE / "later_events.json.gz").read_bytes()))
    a = m.signals()
    assert len(a) == len(saved) == 174
    assert all(FIRST <= r["date"] <= LAST for r in saved)
    for r, x in zip(a, saved, strict=True):
        assert r["code"] == x["code"] and r["status"] == x["status"]
        for field in ("a", "b", "rules"):
            assert r.get(field) == x.get(field)
    old = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
    assert not {r["code"] for r in old}.intersection(r["code"] for r in saved)


def test_later_access():
    rows = pd.read_csv(HERE / "later_access.csv")
    result = json.loads((HERE / "later_results.json").read_text())["R10"]
    assert len(rows) == result["n"]
    assert (rows[rows.buy == 0].net == 0).all()
    assert set(rows[rows.over_net.notna()].status) == {"over"}
    assert rows.groupby("date").net.mean().mean() == pytest.approx(result["avg"]["net"])
    assert rows.buy.mean() == pytest.approx(result["fill"])


@pytest.mark.parametrize("prefix", ["", "later_"])
def test_execution_traces(prefix):
    trace = json.loads(
        gzip.decompress((HERE / (prefix + "execution.json.gz")).read_bytes())
    )
    days = json.loads((HERE / (prefix + "calendar.json")).read_text())
    prices = json.loads(
        gzip.decompress((HERE / (prefix + "quotes.json.gz")).read_bytes())
    )
    selected = json.loads(
        gzip.decompress((HERE / (prefix + "events.json.gz")).read_bytes())
    )
    for r in selected:
        if r["status"] != "ok":
            continue
        k = r["code"]
        first = r["ten"]["main"][k]
        x = trace["orders"][k]
        if not first["qty"]:
            assert x["status"] == "prior"
        if x["qty"]:
            assert first["qty"] > 0 and x["quote"] <= first["cap"] + 1e-9
            assert days.index(x["buy_day"]) == days.index(r["date"]) + 2
            assert days.index(x["sell_day"]) >= days.index(x["buy_day"]) + 10
            p = {d: o for d, o, c, v in prices[k] if min(o, c, v) > 0}
            assert x["quote"] == p[x["buy_day"]] and x["sell"] == p[x["sell_day"]]
            assert x["net"] == pytest.approx(
                x["sell"] * 0.9985 / (x["quote"] * 1.0015) - 1
            )
