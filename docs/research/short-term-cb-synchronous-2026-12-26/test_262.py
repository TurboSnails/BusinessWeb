"""Recompute using transaction-level weights and the original archived tickets."""

import json
from collections import Counter, defaultdict
from datetime import date

import numpy as np
import pytest

from fetch262 import BOOKS, ETF, HERE, ORIG, ORIG_M, P, load, read
from replay262 import paths

SRC = read(ORIG / "books.json.gz")
OLD = read(ORIG_M)["M1P"]
STAT = json.loads((HERE / "results.json").read_text())
CAP = json.loads((HERE / "capacity.json").read_text())
BARS = {
    (key.split("-")[0], key.split("-")[1], d, r[0]): r[1:]
    for key, obj in read(HERE / "bars.json.gz").items()
    for d, rows in obj["days"].items()
    for r in rows
}
TR = {(r["scenario"], r["book"], r["uid"]): r for r in load(HERE / "trades.csv")}
REQ = {
    (r["scenario"], r["book"], r["code"], r["day"], r["time"]): r
    for r in load(HERE / "demand.csv")
}
LIMIT = {(r["scenario"], r["uid"]): r for r in load(HERE / "capacity.csv")}
MONTHS = load(HERE / "monthly.csv")


def test_inputs():
    assert len(STAT) == len(SRC) == 11
    assert len(TR) == sum(
        o["status"] == "fill"
        for bb in SRC.values()
        for b in BOOKS
        for o in bb[b]["orders"]
    )
    qc = load(HERE / "checks.csv")
    assert len(qc) == 1285
    assert Counter(x["status"] for x in qc) == {"ok": 1119, "close": 166}
    assert all(r["labels"] == "True" and abs(float(r["ratio"]) - 1) <= 0.05 for r in qc)
    assert all(
        x["code"] == ETF and x["day"] < "2026-07-06"
        for x in qc
        if x["status"] == "close"
    )
    allcodes = {x["code"] for x in TR.values()} | {
        k for r in TR.values() for k in r["peers"].split()
    }
    data = read(P / "cbond-double-low-2026-11-30" / "inputs.json.gz")
    issue = {
        r["SECURITY_CODE"]: r["VALUE_DATE"][:10]
        for r in data["cb_list"]
        if r["VALUE_DATE"]
    }
    assert all(
        issue[k] > "2025-11-27"
        for k in allcodes - {x["code"] for x in load(HERE / "coupons.csv")}
    )


def mid(v):
    return sum(v[:4]) / 4


@pytest.mark.parametrize("book", BOOKS)
def test_replay(book):
    for name, allbooks in SRC.items():
        scale = name.split("_")[1]
        x = allbooks[book]
        out = STAT[name]["books"][book]
        profit = 0.0
        act = defaultdict(float)
        for r in x["orders"]:
            if r["status"] != "fill":
                continue
            y = TR[name, book, r["uid"]]
            spent = sum(p["price"] * p["qty"] for p in r["buys"]) * 1.003 / 1000
            received = sum(p["price"] * p["qty"] for p in r["sales"]) * 0.997 / 1000
            assert float(y["pnl"]) == pytest.approx(received - spent, abs=1e-8)
            profit += received - spent
            peers = OLD[r["target"]]["matches"][r["code"]] if r["leg"] == "M" else []
            assert peers == y["peers"].split()
            pnl = {}
            # Each buy lot is independently divided across all the sell dates.
            for k in [ETF] + peers:
                parts = 1 if k == ETF else 3
                gain = 0.0
                for v in r["buys"]:
                    t = (k, v["date"], v["time"])
                    p1 = mid(BARS[(scale, *t)])
                    amount = v["qty"] * v["price"] * 1.003 / 1000 / parts
                    act[t] += amount / p1
                    for w in r["sales"]:
                        t2 = (k, w["date"], w["time"])
                        p2 = mid(BARS[(scale, *t2)])
                        amt = amount * w["qty"] / r["qty"]
                        gain += amt * (p2 / p1 - 1)
                        act[t2] += amt / p1
                pnl[k] = gain
            assert float(y["etf_mid"]) == pytest.approx(pnl[ETF], abs=1e-7)
            assert float(y["mixed_mid"]) == pytest.approx(
                sum(pnl[k] for k in (peers or [ETF])), abs=1e-7
            )
        assert profit == pytest.approx(out["pnl"], abs=1e-6)
        assert profit == pytest.approx(x["nav"][-1][3] / 1e6 - 1e6, abs=1e-6)
        for t, n in act.items():
            r = REQ[name, book, *t]
            vol = BARS[scale, *t][-1] * (10 if t[0].startswith("11") else 1)
            assert n / vol == pytest.approx(float(r["participation"]), rel=1e-10)


def test_monthly_increment():
    idx = defaultdict(float)
    for (name, b, u), v in TR.items():
        for k, r in [
            ("raw", 0.0),
            ("etf", float(v["etf_mid"])),
            ("mix", float(v["mixed_mid"])),
            ("eto", float(v["etf_op"])),
        ]:
            idx[name, v["entry"][:7], k] += (float(v["pnl"]) - r) * (
                1 if b == "NMR" else -1
            )
    for v in MONTHS:
        for k in ("raw", "mix", "etf", "eto"):
            assert idx[v["scenario"], v["month"], k] == pytest.approx(
                float(v[k]), abs=1e-7
            )
        assert float(v["low"]) <= float(v["mix"]) + 1e-7 <= float(v["high"]) + 2e-7


def test_capacity():
    for name, s in CAP.items():
        scale, div = name.split("_")[1:]
        bound = 1 / int(div)
        requirements = defaultdict(lambda: defaultdict(float))
        for r in SRC[name]["NMR"]["orders"]:
            if r["status"] != "fill" or r["leg"] != "M":
                continue
            for k in OLD[r["target"]]["matches"][r["code"]]:
                amount = 0
                for a in r["buys"]:
                    t = (k, a["date"], a["time"])
                    q = a["qty"] * a["price"] * 1003 / 3e6 / mid(BARS[(scale, *t)])
                    amount += q
                    requirements[t][r["uid"]] += q
                for a in r["sales"]:
                    requirements[k, a["date"], a["time"]][r["uid"]] += (
                        amount * a["qty"] / r["qty"]
                    )
        weights = defaultdict(lambda: 1.0)
        for key, req in requirements.items():
            volume = BARS[scale, *key][-1] * (10 if key[0].startswith("11") else 1)
            assert (
                sum(q * float(LIMIT[name, u]["weight"]) for u, q in req.items())
                <= volume * bound + 1e-7
            )
            for u in req:
                weights[u] = min(weights[u], volume * bound / sum(req.values()))
        assert len(weights) == s["n"]
        for u, w in weights.items():
            assert float(LIMIT[name, u]["weight"]) == pytest.approx(w)
        z = 0.0
        for u, w in weights.items():
            v = TR[name, "NMR", u]
            z += w * (float(v["pnl"]) - float(v["mixed_mid"]))
        assert z == pytest.approx(s["vs_old"], abs=1e-7)


def test_bootstrap():
    for name, s in STAT.items():
        x = np.array([float(r["mix"]) for r in MONTHS if r["scenario"] == name])
        n = len(x)
        start = date.fromisoformat(name.split("_")[0])
        assert n == (2026 - start.year) * 12 + 12 - start.month
        starts = np.random.default_rng(262).integers(n, size=(19999, -(-n // 3)))
        total = np.zeros(19999)
        for j in range(n):
            total += x[(starts[:, j // 3] + j % 3) % n]
        assert np.quantile(total / n, [0.025, 0.975]) == pytest.approx(
            [s["mix"]["lo"], s["mix"]["hi"]]
        )
        assert s["mix"]["trim3"] == pytest.approx(sum(sorted(x)[:-3]))
    assert paths([0.0, 0.0, 0.0, 0.0])["hi"] == 0


def test_coupon_exposure():
    assert not any(v["peer_coupon"] == "True" for v in TR.values())
    assert all(r["leg"] == "R" for r in TR.values() if r["coupon"] == "True")
    assert all(r["nocoupon"] == pytest.approx(r["mix"]) for r in STAT.values())
