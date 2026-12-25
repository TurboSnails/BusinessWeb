import hashlib
import math
from statistics import mean

import pandas as pd
import pytest

from fetch215 import HERE, read
from source215 import classify, records, rows
from stake215 import REFS, RULES, mark

E = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
R = read("results.json")


def test_gate():
    def check(t):
        return classify({"title": t, "code": "000001"})

    assert check("关于控股股东累计增持公司股份达到２％的公告") == "2"
    assert check("关于持股5%以上股东增持股份超过1%的提示性公告") == "1"
    for t in [
        "关于控股股东累计增持公司股份不超过2%的公告",
        "增持计划达到1%",
        "增持公司股份达到1%（更新后）",
        "被动增持超过1%",
        "增持公司股份后持股比例达到1%",
        "关于拟增持公司股份超过1%的公告",
        "计划减持股份超过1%",
    ]:
        assert check(t) not in ["1", "2"]


def test_repeat():
    z = pd.DataFrame(
        {
            "date": pd.to_datetime(
                ["2018-01-01", "2018-01-01", "2018-06-30", "2018-12-31"]
            ),
            "id": list("1234"),
            "code": ["c"] * 4,
            "title": ["t"] * 4,
        }
    )
    assert mark(z).R.tolist() == [False, False, True, False]


def test_universe():
    assert len(rows()) == 958 and len(records()) == 800
    assert len(E) == 550 and not E.duplicated(["code", "buy"]).any()
    assert (
        (E.date < E.buy).all()
        and (E.day <= E.date).all()
        and E.date.max() <= "2023-08-11"
        and R["last"] == "2023-09-28"
    )
    assert (E.N == ~E.C).all() and (E.D == (E.ret20 <= -0.10)).all()
    assert set(E.id) <= set(records())
    assert (E[E.status == 1].net == 0).all()


def test_independent_repeats():
    z = records()
    for r in E.itertuples():
        earlier = [
            x["date"] for x in z.values() if x["code"] == r.code and x["date"] < r.date
        ]
        assert (
            bool(
                earlier
                and (pd.Timestamp(r.date) - pd.Timestamp(max(earlier))).days <= 180
            )
            == r.R
        )


@pytest.mark.parametrize("k", list(RULES))
def test_ledger(k):
    y = E[E[k]].dropna(subset=REFS)
    r = R["tests"][k]
    assert len(y) == r["matched"]
    assert len(set(y.day)) == r["dates"]
    for field in ["gross", "net", *REFS]:
        daily = {}
        for d, v in zip(y.day, y[field], strict=True):
            daily.setdefault(d, []).append(v)
        expect = r[field] if field not in REFS else r[field]["mean"]
        assert mean(mean(x) for x in daily.values()) == pytest.approx(expect)
    assert r["holm"] == 1 and not r["watch"]
    book = pd.read_csv(HERE / "orders.csv.gz")
    orders = book[book.rule == k]
    assert orders.pnl.sum() == pytest.approx(r["account"]["net_profit"], abs=1e-5)
    assert len(orders) == r["account"]["counts"]["buys"]
    assert (orders.buy < orders.sell).all() and (
        orders.raw_open <= orders.budgeted_limit
    ).all()
    curves = pd.read_csv(HERE / "curves.csv.gz")
    c = curves[curves.rule == k]
    assert c.date.max() == R["last"] and c.date.min().startswith("2015")
    assert math.isclose(c.nav.iloc[-1], r["account"]["nav"])
    assert (c.nav / c.nav.cummax() - 1).min() == pytest.approx(r["account"]["maxdd"])


def test_peers():
    peers = pd.read_csv(HERE / "peers.csv")
    for k in "VD":
        a = read("attribution.json")["groups"][k]
        z = peers[peers.rule == k]
        assert len(z) == len(E[E[k]])
        u = z[z.n >= 5]
        assert len(u) == a["n"]
        assert (u.net - u.net_other).groupby(u.date).mean().mean() == pytest.approx(
            a["avg"]["net_net"]
        )
        full = E[E[k]].groupby("day").net.mean()
        assert full.sort_values().iloc[:-3].mean() == pytest.approx(
            a["trim"]["3"]["net"]
        )


def test_source_audit():
    docs = read("pdf.json.gz")
    keys = sorted(records(), key=lambda i: hashlib.sha256(i.encode()).hexdigest())
    assert [r["id"] for r in docs] == keys
    assert set(pd.read_csv(HERE / "manual.csv", dtype=str).id) == set(keys[:30])
    assert sum(bool(r["sha"]) for r in docs) == read("audit.json")["fetched"]


def test_methods_and_tails():
    v = E[E.V].merge(
        pd.read_csv(HERE / "methods.csv", dtype=str), on="id", validate="one_to_one"
    )
    assert len(v) == 60
    assert v.nlargest(3, "net").kind.eq("涉及大宗").all()
    m = read("methods.json")
    for k, z in v.groupby("kind"):
        assert m["parts"][k]["net"] == pytest.approx(z.groupby("day").net.mean().mean())
    assert v[v.kind == "涉及大宗"].sort_values("net").iloc[
        :-3
    ].net.mean() == pytest.approx(m["block_drop3"])
    assert v[v.kind == "集中交易"].day.nunique() == 48


def test_marked_and_actual_exit():
    x = read("attribution.json")["stuck"][0]
    assert x["marked"] < x["sell"]
    z = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    r = z[(z.code == x["code"]) & (z.buy == x["buy"]) & (z.rule == "V")].iloc[0]
    assert r.sell == x["sell"]
    assert E[E.status == 2].iloc[0].code == x["code"]
