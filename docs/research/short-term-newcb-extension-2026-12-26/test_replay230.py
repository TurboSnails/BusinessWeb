"""Cross-check the two leg calendars, orders and separate ledgers."""

import json
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

import pytest

from replay230 import AFTER, BASE, CUT, HERE, net, read, trade

src = read()
result = json.loads((HERE / "results.json").read_text())
days = [r[0] for r in src["prices"]["510300"]["days"]] + AFTER
rows = result["opportunities"]
quotes = {
    k: {d: (Decimal(str(o)), Decimal(str(c))) for d, o, c, _ in v["days"]}
    for k, v in src["prices"].items()
}


def tick(x, factor, rounding=ROUND_HALF_UP):
    return (x * Decimal(factor)).quantize(Decimal("0.001"), rounding=rounding)


def test_calendar():
    assert days[days.index("2026-11-02") - 5] == "2026-10-26"
    assert days[days.index("2026-12-01") - 5] == "2026-11-24"
    assert days[days.index("2027-01-04") - 5] == CUT
    assert all(d <= CUT for q in quotes.values() for d in q)
    assert all(
        t[0][:10] <= CUT for p in src["prices"].values() for t in p.get("bars", [])
    )


def test_issue_universe():
    all_new = {k for k, x in src["issues"].items() if x["listed"] >= "2026-10"}
    assert len(all_new - {BASE}) == 15 and all_new == {
        t["code"] for t in rows if t["leg"] == "N"
    }
    assert result["audit"]["base_overlap"]


@pytest.mark.parametrize("leg", ["N", "M"])
def test_open_and_exit(leg):
    for t in rows:
        if t["leg"] != leg:
            continue
        q = quotes[t["code"]]
        i = days.index(t["entry"])
        ref = q[days[i - 1]][1]
        if leg == "N":
            assert i == days.index(t["listed"]) + 2
            first = q[t["listed"]][1]
            cap = tick(first, "1.05", ROUND_DOWN)
            if ref > cap or ref >= tick(first, "1.20"):
                assert t["state"] == "screen"
                continue
        else:
            assert t["listed"][:7] == days[i][:7] and t["listed"] <= days[i - 1]
            assert len(t["controls"]) == 3 and all(
                k[:2] == t["code"][:2] for k in t["controls"]
            )
            cap = tick(ref, "1.05", ROUND_DOWN)
        assert float(min(cap, tick(ref, "1.20"))) == t["cap"]
        op = q[days[i]][0]
        if op > cap or op >= tick(ref, "1.20"):
            assert t["state"] == "limit"
            continue
        assert float(op) == t["buy"]
        planned = days[i + (10 if leg == "N" else 5)]
        assert planned == t["target"]
        if planned > CUT:
            assert t["state"] == "open" and net(t) is None and "sell" not in t
        else:
            assert t["end"] == planned and t["sell"] == float(q[planned][0])


@pytest.mark.parametrize("label", list(result["accounts"]))
def test_capital_and_marks(label):
    b = result["accounts"][label]
    fee = Decimal(label.split("_")[1]) / 10000
    positions = [t for t in b["orders"] if t["qty"]]
    for t in positions:
        assert t["qty"] == 10 * int(
            Decimal(10000) / (Decimal(str(t["cap"])) * (1 + fee))
        )
        assert t["cost"] <= 1e5
    for d, cash, value, total in b["daily"]:
        balance = Decimal(1000000)
        marks = Decimal(0)
        seen = set()
        for r in positions:
            if r["entry"] > d:
                continue
            q = quotes[r["code"]]
            balance -= q[r["entry"]][0] * r["qty"] * (1 + fee)
            if r.get("end", "9999") <= d:
                balance += q[r["end"]][0] * r["qty"] * (1 - fee)
            else:
                assert r["code"] not in seen
                seen.add(r["code"])
                marks += q[d][1] * r["qty"]
        assert balance >= 0 and [cash, value, total] == pytest.approx(
            list(map(float, [balance, marks, balance + marks])), abs=0.000001
        )


def test_delay_limit_and_open():
    ds = ["2026-12-22", "2026-12-23", "2026-12-24", CUT, *AFTER]
    q = {
        ds[0]: (100.0, 100.0),
        ds[1]: (105.0, 100.0),
        ds[2]: (80.0, 85.0),
        ds[3]: (90.0, 92.0),
    }
    assert trade(ds, 1, q, 105000, 1)["end"] == CUT
    assert trade(ds, 1, q, 104999, 1)["state"] == "limit"
    assert trade(ds, 1, q, 105000, 3)["state"] == "open"


@pytest.mark.parametrize("label", ["N_15", "M_15", "NM_15"])
def test_5min_side_by_side(label):
    account = result["accounts"][label]
    orders = [t for t in account["orders"] if t["qty"]]
    for check, t in zip(account["checks"], orders, strict=True):
        bars = src["prices"][t["code"]]["bars"]
        assert check["code"] == t["code"] and check["entry"] == t["entry"]
        unit = 10 if t["code"].startswith("11") else 1
        for field in ("entry", "end"):
            if field not in t:
                continue
            data = [b for b in bars if b[0].startswith(t[field])]
            assert len(data) == 48 and data[1][0].endswith("09:40")
            assert check[field + "_check"]["fraction"] == pytest.approx(
                t["qty"] / (unit * data[0][-1])
            )
            assert check[field + "_check"]["ok"]
        if t["status"] == "open":
            continue
        move = {b[0][:10]: b[1] for b in bars if b[0].endswith("09:40")}
        a, b = move[t["entry"]], move[t["end"]]
        expected = t["qty"] * (b - a - 0.0015 * (a + b)) if a <= t["cap"] else 0
        assert check["late"] == pytest.approx(expected, abs=1e-6)
        assert expected == pytest.approx(
            sum(check[k] for k in ["profit", "entry_effect", "exit_effect", "missed"]),
            abs=1e-6,
        )


def test_early_monthly_controls():
    for t in rows:
        if t["leg"] == "M" and t["target"] > CUT:
            assert all(net(v) is None for v in t["controls"].values())
    assert all(b["daily"][-1][0] == CUT for b in result["accounts"].values())
