import json

import numpy as np
import pandas as pd
import pytest

from account225 import cb_order
from events225 import (
    HERE,
    cap_price,
    holm,
    infer,
    match,
    rate_data,
    signals,
    trade,
    transition,
)
from placebo225 import model


def get(name):
    return json.loads((HERE / name).read_text())


def test_crossing():
    assert transition(True, False) == "R"
    assert transition(False, True) == "S"
    rates = {
        f"em_{k}": dict(zip("abcdefgh", v, strict=True))
        for k, v in {
            "H1": [20, 21, 20, 21, 21, 22, 19, 30],
            "S1": [21, 21, 22, 20, 21, 21, 22, 20],
            "H7": [20] * 8,
            "S7": [20] * 8,
        }.items()
    }
    assert "".join(v[0] for v in signals("abcdefgh", rates, "em")) == "-SR-S-R-"


def test_controls():
    days, rf = rate_data()
    s = signals(days, rf, "em")
    peers = match(days, s)
    assert len(peers) == 368
    for i, p in peers.items():
        assert len(p) in (1, 2)
        for j in p:
            assert 7 <= abs(i - j) <= 126 and s[j][0] == "-"
            assert pd.Timestamp(days[i]).weekday() == pd.Timestamp(days[j]).weekday()


def test_dividends():
    ds = list("abcdefghij")
    q = {d: [100, 100, 101, 99, 500] for d in ds}
    t = trade(ds, q, {"b": 1, "c": 2, "g": 3, "h": 4}, 1, 0.0003)
    assert t["end"] == "g" and t["div"] == 5 and t["marks"] == [100, 102, 102, 102, 102]
    assert t["net"] == pytest.approx((100 * 0.9997 + 5) / (100 * 1.0003) - 1)
    assert cap_price(101, 1) == 102


def test_missed_and_roll():
    ds = list("abcdefghij")
    q = {d: [100, 100, 101, 99, 500] for d in ds}
    q["b"] = [103, 100, 103, 99, 500]
    assert not trade(ds, q, {}, 1, 0.0003)["filled"]
    del q["b"]
    assert not trade(ds, q, {}, 1, 0.0003)["filled"]
    q["b"] = q["a"]
    q["g"] = [90, 100, 101, 90, 500]
    del q["h"]
    assert trade(ds, q, {}, 1, 0.0003)["end"] == "i"


def test_competing_orders():
    seen = set()
    assert cb_order({"code": "a"}, 1, {}, seen, True) == "no_fill"
    assert cb_order({"code": "a", "buy": 3}, 1, {}, seen, True) == "same_open"
    assert cb_order({"code": "b"}, 1, {"b": 1}, seen, True) == "handoff"
    assert cb_order({"code": "b"}, 1, {"b": 2}, seen, True) == "held"
    assert cb_order({"code": "b"}, 1, {}, seen, False) == "cash"


def test_placebo_budget():
    ds = list("abcdefghijklm")
    rows = [
        {
            "entry": "b",
            "end": "g",
            "buy": 100,
            "sell": 110,
            "leg": "N",
            "cap": 100,
            "code": str(i),
            "size": i + 1,
        }
        for i in range(10)
    ]
    cash = model(ds, rows)
    assert cash(set())[1] == 0
    assert cash({0, 5})[1] == 1
    assert cash({0})[0] == pytest.approx(0.8 * cash(set())[0])
    assert cash({1})[1] == 0


def test_many():
    assert holm({"a": 0.01, "b": 0.012, "c": 0.4}) == {"a": 0.03, "b": 0.03, "c": 0.4}
    v = infer(np.zeros(43), 2)
    assert v["mean"] == 0 and v["p"] == 1


def test_verification():
    checks = get("verify.json")["books"]
    assert len(checks) == 26
    assert max(r["peakerr"] for r in checks.values()) < 1e-5
    assert all(r["days"] == 1612 for r in checks.values())


def test_attribution():
    accounts = get("accounts.json")
    for k, v in get("attribution.json").items():
        x = accounts["joint"][k.split("_")[1]]["base"]
        assert x["delta"] == pytest.approx(v["loss"]["pnl"] + v["other"]["pnl"])
        assert x["altered"] == v["added"] + v["lost"]
        assert x["delta"] == pytest.approx(x["cb_change"] + v["direct"])
        assert x["loss_change"] == pytest.approx(v["loss"]["pnl"])
        assert v["after"]["cb"] == pytest.approx(0, abs=1e-6)


def test_random_shifts():
    v = pd.read_csv(HERE / "placebo.csv.gz")
    assert len(v) == 9999
    for k, r in get("placebo.json").items():
        assert r["at_least"]["reserve"] == pytest.approx(
            (v[k] >= r["raw"] - 1e-6).mean()
        )


def test_view():
    html = (HERE / "viewer.html").read_text()
    payload = json.loads(html.split("const data=")[1].split(";")[0])
    assert len(payload) == 4 and "__PAYLOAD__" not in html
    assert all(len(v["months"]) == 80 for v in payload.values())
