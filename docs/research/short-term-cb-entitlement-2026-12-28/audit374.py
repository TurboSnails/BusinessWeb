"""Independent entitlement and decimal cash ledger, with a separate opening quote check."""

import csv
import gzip
import json
import math
from collections import Counter
from datetime import date
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def archive(p):
    with gzip.open(p) as f:
        return json.load(f)


def verify():
    register = {}
    for file in (
        ROOT / "short-term-allot-2026-12-25/issues.json.gz",
        HERE / "register.json.gz",
    ):
        register.update({r["SECURITY_CODE"]: r for r in archive(file)["rows"]})
    older = archive(ROOT / "short-term-cb-history-2026-12-28/bars.json.gz")
    sale = ROOT / "short-term-cb-sale-2026-12-27"
    newer = archive(sale / "raw.json.gz")
    extra = archive(sale / "checks.json.gz")["checks"]
    daily = {
        v["code"]: v["days"][0]
        for v in json.loads(
            (ROOT / "short-term-cb-open-2026-12-28/prices.json").read_text()
        )
    }
    with (HERE / "events.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == len({x["code"] for x in rows}) == 841
    report = json.loads((HERE / "results.json").read_text())
    net = []
    months = Counter()
    checked = 0
    fallback = []
    diffs = []
    eligible = 0
    for x in rows:
        k = x["code"]
        r = register[k]
        amt = D(str(r["FIRST_PER_PREPLACING"]))
        paid = int(amt >= 1)
        assert int(x["exercise"]) == paid and x["stock"] == r["CONVERT_STOCK_CODE"]
        eligible += paid
        start = r["PUBLIC_START_DATE"][:10]
        end = r["LISTING_DATE"][:10]
        assert (start, end) == (x["sub"], x["listing"])
        quote = older.get(k) or newer.get(k) or extra[k].get("qq", [None, []])
        alt = next((D(p[1]) for p in quote[1] if p[0] == end), None)
        actual = D(x["opening"])
        if alt is not None:
            assert abs(alt - actual) <= D(".001")
            checked += 1
            if alt != actual:
                diffs.append(k)
        else:
            fallback.append(k)
        if k in daily:
            assert (
                daily[k]["date"] == end
                and daily[k]["volume"] > 0
                and D(daily[k]["open"]) == 1000 * actual
            )
        else:
            assert D(quote[1][0][-1]) > 0
        assert actual > 70 and x["sold"] == "1"
        t = (date.fromisoformat(end) - date.fromisoformat(start)).days
        assert t == int(x["days"])
        for field, mult, bps, rate in [
            ("net", D(1), 15, 20),
            ("cost", D(1), 65, 40),
            ("discount", D(".9"), 15, 20),
        ]:
            receipt = actual * mult * (10000 - bps) / 1000
            amount = paid * (receipt - 1005 - D(t * rate) / 365)
            assert abs(D(x[field]) - amount) < D("0.0000001")
            if field == "net":
                net.append(amount)
    mean = sum(net) / len(net)
    for r, v in zip(rows, net):
        key = (int(r["year"]) - 2019) * 12 + int(r["month"][-2:]) - 1
        months[key] += v - mean
    # Bartlett covariance as sum of all three-month moving sums squared.
    variance = sum(sum(months[i + j] for j in range(3)) ** 2 for i in range(-2, 95)) / 3
    stat = float(sum(net) / variance.sqrt())
    assert math.isclose(stat, report["t"]) and math.isclose(
        float(mean), report["all"]["avg"]
    )
    assert report["all"]["count"] == eligible
    return {
        "checked": len(rows),
        "outsideQuotes": checked,
        "noOutsideQuote": fallback,
        "withinOneTick": diffs,
        "exercise": eligible,
        "netMean": float(mean),
        "t": stat,
    }


if __name__ == "__main__":
    result = verify()
    (HERE / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)
