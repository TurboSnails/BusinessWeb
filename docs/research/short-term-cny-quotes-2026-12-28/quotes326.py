"""Reconcile each real contract day before comparing execution assumptions."""

import csv
import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from statistics import mean

from fetch326 import HERE, PREV, keys, plans

DAILY = HERE.parent / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
TIMES = [
    f"{i // 60:02d}:{i % 60:02d}:00"
    for start in (570, 780)
    for i in range(start, start + 120, 5)
]
UNITS = [200, 300, 200, 300]
SIDE = [1, -1, -1, 1]
WINS = ["cny", "before", "after", "june", "sept"]
FILL = {
    "open": None,
    "first": 0,
    "five": 1,
    "ten": 2,
    "quarter": 3,
    "avg": 0,
    "bad": 0,
    "good": 0,
    "ic5": 1,
    "if5": 1,
    "ic15": 3,
    "if15": 3,
}


def daily():
    with gzip.open(DAILY, "rt") as f:
        return {
            r["code"] + "-" + r["day"]: r
            for r in csv.DictReader(f)
            if r["code"][:2] in ("IC", "IF")
        }


def merge(bars):
    b = [x for x in bars if x[4] > 0]
    if not b:
        return None
    return [
        b[0][0],
        max(x[1] for x in b),
        min(x[2] for x in b),
        b[-1][3],
        sum(x[4] for x in b),
    ]


def legal(b):
    o, h, l, c, v = b[:5]
    return (
        v >= 0
        and v == int(v)
        and (
            not v
            or (
                0 < l <= min(o, c) <= max(o, c) <= h
                and all(p * 5 == int(p * 5) for p in b[:4])
            )
        )
    )


def compare(official, src, prior):
    k = 200 if official["code"].startswith("IC") else 300
    ref = [D(official[f]) for f in ["open", "high", "low", "close", "volume"]]
    assert [p * 10 for p in ref[:4]] + [ref[4]] == prior["daily"]
    z = {
        "daily": ref,
        "seen": bool(src),
        "valid": False,
        "strict": False,
        "full": False,
        "zero": 0,
    }
    if not src:
        return z
    calendar = official["day"]
    for r in src:
        assert r[0][:10].replace("-", "") == calendar
    grid = [r[0][11:] for r in src] == TIMES
    b = [list(map(D, r[1:])) for r in src]
    vol = [x[4] for x in b]
    day = merge(b)
    geom = all(map(legal, b))
    inside = all(x[2] * x[4] * k <= x[5] <= x[1] * x[4] * k for x in b)
    money = sum(x[5] for x in b) - D(official["turnover"]) * 10000
    oi = b[-1][6] - D(official["oi"])
    strict = grid and geom and day == ref
    valid = grid and all(legal(x) and x[4] > 0 for x in b[:4])
    z.update(
        grid=grid,
        geom=geom,
        strict=strict,
        valid=valid,
        full=strict and inside and abs(money) <= 1 and not oi,
        inside=inside,
        money=money,
        oi=oi,
        zero=vol.count(0),
        delta=[a - c for a, c in zip(day, ref, strict=True)],
        bars=b[:4],
        first=merge(b[:3]),
        second=merge(b[3:6]),
    )
    if prior["status"] == "ok":
        for name in ["first", "second"]:
            x = z[name]
            z[name + "Match"] = [p * 10 for p in x[:4]] + [x[4]] == prior[name]
            z[name + "Price"] = [p * 10 for p in x[:4]] == prior[name][:4]
    return z


def cents(y):
    return y.quantize(D("0.01"), rounding=ROUND_HALF_UP)


def trade(p):
    gross = sum(-s * k * v for s, k, v in zip(SIDE, UNITS, p, strict=True))
    fees = sum(
        cents(k * v / 10000) + D(".4") * k for k, v in zip(UNITS, p, strict=True)
    )
    return {
        "prices": p,
        "gross": gross,
        "net": gross - fees,
        "double": gross - 2 * fees,
    }


def price(q, i, mode):
    if (
        mode == "open"
        or (mode.startswith("ic") and i % 2)
        or (mode.startswith("if") and i % 2 == 0)
    ):
        return q["daily"][0]
    b = q["bars"][FILL[mode]]
    if mode == "avg":
        return b[5] / (b[4] * UNITS[i])
    if mode in ("bad", "good"):
        return b[1 if (SIDE[i] > 0) == (mode == "bad") else 2]
    return b[0]


def window(w, tape):
    ids = keys(w)
    q = [tape[k] for k in ids]
    valid = all(v["valid"] for v in q)
    result = {
        "keys": ids,
        "valid": valid,
        "strict": valid and all(v["strict"] for v in q),
        "full": valid and all(v["full"] for v in q),
    }
    runs = {
        mode: trade([price(v, i, mode) for i, v in enumerate(q)])
        for mode in FILL
        if valid or mode == "open"
    }
    assert runs["open"]["net"] == D(str(w["net"])).quantize(D(".01"))
    for check in ["valid", "strict"]:
        for extreme in ["bad", "good"]:
            p = []
            for i, v in enumerate(q):
                if v[check] and v["valid"]:
                    p.append(price(v, i, extreme))
                else:
                    p.append(
                        v["daily"][1 if (SIDE[i] > 0) == (extreme == "bad") else 2]
                    )
            runs[check + extreme] = trade(p)
    if valid:
        result["minimum"] = [min(int(v["bars"][idx][4]) for v in q) for idx in (0, 3)]
    return result | {"runs": runs}


def summary(rows, cond, common):
    a = [r for r in rows if all(r[k][cond] for k in (WINS if common else ["cny"]))]
    out = {"years": [r["year"] for r in a], "scenarios": {}}
    if not a:
        return out
    for m in FILL:
        z = [r["cny"]["runs"][m] for r in a]
        net = [t["net"] for t in z]
        v = {
            "mean": mean(net),
            "wins": sum(x > 0 for x in net),
            "worst": min(net),
            "trim": mean(sorted(net)[:-2]) if len(net) > 2 else None,
            "double": mean(t["double"] for t in z),
        }
        if common:
            for name, b, c in [("near", "before", "after"), ("term", "june", "sept")]:
                v[name] = mean(
                    x - (r[b]["runs"][m]["gross"] + r[c]["runs"][m]["gross"]) / 2
                    for x, r in zip(net, a, strict=True)
                )
        out["scenarios"][m] = v
    return out


def main():
    d = daily()
    old = json.loads((PREV / "results.json").read_text())
    src = json.loads(gzip.decompress((HERE / "bars.json.gz").read_bytes()))
    assert len(src) == 220 and src.keys() == old["contracts"].keys()
    tape = {k: compare(d[k], v, old["contracts"][k]) for k, v in src.items()}
    rows = []
    for r in plans():
        result = {n: window(w, tape) for n, w in r["windows"].items()}
        y = r["year"]
        prior = next(a["windows"]["cny"] for a in old["rows"] if a["year"] == y)
        rows.append(
            {
                "year": y,
                "sina": prior["variants"].get("second", {}).get("net"),
                **result,
            }
        )
    bounds = {
        m: mean(r["cny"]["runs"][m]["net"] for r in rows)
        for m in ["validbad", "validgood", "strictbad", "strictgood"]
    }
    stats = {
        mode: {
            tag: summary(rows, tag, mode == "common")
            for tag in ["valid", "strict", "full"]
        }
        for mode in ["cny", "common"]
    }
    for period in [rows[:4], rows[4:10]]:
        stats[str(period[0]["year"])] = summary(period, "valid", False)
    (HERE / "results.json").write_text(
        json.dumps(
            {"rows": rows, "stats": stats, "bounds": bounds, "tape": tape},
            default=float,
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )
    print(
        {
            k: sum(bool(v.get(k)) for v in tape.values())
            for k in ["seen", "grid", "geom", "inside", "valid", "strict", "full"]
        }
    )
    for r in rows:
        print(
            r["year"],
            r["cny"].get("minimum"),
            r["cny"]["full"],
            r["cny"]["runs"].get("quarter", {}).get("net"),
            r["sina"],
        )
    print(bounds)


if __name__ == "__main__":
    main()
