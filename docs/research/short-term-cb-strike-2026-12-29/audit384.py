"""Second execution path. Rebuild from pre-cutoff bars, disclosures and bond opening prices."""

import csv
import gzip
import json
import math
import sys
from collections import defaultdict
from datetime import date
from decimal import Decimal as D
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ARCH = HERE.parent
sys.path.insert(0, str(HERE.parents[2] / "research-py"))
# isort: split
from factorlab import store


def load(p):
    with gzip.open(p) as f:
        return json.load(f)


def exposures(rows):
    paid = defaultdict(float)
    out = defaultdict(float)
    for r, w in rows:
        due = float(r["hands"]) * 1000 * w
        paid[r["pay"]] += due
        out[r["listing"]] += due
    bal = peak = 0
    for d in sorted(paid.keys() | out.keys()):
        bal += paid[d]
        if bal > peak:
            peak, day = bal, d
        bal -= out[d]
    assert abs(bal) < 1e-5
    return {
        "sum": sum(paid.values()),
        "peakDate": day,
        "peak": peak,
        "maxDue": max(paid.values()),
    }


def check_t(ds, den, target):
    resid = [0.0] * 71
    mean = math.fsum(ds.values()) / sum(den.values())
    for day, x in ds.items():
        d = date.fromisoformat(day)
        resid[(d.year - 2017) * 12 + d.month - 9] += x - mean * den[day]
    v = math.fsum(
        a * b * (1 - abs(i - j) / 3)
        for i, a in enumerate(resid)
        for j, b in enumerate(resid)
        if abs(i - j) < 3
    )
    assert (
        abs(mean - target["mean"]) < 1e-8
        and abs(math.fsum(ds.values()) / math.sqrt(v) - target["t"]) < 1e-9
    )


def main():
    with (HERE / "issues.csv").open() as f:
        rows = list(csv.DictReader(f))
    result = json.loads((HERE / "results.json").read_text())
    issues = load(ARCH / "short-term-allot-2026-12-25/issues.json.gz")["rows"]
    reg = {
        r["SECURITY_CODE"]: r
        for r in issues
        if r["SECURITY_CODE"] in {z["code"] for z in rows}
    }
    bond = load(ARCH / "short-term-newcb-2026-12-25/quotes.json.gz")
    early = json.loads(
        (ARCH / "short-term-cb-pause-issues-2026-12-29/proof.json").read_text()
    )
    mid = json.loads((ARCH / "short-term-cb-history-2026-12-28/proof.json").read_text())
    draws = load(ARCH / "short-term-cb-lottery-2026-12-28/draws.json.gz")
    lo, hi = pd.Timestamp("2017-09-01"), pd.Timestamp("2023-08-01")
    assert hi < store.lockbox_start("cn")
    path = store.market_dir("cn") / "prices.parquet"
    filters = [("date", ">=", lo), ("date", "<=", hi)]
    days = sorted(
        pd.read_parquet(path, columns=["date"], filters=filters)
        .date.dt.strftime("%Y-%m-%d")
        .unique()
    )
    stocks = list({r["stock"] for r in rows})
    bars = pd.read_parquet(
        path,
        columns=["code", "date", "close", "volume", "is_suspended"],
        filters=[*filters, ("code", "in", stocks)],
    ).set_index(["date", "code"])
    options = defaultdict(list)
    scores = {}
    for r in rows:
        k = r["code"]
        v = reg[k]
        prev = days[days.index(r["sub"]) - 1]
        assert (
            r["prev"] == prev == v["SECURITY_START_DATE"][:10]
            and r["disclosed"] <= prev
        )
        bar = bars.loc[(pd.Timestamp(prev), v["CONVERT_STOCK_CODE"])]
        assert (
            bar.volume > 0
            and not bar.is_suspended
            and D(str(bar.close)) == D(r["close"])
        )
        strike = D(str(v["INITIAL_TRANSFER_PRICE"]))
        scores[k] = D(str(bar.close)) / strike
        assert (scores[k] >= 1) == (r["A"] == "True") and abs(
            float(scores[k]) * 100 - float(r["parity"])
        ) < 1e-10
        if k in early:
            (rate,) = {D(x) for doc in early[k]["notices"] for x in doc["values"]}
            lots = rate * 10
        elif k in mid:
            (rate,) = mid[k]["values"]
            lots = D(rate) * 10
        else:
            draw = draws[k]
            count = draw["last"] - draw["first"] + 1
            total = sum(
                (draw["last"] - int(s)) // 10 ** len(s)
                - (draw["first"] - 1 - int(s)) // 10 ** len(s)
                for s in draw["suffix"]
            )
            assert total == draw["wins"]
            lots = D(total) * 1000 / count
        assert abs(lots - D(r["hands"])) < D("1e-9")
        (op,) = [
            D(str(b[1])) for b in bond[k] if b[0] == v["LISTING_DATE"][:10] and b[3] > 0
        ]
        assert op == D(r["opening"])
        duration = (
            date.fromisoformat(r["listing"]) - date.fromisoformat(r["pay"])
        ).days
        cash = lots * (op * D("9.985") - 1000 - D(20) * duration / 365)
        assert abs(cash - D(r["expected"])) < D("1e-7")
        r["cash"] = float(cash)
        options[r["sub"]].append(r)
    assert len(rows) == len(reg) == 765
    sums = {}
    for k in "AB":
        ds = {}
        den = {}
        edge = {}
        for day, g in options.items():
            if k == "B" and len(g) < 2:
                continue
            want = min(g, key=lambda r: (-scores[r["code"]], r["code"]))
            if k == "B":
                assert [r for r in g if r["B"] == "True"] == [want]
            ds[day] = sum(r["cash"] for r in g if r[k] == "True")
            den[day] = len(g) if k == "A" else 1
            edge[day] = ds[day] - sum(r["cash"] for r in g) * den[day] / len(g)
        check_t(ds, den, result["tests"][k]["cash"])
        check_t(edge, den, result["tests"][k]["benchmark"])
        worst = min(edge, key=edge.get)
        sums[k] = {
            "net": sum(ds.values()),
            "worstVsBase": worst,
            "exWorst": sum(edge.values()) - edge[worst],
        }
    multi = [r for r in rows if int(r["count"]) > 1]
    funds = {k: exposures([(r, 1) for r in rows if r[k] == "True"]) for k in "AB"}
    funds["full"] = exposures([(r, 1) for r in rows])
    funds["multi"] = exposures([(r, 1) for r in multi])
    funds["uniform"] = exposures([(r, 1 / int(r["count"])) for r in multi])
    print(sums, funds)
    (HERE / "audit.json").write_text(
        json.dumps({"verified": len(rows), "summary": sums, "funds": funds}, indent=2)
        + "\n"
    )


if __name__ == "__main__":
    main()
