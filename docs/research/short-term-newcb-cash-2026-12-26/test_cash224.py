import json

import pandas as pd
import pytest

from after224 import reconcile
from cash224 import (
    CASH,
    ROOT,
    commission,
    holm,
    inference,
    interest,
    order,
    prepare,
    run,
)
from overlay224 import allocate


@pytest.fixture(scope="module")
def data():
    return prepare()


def read(k):
    return json.loads((ROOT / k).read_text())


def test_holiday(data):
    days, a, *_ = data
    b = a[days.index("2017-05-25")]
    assert (b["holding"], b["span"]) == (1, 5)
    assert interest(3000, 5) == 4010
    z = a[days.index("2024-09-30")]
    assert (z["holding"], z["span"], z["income"]) == (8, 1, 2887)


def test_order():
    a = {"fri": False}
    assert order("P", a, 100002, 100000, "base") == (100000, 0)
    assert order("P", a, 100002, 100000, "touch") == (100000, 100000)
    assert order("F", a, 99980, 99980, "base") == (0, 0)
    assert order("D", a, 99980, 99970, "base") == (99990, 99980)
    assert order("D", a, 99993, 99970, "base") == (99990, 99990)
    assert order("D", a, 99993, 99970, "open_buy") == (99990, 0)


def test_commission():
    assert (
        commission(100000) == 1000
        and commission(40000) == 500
        and commission(99950) == 1000
    )


def test_settlement():
    assert interest(1000, 1, 1000) == 2
    assert interest(0, 1) == -100
    assert allocate(100098, "2022-05-13") == 0
    assert allocate(100098, "2022-05-16") == 99000
    assert allocate(100100, "2022-05-16") == 100000


def test_real_times(data):
    f = run(*data[:4], "D", "base")
    buys = f.buy.gt(0)
    assert not (buys & buys.shift(1)).any()
    assert (f.exit_day == buys.shift(1, fill_value=False)).all()
    assert not f.tail(2).reference.any() and not f.tail(2).buy.any()
    assert (f[f.skip.ne(0)].day < "2019-01-21").all()
    assert f.nav.iloc[-1] == CASH + f.delta.sum() + f.reference.sum()
    assert f[f.day == "2024-09-30"].delta.item() == -17569


def test_annual(data):
    y = data[-1]["years"]
    assert abs(y["2025"][1] - 0.011265) < 1e-6
    assert abs(y["2024"][1] - 0.014908) < 1e-6
    assert len(data[3]) == 1026


def test_after():
    x = reconcile()
    assert x.match.all() and len(x) == 977
    for k in ["m30", "m5", "m30_vol", "m5_vol"]:
        assert x[k].dropna().eq(1).all()
    assert x.m5.count() == 71 and x.m30.count() == 534


def test_reconciled():
    x = read("results.json")["tests"]
    check = read("verify.json")
    assert check["repo_days"] == 2310
    for key, z in x.items():
        b = z["base"]
        assert (
            b["net"]
            == b["spread"] + b["distribution"] - b["fees"] - b["foregone"] - b["skip"]
        )
        assert b["net"] == check[key]["delta"] == z["qq"]["net"]
        assert z["ideal"]["net"] == b["net"] + b["skip"]


def test_idle():
    z = pd.read_csv(ROOT / "balances.csv.gz")
    x = read("overlay.json")
    for key, g in z.groupby("book"):
        a = x[key.split("_")[1]]
        assert g.principal.le(g.free + 1e-7).all()
        assert g.tail(2).principal.eq(0).all()
        assert g.interest.sum() == pytest.approx(a["paid"])
        assert a["paid"] - a["pure"] + a["nav"]["profit"] == pytest.approx(a["excess"])
        assert abs(a["paid"] * 100 - read("verify.json")[key]) < 1e-6


def test_statistics():
    assert holm({"D": 0.01, "P": 0.011, "F": 0.6}) == {"D": 0.03, "P": 0.03, "F": 0.6}
    assert inference([0] * 32)["p"] == 1
    assert inference([1] * 42)["p"] == 1 / 10000


def test_view():
    text = (ROOT / "viewer.html").read_text()
    d = json.loads(text.split("const data=")[1].split(";")[0])
    assert len(d["rows"]["D"]) == 2310 and len(d["groups"]["15"]) == 7
    assert "__DATA__" not in text and "https://" not in text
