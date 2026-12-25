import gzip
import json
from datetime import date, timedelta

import numpy as np
import pytest
from statsmodels.regression.linear_model import OLS
from statsmodels.stats.multitest import multipletests

import expiry_l169 as e


def flat(n):
    return [e.Bar(10., 10., 10.) for _ in range(n)]


def test_no_buy_limits_missing_and_overlap():
    bars = flat(4)
    for value in (10.95, 11., None, 0.):
        bars[0].op = value
        t = e.order(bars, 0, 2, "op", .01)
        assert t["status"] == "no_buy" and t["net"] == 0 and not t["marks"]
    assert e.order(bars, 0, 2, "cl", 0., 0)["status"] == "overlap"
    assert e.order(bars, -1, 1, "cl", 0.) is None
    assert e.order(bars, 2, 4, "cl", 0.) is None


def test_roll_close_and_incomplete():
    bars = flat(5)
    bars[2].op = 9.05
    bars[3].cl = None
    bars[4].cl = 9.5
    assert e.order(bars[:4], 0, 2, "op", 0.) is None
    t = e.order(bars, 0, 2, "op", 0.)
    assert t["exit_slot"] == "cl" and t["end"] == 4
    assert t["net"] == pytest.approx(-.05)


def test_split_dividend_fee_and_entry_ex_date():
    days = ["2025-01-02", "2025-01-03", "2025-01-06", "2025-01-07"]
    raw = {"kline": {"ETF_fqt0": [["2024-12-31", 10, 10], [days[0], 10, 10],
                                  [days[1], 5, 5], [days[2], 4.8, 4.9], [days[3], 5, 5]]},
           "fhsp": {"ETF": {"splits": [{"date": days[0], "ratio": "1:2"}],
                            "dividends": [{"ex": days[2], "per10": 2}]}}}
    bars = e.prices(raw, "ETF", days)
    assert [b.ref for b in bars] == pytest.approx([10, 5, 4.8, 4.9])
    t = e.order(bars, 0, 2, "cl", .0008)
    assert t["net"] == pytest.approx(1.02*.9992/1.0008-1)
    assert t["marks"][-1] == pytest.approx(1+t["net"])
    assert e.order(bars, 2, 3, "op", 0.)["gross"] == pytest.approx(5/4.8-1)


def test_delayed_controls_and_tail():
    days = [(date(2025, 1, 1)+timedelta(days=i)).isoformat() for i in range(14)]
    bars = flat(14)
    events = {"2025-01": ("", 5)}
    bars[3].op, bars[13].op = 11., 12.
    t = e.schedule(days, bars, events, 0, delayed=True)[0]
    assert [c["start"] for c in t["controls"]] == [1, 11]
    assert t["trade"]["start"] == 6 and t["benchmark"] == pytest.approx(.15)
    assert e.schedule(days[:-1], bars[:-1], events, 0, delayed=True)[0]["delta"] is None
    assert e.schedule(days[:-1], bars[:-1], events, 0)[0]["benchmark"] == 0.


def test_overlap_after_roll_and_daily_drawdown():
    days = [(date(2025, 1, 1)+timedelta(days=i)).isoformat() for i in range(24)]
    bars = flat(24)
    bars[6].cl = 8.
    for i in range(7, 12):
        bars[i].cl = 9.
    rows = e.schedule(days, bars, {"a": ("", 5), "b": ("", 11)}, 0, fee=0.)
    assert rows[1]["trade"]["status"] == "overlap"
    perf = e.performance(rows, 1)
    assert perf["drawdown"] == pytest.approx(-.2)
    assert perf["nav"] == 1.


def test_hac_and_holm():
    x = np.array([3., -2, 7, -10, 4, 3, 6, -8])
    ref = OLS(x, np.ones(len(x))).fit(cov_type="HAC", cov_kwds={"maxlags": 3, "use_correction": False})
    assert e.hac(x)["se"] == pytest.approx(ref.bse[0])
    assert e.hac(x)["t"] == pytest.approx(ref.tvalues[0])
    tests = [{"p": p} for p in [.06, .01, .012, .7]]
    e.holm(tests)
    assert [t["holm"] for t in tests] == pytest.approx(multipletests([t["p"] for t in tests], method="holm")[1])


def test_calendar_real_events_and_stats():
    result = e.run()
    assert len(result["days"]) == 2814
    assert [d for f, d in result["events"].values() if f != d] == [
        "2016-09-19", "2018-02-22", "2024-02-19", "2026-02-24", "2026-06-22"]
    assert len(result["studies"]) == 4
    for name, s in result["studies"].items():
        pairs = [r for r in s["rows"]["base"] if r["delta"] is not None]
        assert len(pairs) == (139 if name.endswith("pre") else 138)
        x = np.array([r["delta"] for r in pairs])
        ref = OLS(x, np.ones(len(x))).fit(cov_type="HAC", cov_kwds={"maxlags": 3, "use_correction": False})
        assert s["test"]["t"] == pytest.approx(ref.tvalues[0])
        assert len(s["rows"]["base"]) == 139
        assert s["summary"]["next_open"]["matched"]["n"] == 138
    rows = result["studies"]["510500_IC_post"]["rows"]["base"]
    assert rows[2]["controls"][0]["status"] == "no_buy"
    assert result["days"][rows[3]["trade"]["end"]] == "2015-08-26"
    raw = json.loads(gzip.decompress(e.RAW.read_bytes()))
    bars = e.prices(raw, "510500", result["days"])
    assert bars[result["days"].index("2022-08-29")].ref == pytest.approx(7.22/1.1454)


def test_every_fill_against_raw_quotes():
    raw = json.loads(gzip.decompress(e.RAW.read_bytes()))
    result = e.run()
    days = result["days"]
    checked = 0
    for name, s in result["studies"].items():
        code = name[:6]
        q = {d: (op, cl) for d, op, cl, *_ in raw["kline"][code + "_fqt0"]}
        div = {x["ex"]: x["per10"]/10 for x in raw["fhsp"][code]["dividends"]}
        for k, rows in s["rows"].items():
            for r in rows:
                for i, t in enumerate([r["trade"], *r["controls"]]):
                    if not t or t["status"] == "no_buy":
                        continue
                    a, b = t["start"], t["end"]
                    p = int(k != "next_open")
                    cash = sum(div.get(d, 0) for d in days[a+1:b+1])
                    qty = 1.1454 if code == "510500" and days[a] < "2022-08-29" <= days[b] else 1
                    fee = 0 if i else (.0016 if k == "double" else .0008)
                    net = (q[days[b]][p]*qty+cash)*(1-fee)/(q[days[a]][p]*(1+fee))-1
                    assert abs(net-t["net"]) < 1e-14
                    checked += 1
    assert checked == 4992
