import json

import numpy as np
import pandas as pd
import pytest
from run324 import HERE, RULES, bucket, old, sample
from titles324 import classify, mark, previous, source


def read(name):
    return pd.read_csv(HERE / name, dtype={"code": str, "news": str, "lastNews": str})


def test_labels():
    assert classify("Positive Profit Alert") == "P"
    assert classify("Profit Warning") == "W"
    for s in [
        "Positive profit warning",
        "Profit warning and profit alert",
        "Clarification of Profit Warning",
        "Profit Warning of a subsidiary",
    ]:
        assert classify(s) is None
    assert list(bucket(np.array([-0.03, -0.029, 0.029, 0.03]))) == [-1, 0, 0, 1]


def test_clock():
    days = pd.bdate_range("2020-01-03", periods=3)
    stamps = pd.to_datetime(
        ["2020-01-03 " + x for x in ["08:59", "09:00", "15:59", "16:00"]]
        + ["2020-01-04 09:00"]
    )
    x = pd.DataFrame({"time": stamps, "code": list("abcde"), "kind": "P"})
    z, omit = mark(x, days, old.release)
    assert (
        z.t.tolist() == [0, 1, 1] and omit[0] == set("abc") and omit[1] == set("bcde")
    )


def test_prior_boundaries():
    now = pd.Timestamp("2017-02-01 12:00")
    a = pd.DataFrame(
        {
            "time": [now - pd.Timedelta(days=t) for t in (-1, 0, 120, 121)],
            "code": "x",
            "kind": "P",
            "news": list("abcd"),
        }
    )
    a["day"] = now.normalize()
    z = previous(a, a.iloc[[1]])
    assert z.lastNews.iloc[0] == "c" and z.nAlerts.iloc[0] == 1


def test_samples():
    v = read("events.csv.gz")
    assert not v.duplicated(["code", "day"]).any()
    assert (
        pd.to_datetime(v.time) < pd.to_datetime(v.day) + pd.Timedelta(hours=9)
    ).all()
    assert sample(v).news.tolist() == read("sample.csv").news.tolist()
    s = read("prior.csv")
    docs = read("documents.csv")
    assert set(docs.news) == set(s.lastNews.dropna()) | set(sample(v).news)
    assert docs.sha256.str.len().eq(64).all()
    assert s.nAlerts.gt(0).sum() == 33 and len(s) == 178
    for col in ("net0", "main"):
        assert s[col + "Share"].sum() == pytest.approx(
            s.groupby("day")[col].mean().mean()
        )


def test_controls():
    a = read("events.csv.gz")
    p = read("pairs.csv.gz")
    c = p[~p.signal]
    assert not c.duplicated(["key", "code"]).any()
    assert (c.code.to_numpy() != a.code.to_numpy()[c.key]).all()
    assert a.n.between(0, 5).all()
    np.testing.assert_allclose(
        a.main, a.net0 - c.groupby("key").gross0.mean(), atol=1e-12
    )


def test_rebuild_prices():
    # Independent scalar fill search, fee and slippage arithmetic for signals and controls.
    m = old.Market()
    a = read("events.csv.gz")
    _, formal, _ = old.notices(m.days)
    _, omit = mark(source()[0], m.days, old.release)
    for r in read("pairs.csv.gz").itertuples():
        assert r.code not in formal[r.t] and (r.signal or r.code not in omit[r.t])
        assert r.code == m.codes[r.j] and m.pool[r.t, r.j]
        assert a.day[r.key] == str(m.days[r.t].date())
        # Use close-to-close directly. Recombining the two legs can flip an exact 3% boundary.
        move = m.c[r.t, r.j] / m.c[r.t - 1, r.j] - 1
        assert a.bucket[r.key] == (1 if move >= 0.03 else -1 if move <= -0.03 else 0)
        for delay in [0, 1]:
            i = r.t + 1 + delay
            j = r.j

            def fees(d, j=j):
                return (
                    0.0004
                    + (0.001 if m.days[d] < pd.Timestamp("2021-08-01") else 0.0013)
                    + (
                        0.0008
                        if m.adv[d, j] >= 5e8
                        else 0.0015
                        if m.adv[d, j] >= 1e8
                        else 0.003
                        if m.adv[d, j] >= 2e7
                        else 0.006
                    )
                )

            status = 1
            net = gross = 0
            if np.isfinite(m.o[i, j]):
                out = next(
                    (d for d in range(i + 10, i + 31) if np.isfinite(m.o[d, j])), None
                )
                status = 2 if out is None else 0
                px = (
                    m.o[out, j]
                    if out
                    else next(v for v in reversed(m.c[: i + 31, j]) if np.isfinite(v))
                )
                gross = px / m.o[i, j] - 1
                net = (1 + gross) * (1 - fees(out) if out else 1) / (1 + fees(i)) - 1
            assert getattr(r, "status" + str(delay)) == status
            assert abs(getattr(r, "gross" + str(delay)) - gross) < 1e-11
            assert abs(getattr(r, "net" + str(delay)) - net) < 1e-11


@pytest.mark.parametrize("k", RULES)
def test_summaries_and_cash(k):
    data = json.loads((HERE / "results.json").read_text())
    r = data["results"][k]
    v = read("events.csv.gz")
    daily = v[v[k]].groupby("day")[["net0", "main"]].mean()
    assert daily.net0.mean() == pytest.approx(r["full"]["net0"])
    assert daily.main.mean() == pytest.approx(r["avg"]["main"])
    assert not r["watch"]
    orders, curves = read("orders.csv.gz"), read("curves.csv.gz")
    for run in [k + "1", k + "2"]:
        x = curves[curves.run == run]
        o = orders[orders.run == run]
        assert o.closed.all() and (x.cash >= -1e-6).all()
        cash = o.groupby("sell").apply(
            lambda g: (g.cost + g.pnl).sum(), include_groups=False
        ).reindex(x.date, fill_value=0) - o.groupby("buy").cost.sum().reindex(
            x.date, fill_value=0
        )
        np.testing.assert_allclose(cash.cumsum() + 1e6, x.cash, atol=1e-6)
        assert x.nav.iloc[-1] == pytest.approx(data["accounts"][run]["nav"])
