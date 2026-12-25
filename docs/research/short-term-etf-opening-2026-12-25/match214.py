"""Independent re-pricing and past-only ETF matched windows, L-214."""

from datetime import date
from functools import lru_cache
from statistics import mean, median

from fetch214 import HERE, PREV, read, write

Q = read(PREV / "quotes.json.gz")
F = read(PREV / "facts.json.gz")
D = sorted(Q["510300"]["bars"])
I = {d: i for i, d in enumerate(D)}
DAY = [date.fromisoformat(d) for d in D]
A = {(a["code"], a["ex"]): a for a in read(PREV / "actions.json.gz")}
EVENTS = read(PREV / "events.json.gz")["cross"]["events"]
FEE = 0.0008


def cash(k, d):
    return A.get((k, d), {}).get("cash", 0)


def net(b, s, c):
    return ((1 - FEE) * s + c) / ((1 + FEE) * b) - 1


def components(k, a, x):
    b, r = Q[k]["bars"][a][:2]
    s, f = Q[k]["bars"][x][:2]
    c = cash(k, x)
    v = net(b, s, c)
    gross = (s + c) / b - 1
    return {
        "net": v,
        "gross": gross,
        "fees": v - gross,
        "holding": (r - b) / b,
        "night": (s + c - r) / b,
        "sell": (s - f) / b,
        "closing": (f + c - r) / b,
    }


def minus(a, b):
    return {k: a[k] - b[k] for k in a}


def average(rows):
    return {k: mean(r[k] for r in rows) for k in rows[0]}


@lru_cache(None)
def eligible(k, i):
    a, x = D[i : i + 2]
    if i < 20 or (k, a) in A or (k, x) in A:
        return False
    if any(D[i - 20] <= d <= x for d, *_ in F[k]["splits"]):
        return False
    bars = Q[k]["bars"]
    if not all(d in bars and min(bars[d]) > 0 for d in D[i - 20 : i + 2]):
        return False
    return median(bars[d][5] for d in D[i - 20 : i]) >= 1000


def matches(e, pair):
    k = e["code"]
    a, x = e["entry"], e["ex"]
    p = e["peer"] if pair else None
    if pair and (
        not p or (p, a) in A or (p, x) in A or e["controls"]["open"]["end"] != x
    ):
        return []
    j = I[a]
    notice = A[k, x]["notice"]
    hits = []
    for i in range(j - 1, max(j - 127, 19), -1):
        if (
            D[i + 1] >= notice
            or DAY[i + 1].weekday() != DAY[j + 1].weekday()
            or DAY[i + 1] - DAY[i] != DAY[j + 1] - DAY[j]
        ):
            continue
        if eligible(k, i) and (not p or eligible(p, i)):
            hits.append(i)
        if len(hits) == 12:
            break
    return hits


def comparison(e, pair):
    k = e["code"]
    p = e["peer"] if pair else None
    indices = matches(e, pair)

    def value(a, x):
        r = components(k, a, x)
        return minus(r, components(p, a, x)) if p else r

    if len(indices) < 6:
        return {"ordinary": [D[i] for i in indices]}
    old = average([value(D[i], D[i + 1]) for i in indices])
    current = value(e["entry"], e["ex"])
    return {
        "ordinary": [D[i] for i in indices],
        "current": current,
        "history": old,
        "diff": minus(current, old),
    }


def analyze(e):
    k = e["code"]
    a = e["entry"]
    x = e["ex"]
    t = e["trades"]["open"]
    z = components(k, a, x)
    assert t["qty"] and t["end"] == x and abs(z["net"] - t["net"]) < 1e-10
    return {
        "code": k,
        "entry": a,
        "ex": x,
        "peer": e["peer"],
        "notice": A[k, x]["notice"],
        "rate": cash(k, x) / Q[k]["bars"][a][1],
        "event": z,
        "single": comparison(e, False),
        "pair": comparison(e, True),
    }


def main():
    rows = [analyze(e) for e in EVENTS]
    write(HERE / "matched.json.gz", rows)
    print(len(rows), [sum("diff" in e[g] for e in rows) for g in ("single", "pair")])


if __name__ == "__main__":
    main()
