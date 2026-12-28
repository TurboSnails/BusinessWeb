"""Use the second quote feed and decimal accounting, independent of history356."""

import csv
import json
from datetime import date
from decimal import Decimal as D
from math import fsum, isclose

import numpy as np
from fetch356 import ARCHIVE, ROOT, read


def unit_metrics(hands, net):
    return {
        "n": len(net),
        "hands": fsum(hands) / len(net),
        "lot": fsum(net) / fsum(hands),
        "mean": fsum(net) / len(net),
    }


def main():
    r = json.loads((ROOT / "results.json").read_text())
    docs = json.loads((ROOT / "proof.json").read_text())
    bars = read(ROOT / "bars.json.gz")
    with (ROOT / "issues.csv").open() as handle:
        rows = list(csv.DictReader(handle))
    assert len(rows) == len(bars) == 482
    z = np.zeros((41, 2))
    net = []
    qty = []
    for a in rows:
        key = a["code"]
        d, o, c, *_ = bars[key][1][0]
        e = docs[key]
        n = D(e["values"][0]) * D(10)
        t = (date.fromisoformat(d) - date.fromisoformat(e["pay"])).days
        assert (
            d == a["listing"]
            and t == int(a["days"])
            and D(a["hands"]).quantize(D("1e-12")) == n
        )
        for price, col, bp, rate in [
            (o, "expected", 15, 20),
            (c, "end", 15, 20),
            (o, "fee", 65, 20),
            (o, "carry", 15, 40),
        ]:
            gain = (D(price) * (10000 - bp) / 1000 - 1000 - D(rate * t) / 365) * n
            assert abs(gain - D(a[col])) < D("1e-8")
            if col == "expected":
                net.append(float(gain))
        qty.append(float(n))
        dt = date.fromisoformat(a["sub"])
        m = 12 * (dt.year - 2019) + dt.month - 1
        z[m] += [net[-1], 1]
    early = unit_metrics(qty, net)
    err = z[:, 0] - early["mean"] * z[:, 1]
    w = np.maximum(0, 1 - np.abs(np.subtract.outer(np.arange(41), np.arange(41))) / 3)
    t = fsum(net) / np.sqrt(err @ w @ err)
    assert isclose(t, r["stats"]["t"]) and isclose(
        fsum(sorted(net)[:-10]) / 472, r["checks"]["trim"]
    )
    with (ARCHIVE / "short-term-cb-lottery-2026-12-28" / "issues.csv").open() as handle:
        later = list(csv.DictReader(handle))
    assert len(later) == 359 and not set(bars).intersection(a["code"] for a in later)
    recent = unit_metrics(
        [float(a["rate"]) for a in later], [float(a["expected"]) for a in later]
    )
    impact_n = (recent["hands"] - early["hands"]) * (early["lot"] + recent["lot"]) / 2
    impact_v = (recent["lot"] - early["lot"]) * (early["hands"] + recent["hands"]) / 2
    assert isclose(impact_n + impact_v, recent["mean"] - early["mean"])
    late = [k for k in docs if docs[k]["latePayment"]]
    assert late == ["110056"]
    extra = float(D(docs["110056"]["values"][0]) * 10 * 20 / 365)
    checks = dict(
        delayDelta=extra,
        t=t,
        early=early,
        recent=recent,
        quantity=impact_n,
        price=impact_v,
    )
    (ROOT / "audit.json").write_text(
        json.dumps(checks, allow_nan=False, indent=2) + "\n"
    )
    print(checks)


if __name__ == "__main__":
    main()
