"""Independent arithmetic, calendar, execution, units and model checks."""

from datetime import date
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from parity208 import DS, HERE, IX, SRC, e, fit, m, read, split
from stats208 import table

events = table("events")
legs = table("legs")
pre = read(HERE / "before.json.gz")
post = read(SRC / "orders.json.gz")["M1P"]
result = read(HERE / "results.json")


@pytest.fixture(scope="module")
def market():
    return e.data()


def test_synthetic():
    r = split(100, 102, 90, 93, 100, 80)
    assert r["parity"] == pytest.approx(-0.204)
    assert r["rerating"] == pytest.approx(0.084)
    assert r["gap"] == pytest.approx(0.03)
    assert fit([r] * 14) is None and fit([r] * 25) is None


def test_early_universe(market):
    info, q, em, _ = market
    assert list(pre) == [
        next(d for d in DS if d.startswith(str(a)))
        for a in pd.period_range("2018-02", "2020-03", freq="M")
    ]
    for d, g in pre.items():
        a = IX[d] - 6
        cut = DS[a]
        assert d < "2020-03-06" and a >= 50
        new = []
        old = []
        for k, x in info.items():
            if (
                not x["size"]
                or x["listed"] > cut
                or (x["notice"] and x["notice"] <= cut)
            ):
                continue
            if cut not in q.get(k, {}) or cut not in em.get(k, {}):
                continue
            c, v = em[k][cut]
            if abs(q[k][cut][1] - c) > 0.005 * c or v <= 0:
                continue
            if x["listed"][:7] == cut[:7]:
                new.append(k)
            if (
                x["listed"] <= DS[a - 50]
                and (date.fromisoformat(cut) - date.fromisoformat(x["issue"])).days
                <= 270
            ):
                old.append(k)
        assert sorted(old) == g["old"]
        assert {k for k in new if sum(v[:2] == k[:2] for v in old) >= 3} == set(
            g["matches"]
        )
        for k, tr in g["trades"].items():
            op = q[k].get(DS[a + 1])
            if not op or round(1000 * op[0]) > round(q[k][cut][1] * 1000) * 105 // 100:
                assert tr["gross"] == 0
                continue
            end = next((day for day in DS[a + 6 : a + 17] if day in q[k]), None)
            if end is None:
                assert (d, k) == ("2018-06-01", "123004")
                assert tr["status"] == "unresolved" and tr["net"] == -1
                assert all(k not in peers for peers in g["matches"].values())
                last = next(
                    q[k][day][1] for day in reversed(DS[a + 1 : a + 6]) if day in q[k]
                )
                assert last / op[0] - 1 == pytest.approx(tr["last"])
                continue
            assert tr["end"] == end and tr["net"] == pytest.approx(
                q[k][end][0] / op[0] * 0.9985 / 1.0015 - 1
            )


def test_raw_parity(market):
    q = market[1]
    source = read(m.SNAP)
    cache = {}
    # Decode via scalar running sums, independently of market196.levels.
    for r in legs[legs.status.eq("ok")].itertuples():
        k = r.code
        if k not in cache:
            cache[k] = {}
            z = source["cb_daily_cols"][k]
            day = price = prem = strike = 0
            for di, ci, pi, si in zip(z["d"], z["c"], z["r"], z["p"], strict=True):
                day += di
                price += ci or 0
                prem += pi or 0
                strike += si or 0
                if ci is not None and pi is not None:
                    cache[k][source["dates"][day]] = (
                        price / 1000 / (1 + prem / 10000),
                        strike if si is not None else None,
                    )
        a = IX[r.roll] - 5
        d = DS[a]
        h = DS[a + 4]
        first, final = cache[k][d][0], cache[k][h][0]
        if r.new:
            assert all(not cache[k].get(u, (0, None))[1] for u in DS[a : a + 5])
        o, c, _ = q[k][d]
        l = q[k][h][1]
        assert r.parity == pytest.approx(c / o * (final / first - 1))
        assert r.rerating == pytest.approx((l / final - c / first) * final / o)
        assert r.first + r.parity + r.rerating + r.gap == pytest.approx(
            q[k][r.roll][0] / o - 1
        )


def test_cash(market):
    q = market[1]
    cash = table("cash").set_index("code")
    assert cash.complete.all() and len(cash) == 454
    for x in read(SRC / "accounts.json.gz")["M1P"]["orders"]:
        k = x["code"]
        r = cash.loc[k]
        z = q[k]
        i = IX[x["entry"]]
        n = x["qty"]
        assert r["first"] == pytest.approx(n * (z[DS[i]][1] - z[DS[i]][0]))
        assert r["gap"] == pytest.approx(n * (z[DS[i + 5]][0] - z[DS[i + 4]][1]))
        assert r.parity + r.rerating == pytest.approx(
            n * (z[DS[i + 4]][1] - z[DS[i]][1])
        )
        assert r.fees == pytest.approx(-n * 0.0015 * (z[DS[i + 5]][0] + z[DS[i]][0]))
        assert r.pnl == pytest.approx(x["pnl"])
    assert cash.pnl.sum() == pytest.approx(732293.07739)


def test_months():
    for name, panel in [("before", pre), ("after", post)]:
        z = events[events.roll.isin(panel)]
        x = z[z.complete]
        np.testing.assert_allclose(
            x["first"] + x.parity + x.rerating + x.gap + x.fees, x.excess, atol=1e-10
        )
        totals = []
        for g in panel.values():
            t = g["trades"]
            if g["matches"]:
                totals.append(
                    mean(
                        t[k]["net"] - mean(t[j]["gross"] for j in v)
                        for k, v in g["matches"].items()
                    )
                )
        assert mean(totals) == pytest.approx(result[name]["raw"]["excess"])
        assert result[name]["segments"]["stable"]["n"] == 0
        assert (
            result[name]["complete_contrib"] + result[name]["missing_contrib"]
        ) == pytest.approx(mean(totals))


def test_ols_without_peers():
    f = table("basket")
    for d, g in f.dropna(subset=["resid"]).groupby("roll"):
        rows = legs[legs.roll.eq(d) & legs.status.eq("ok")].set_index("code")
        c = rows["change"]
        v = rows.initial / 100 - 1
        X = pd.DataFrame(
            {
                "one": 1,
                "v": v,
                "p": rows.premium,
                "r": c,
                "absolute": c.abs(),
                "interaction": v * c,
            }
        )
        for r in g.itertuples():
            peers = post[d]["matches"][r.code]
            for exclude, want in [([], r.resid), (peers, r.out_resid)]:
                train = X[~rows.new].drop(exclude)
                Q, R = np.linalg.qr(train.to_numpy())
                y = rows.loc[train.index, "inner"].to_numpy()
                beta = np.linalg.solve(R, Q.T @ y)
                err = (rows.inner - X @ beta) * rows.scale
                assert err[r.code] - err.loc[peers].mean() == pytest.approx(
                    want, abs=1e-9
                )


def test_units(market):
    b = table("basket")
    f = read(HERE / "fund.json")
    assert len(f) == 78 and len(b) == 562
    pc = read(SRC / "extra.json.gz") | read(SRC / "pcf.json.gz")
    v = read(SRC / "verified.json")
    for r in b.itertuples():
        x = f[r.roll]
        i = IX[r.roll]
        assert x["sha256"] == v[DS[i + 1]]["sha256"] and x["unit"] == 100000
        for t in [-6, -1]:
            s = x[str(t)]
            assert (
                s["date"] == DS[i + t]
                and round(float(str(s["vol"]).replace(",", "")) * 1e4) == s["shares"]
            )
        for j, value in [(0, r.D), (1, r.D1), (5, r.D5)]:
            assert pc[DS[i + j]]["basket"].get(r.code, [-1])[0] == value
        q = market[1][r.code]
        adv = mean(q[d][2] for d in DS[i - 10 : i - 5] if d in q)
        assert r.relative == pytest.approx(
            max(0, r.D1) * x["-6"]["shares"] / 10000 / adv
        )


def test_ranks():
    b = table("basket")
    stats = read(HERE / "basket.json")
    for key, f in [("cross", b), ("positive_cross", b[b.D1 > 0])]:
        for col in ["resid", "excess"]:
            vals = []
            for _, g in f.dropna(subset=[col]).groupby("month"):
                if len(g) < 4 or min(g.relative.nunique(), g[col].nunique()) < 2:
                    continue
                matrix = np.array(
                    [
                        [
                            sum((y < x) + (y <= x) for y in g[k].tolist())
                            for x in g[k].tolist()
                        ]
                        for k in ["relative", col]
                    ]
                )
                vals.append(np.corrcoef(matrix)[0, 1])
            assert mean(vals) == pytest.approx(stats[key][col]["avg"])


def test_donors(market):
    info = market[0]
    f = table("age_legs")
    age = read(HERE / "age.json")
    base = pd.read_csv(SRC / "age.csv", dtype={"code": str}).set_index("code")
    f["target"] = f.target.astype(str)
    assert len(f) == 562 * 4
    valid = []
    for k, g in f.groupby("target"):
        a = base.loc[k]
        assert g.code.tolist() == [k, *a.donors.split()] and g.day.tolist() == [
            a.entry,
            *a.dates.split(),
        ]
        for r in g.itertuples():
            assert IX[r.day] - IX[info[r.code]["listed"]] == a.age
            assert (DS[IX[r.day] + 5][:7] == r.day[:7]) == (r.j > 0)
        if g.reason.eq("ok").all():
            valid.append((a.month, g.resid.iloc[0] - g.resid.iloc[1:].mean()))
    assert len(valid) == 524
    s = pd.DataFrame(valid).groupby(0)[1].mean()
    assert s.mean() == pytest.approx(age["all"]["monthly"]["resid"])
    v = s.reindex([d[:7] for d in post]).to_numpy()
    starts = np.random.default_rng(208).integers(len(v), size=(9999, 26))
    vals = np.nanmean(
        np.concatenate([np.roll(v, -j)[starts] for j in range(3)], axis=1), axis=1
    )
    np.testing.assert_allclose(np.percentile(vals, [2.5, 97.5]), age["ci"])
