import json
from decimal import Decimal as D

import numpy as np
import pandas as pd
import pytest
from audit328 import run
from study328 import P, grid, month, reason, trade


def test_month():
    assert [month(f"2024{i:02}01") for i in range(1, 13)] == ["2406"] * 4 + [
        "2412"
    ] * 6 + ["2506"] * 2


def test_weekend():
    assert reason("20240906", "20240909") == "night"
    assert reason("20240906", "20240910") == "holiday"
    assert reason("20240905", "20240908") == "holiday"
    assert reason("20200203", "20200204") == "suspended"
    assert reason("20200506", "20200507") == "night"


def test_tick():
    assert grid("AU2006", "20191209") == (1000, D(".05"))
    assert grid("AU2006", "20191210") == (1000, D(".02"))
    assert grid("AG2006", "20191210") == (15, D(1))


def px(x, v=1):
    return [D(x)] * 4 + [D(v)]


def test_empty():
    r = trade("AU2006", "20191210", 1, px(330, 0), px(340), D(331))
    assert not r["fill"] and r["pnl"] == 0
    with pytest.raises(AssertionError):
        trade("AU2006", "20191210", 1, px(330), px(332, 0), D(331))


def test_fee():
    a, b = [
        trade("AU2006", d, 1, px(320), px(321), D(320))
        for d in ("20191209", "20191210")
    ]
    assert a["pnl"] == 735.9 and b["pnl"] == 855.9
    assert a["fixed"] == b["net"]


def test_silver():
    a, b = [
        trade("AG2412", "20241104", s, px(7000), px(7210), D(7000)) for s in (-1, 1)
    ]
    assert a["commission"] == 21.32 and a["blocked"]
    assert b["pnl"] - a["pnl"] == 6300 and a["gross"] == -b["gross"]


def test_replay():
    assert run() == json.loads((P / "audit.json").read_text())


def test_hac():
    # Recompute the mean standard error using all calendar pairs within lag 20.
    p = pd.read_csv(P / "panel.csv.gz")
    g = pd.read_csv(P / "orders.csv.gz")
    cal = np.sort(p.day.unique())
    r = json.loads((P / "results.json").read_text())["tests"]
    for key, h in g.groupby("key"):
        rates = h.set_index("day").net
        residual = (rates - rates.mean()).reindex(cal, fill_value=0).to_numpy()
        lrv = sum(
            (1 - abs(k) / 21)
            * np.correlate(residual, residual, "full")[len(cal) - 1 + k]
            for k in range(-20, 21)
        )
        assert rates.sum() / np.sqrt(lrv) == pytest.approx(r[key]["test"]["net"]["t"])
        assert (h.net - h.earlier).mean() == pytest.approx(
            r[key]["test"]["earlier"]["mean"]
        )
        assert h.net.mean() - h.exposure.mean() * h.market.mean() == pytest.approx(
            r[key]["test"]["direction"]["mean"]
        )


def test_cross_disagreements():
    g = pd.read_csv(P / "orders.csv.gz")
    h = g[g.different]
    assert h.groupby("day").size().eq(8).all()
    for m in ["AU", "AG"]:
        t = h[h.key.str.startswith(m)].pivot(index="day", columns="key", values="net")
        assert (t[m + "_ST"] == t[m + "_XR"]).all()
        assert (t[m + "_SR"] == t[m + "_XT"]).all()


def test_cost_diagnostic():
    from cost328 import diagnostics

    out = diagnostics()
    assert out == json.loads((P / "cost.json").read_text())
    assert len(out) == 8
    assert all(r["zeroFeeOneTick"] < 0 and r["cleanStrict"] < 0 for r in out.values())
