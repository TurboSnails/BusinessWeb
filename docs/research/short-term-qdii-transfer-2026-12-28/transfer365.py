"""L-365. Freeze L-364 signal, fees, null and multiplicity, change products only."""

import gzip
import hashlib
import json
import sys
from decimal import ROUND_HALF_UP, Decimal
from statistics import mean
from types import SimpleNamespace

from fetch365 import FUNDS, HERE, OLD, write

sys.path.insert(0, str(HERE.parent / "short-term-qdii-gap-2026-12-28"))
import warning364 as base
from check364 import summary


def read(folder, key):
    return json.loads(gzip.decompress((folder / (key + ".json.gz")).read_bytes()))


def milli(s):
    v = Decimal(str(s)) * 1000
    assert v == int(v)
    return int(v)


def split(c, a, b, nav=False):
    day = "2022-07-04" if nav else "2022-07-05"
    return 4 if c == "159941" and a < day <= b else 1


def market(days, raw, mirror=None):
    m = SimpleNamespace(days=days, p={}, limits={}, closed=set())
    for c in FUNDS:
        assert not raw[c]["actions"]["dividends"]
        assert [
            s["date"] for s in raw[c]["actions"]["splits"] if s["date"] >= days[0]
        ] == (["2022-07-04"] if c == "159941" else [])
        q = {x[0]: milli(x[2]) for x in raw[c]["rows"] if x[0] >= days[0]}
        assert all(float(x[5]) > 0 for x in raw[c]["rows"] if x[0] >= days[0])
        if mirror:
            q = {d: milli(v[1]) for d, v in mirror[c]["rows"].items() if d >= days[0]}
        m.p[c] = []
        m.limits[c] = []
        prev = last = None
        for d in days:
            x = q.get(d)
            m.p[c].append((None, x) if x else None)
            lim = None
            if prev and x:
                ref = Decimal(prev) / split(c, last, d)
                lim = tuple(
                    int((ref * r / 10).to_integral_value(rounding=ROUND_HALF_UP))
                    for r in (9, 11)
                )
            m.limits[c].append(lim)
            if x:
                last, prev = d, x
    return m


def panel(m, c, ids, closed, delay=0):
    m.closed = closed
    rows = []
    for i in range(1, len(m.days) - 6 - delay):
        r = base.trade(m, c, i, delay)
        if r["status"] != "cash":
            k = split(c, r["entry"], r["exit"])
            r["units"] = k
            if k != 1:
                for name, cost in [("free", 0), ("gain", 10), ("double", 20)]:
                    r[name] = base.gain(r["buy"], r["sell"] * k, cost)
        rows.append(
            {"date": m.days[i], "warning": i in ids, "ann": ids.get(i, []), **r}
        )
    return rows


def phases(rows):
    results = []
    for offset in range(6):
        end = ""
        full = skip = 1.0
        n = removed = 0
        marked = False
        for r in rows[offset::6]:
            if r["date"] < end or r["status"] == "cash":
                continue
            end = r["exit"]
            n += 1
            marked |= r["status"] == "marked"
            g = 1 - r["gain"] / 100
            full *= g
            if r["warning"]:
                removed += 1
            else:
                skip *= g
        results.append(
            {
                "start": rows[offset]["date"],
                "n": n,
                "removed": removed,
                "marked": marked,
                "base": 100 * (full - 1),
                "filtered": 100 * (skip - 1),
                "delta": 100 * (skip - full),
            }
        )
    return results


def section(rows):
    if not any(r["warning"] for r in rows):
        return {"n": 0, "control": len(rows), "mean": None, "diff": None}
    return base.stats(rows)


def run():
    raw = read(OLD, "prices") | read(HERE, "prices")
    mirror = read(OLD, "mirror") | read(HERE, "mirror")
    ev = read(HERE, "evidence")
    details = json.loads((HERE / "halts.json").read_text())
    assert all(
        r["tag"] in ["to_close", "morning", "until_notice"] for r in details.values()
    )
    normal, stress = base.dates(ev, details)
    days = [r[0] for r in raw["510300"]["rows"] if r[0] >= "2022-05-31"]
    assert days[1] == base.START and days[-1] == "2026-11-27"
    m = market(days, raw)
    q = market(days, raw, mirror)
    results = {}
    events = {}
    for c in FUNDS:
        ids = base.signals(days, ev[c]["notices"])
        nav = ev[c]["nav"]
        rows = panel(m, c, ids, normal)
        events[c] = rows
        a = [r for r in rows if r["warning"]]
        for r in rows:
            if r["status"] == "sold" and r["entry"] in nav and r["exit"] in nav:
                x, y = r["entry"], r["exit"]
                r["nav"] = 100 * (nav[y] * split(c, x, y, True) / nav[x] - 1)
                r["residual"] = -r["free"] - r["nav"]
        sub = [r for r in a if "nav" in r]
        s = base.stats(rows)
        s.update(base.infer(rows, s, c))
        stricter = panel(m, c, ids, stress)
        s.update(
            before=section([v for v in rows if v["date"] < base.CUT]),
            after=section([v for v in rows if v["date"] >= base.CUT]),
            notices=sum(len(v["ann"]) for v in a),
            trim=mean(sorted(r["gain"] for r in a)[:-10]),
            account=base.account(a),
            delay=base.stats(panel(m, c, ids, normal, 1)),
            stress=base.stats(stricter),
            stressMarked=[r for r in stricter if r["status"] == "marked"],
            mirror=base.stats(panel(q, c, ids, normal)),
            quoteDiff=[
                days[i]
                for i, (left, right) in enumerate(zip(m.p[c], q.p[c], strict=True))
                if left != right
            ],
            decomposition={
                "n": len(sub),
                "price": -mean(r["free"] for r in sub),
                "nav": mean(r["nav"] for r in sub),
                "residual": mean(r["residual"] for r in sub),
            },
            phases=phases(rows),
            diagnostic=summary(rows),
        )
        results[c] = s
    base.holm(results)
    for c, s in results.items():
        s["watch"] = bool(s["before"]["n"] and s["after"]["n"] and base.passed(s))
        print(c, s["n"], s["mean"], s["t"], s["holm"], s["watch"])
    paths = [
        OLD / "prices.json.gz",
        OLD / "mirror.json.gz",
        *(
            HERE / f
            for f in [
                "prices.json.gz",
                "mirror.json.gz",
                "evidence.json.gz",
                "halts.json",
            ]
        ),
    ]
    inputs = {
        str(p.relative_to(HERE.parent)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in paths
    }
    write("events", events)
    (HERE / "results.json").write_text(
        json.dumps({"inputs": inputs, "funds": results}, indent=2, allow_nan=False)
        + "\n"
    )


if __name__ == "__main__":
    run()
