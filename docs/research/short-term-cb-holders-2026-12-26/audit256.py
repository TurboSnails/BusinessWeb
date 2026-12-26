"""Bound holdings from disclosed bond positions. No strategy selection."""

import csv
from collections import Counter, defaultdict
from statistics import mean, median

from fetch256 import HERE, PAR, SRC, days, read, save


def rows(name):
    with (HERE / name).open() as fh:
        return list(csv.DictReader(fh))


def bound(row):
    if not row["threshold"]:
        return None, None
    if row["fund"]:
        return int(row["fund"]), int(row["fund"])
    return 0, int(row["threshold"])


def change(first, last):
    x, y = bound(first)
    a, b = bound(last)
    if a is None or x is None:
        return None, None
    return a - y, b - x


def exposure(row, day, f, p):
    basket = p.get(f["day"], {}).get("basket")
    entry = basket.get(row["code"]) if basket else None
    shares = f["-1"]["shares"]
    unit = f["unit"]
    qty = entry[0] if entry else None
    estimate = qty * 10 * shares / unit if entry else None
    if not basket:
        state = "missing"
    elif not entry:
        state = "absent"
    elif qty == 0:
        state = "zero"
    elif not row["threshold"]:
        state = "unknown"
    elif qty * 10 * shares > unit * int(row["threshold"]):
        state = "above"
    else:
        state = "below_or_equal"
    return {
        "day": day,
        "prior": f["-1"]["date"],
        "shares": shares,
        "pcf": f["day"],
        "unit_shares": unit,
        "hands": qty,
        "estimate": estimate,
        "state": state,
    }


def build():
    ds = days()
    fund = read(PAR / "fund.json")
    p = read(SRC / "extra.json.gz")
    pairs = rows("pairs.csv")
    dates = {r["when"]: r["day"] for r in pairs}
    review = {r["id"]: r for r in rows("review.csv")}
    holdings = {}
    for r in rows("auto.csv"):
        k = r["kind"], r["when"], r["code"]
        assert k not in holdings
        if r["reason"] != "ok":
            r.update(review.pop(r["id"]))
        r["published"] = r["path"].split("/")[1]
        r["low"], r["high"] = bound(r)
        if k[0] != "issue":
            day = dates[k[1]]
            f = fund[day]
            assert (
                ds[ds.index(day) + 1] == f["day"]
                and ds[ds.index(day) - 1]
                == f["-1"]["date"]
                <= k[1]
                < day
                < r["published"]
            )
            r.update(exposure(r, day, f, p))
        else:
            assert r["published"] < r["listed"] <= k[1]
        r["evidence"] = r.get("evidence", "")
        holdings[k] = r
    assert not review and len(holdings) == 171
    save("holdings.csv", list(holdings.values()))
    events = {
        (r["roll"], r["code"]): r
        for r in rows(SRC / "events.csv")
        if r["rule"] == "M1P"
    }
    baskets = {(r["roll"], r["code"]): r for r in rows(PAR / "basket.csv")}
    out = []
    for pair in pairs:
        when = pair["when"]
        code = pair["code"]
        new = holdings["new", when, code]
        old = holdings["old", when, pair["peer"]]
        issue = holdings["issue", when, code]
        lo, hi = change(issue, new)
        key = pair["day"], code
        ev = events[key]
        delta = float(ev["net"]) - float(ev["B_gross"])
        if key in baskets:
            b = baskets[key]
            assert abs(delta - float(b["excess"])) < 1e-10 and int(b["D1"]) == (
                new["hands"] if new["hands"] is not None else -1
            )
        result = dict(
            **pair, entry=ev["entry"], excess=delta, min_change=lo, max_change=hi
        )
        for name, r in [("issue", issue), ("new", new), ("old", old)]:
            for field in [
                "id",
                "threshold",
                "fund",
                "low",
                "high",
                "estimate",
                "state",
            ]:
                result[name + "_" + field] = r.get(field)
        out.append(result)
    save("paired.csv", out)
    return list(holdings.values()), out


def rate(g, k):
    return mean(int(bool(r[k])) for r in g)


def summary(h, p):
    for k in ["issue", "new", "old"]:
        group = [r for r in h if r["kind"] == k]
        valid = [r for r in group if r["threshold"]]
        print(
            k,
            len(group),
            len(valid),
            rate(valid, "fund"),
            median(int(r["threshold"]) for r in valid),
            Counter((r.get("state"), bool(r["fund"])) for r in group),
        )
    valid = [r for r in p if r["new_threshold"] and r["old_threshold"]]
    groups = defaultdict(list)
    for r in valid:
        groups[r["when"]].append(r)
    monthly = []
    for d, g in sorted(groups.items()):
        same = {}
        for k in ["new", "old"]:
            same[k + "_rate"] = rate(g, k + "_fund")
            same[k + "_above"] = sum(r[k + "_state"] == "above" for r in g)
        for hit in [True, False]:
            vals = [r["excess"] for r in g if bool(r["new_fund"]) == hit]
            same["hit" if hit else "unseen"] = mean(vals) if vals else None
        monthly.append(dict(when=d, n=len(g), **same))
    save("monthly.csv", monthly)
    for k in ["new", "old"]:
        print(
            k,
            rate(valid, k + "_fund"),
            mean(r[k + "_rate"] for r in monthly),
            median(int(r[k + "_threshold"]) for r in valid),
        )
    print(Counter((bool(r["new_fund"]), bool(r["old_fund"])) for r in valid))
    print(
        "bounds",
        sum(r["min_change"] != None for r in p),
        sum(max(r["min_change"] or 0, 0) for r in p),
    )
    for r in p:
        if r["new_fund"] or r["new_state"] == "above":
            print(
                r["code"],
                r["issue_threshold"],
                r["new_fund"],
                r["min_change"],
                r["new_estimate"],
                r["new_threshold"],
            )


if __name__ == "__main__":
    summary(*build())
