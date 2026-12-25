"""Exchange dates and trade accounting. All returns in decimals."""

from collections import Counter, defaultdict
from datetime import date
from math import floor
from statistics import median

from source213 import read, write

Q = read("quotes.json.gz")
F = read("facts.json.gz")
D = sorted(Q["510300"]["bars"])
I = {d: i for i, d in enumerate(D)}
RULES = {"pre": (-2, -1), "cross": (-1, 0), "post": (0, 3), "pay": (-1, 1)}
MODES = ("base", "double", "tick", "open")
FEE = 0.0008
BUDGET = 100000


def days(a, b):
    return (date.fromisoformat(a) - date.fromisoformat(b)).days


def reconcile():
    rows = []
    for k, _, r, x, c, p in read("distribution.json.gz")["rows"]:
        if k not in F or x < "2013":
            continue
        f = F[k]
        match = [r, x, float(c), p] in f["actions"]
        assert match or k == "159336"
        notes = [(t, key) for t, key, _ in f["notes"] if 0 < days(r, t) <= 30]
        docs = [
            (t, key, f["documents"][key])
            for t, key in notes
            if key in f["documents"] and f["documents"][key]["dates"][1] == x
        ]
        reason = ""
        t = key = None
        R, P = r, p
        if any(r <= d <= x for d, *_ in f["splits"]):
            reason = "split"
        elif len(docs) != 1:
            reason = "no_unique_document"
        else:
            t, key, doc = docs[0]
            R, _, P = doc["dates"]
            if not R or not P:
                reason = "incomplete"
            elif R not in I or x not in I or P not in I or I[R] + 1 != I[x] or P < x:
                reason = "dates"
            elif not 0 < days(R, t) <= 30:
                reason = "notice"
        rows.append(
            {
                "code": k,
                "ex": x,
                "cash": float(c),
                "record": R,
                "pay": P,
                "raw_record": r,
                "raw_pay": p,
                "notice": t,
                "key": key,
                "f10": match,
                "reason": reason,
            }
        )
    assert len(rows) == len({(r["code"], r["ex"]) for r in rows}) == 599
    return rows


ACTIONS = reconcile()
CASH = defaultdict(dict)
for a in ACTIONS:
    CASH[a["code"]][a["ex"]] = (a["cash"], a["pay"] or a["raw_pay"])


def liquid(k, i, j):
    bars = Q[k]["bars"]
    if i < 20 or any(D[i - 20] <= s[0] <= D[j] for s in F[k]["splits"]):
        return 0
    amounts = [bars[d][5] for d in D[i - 20 : i] if d in bars and min(bars[d]) > 0]
    if len(amounts) < 20:
        return 0
    m = median(amounts)
    return m if m >= 1000 else 0


def signal(a, rule):
    k = a["code"]
    if a["reason"]:
        return a["reason"]
    anchor = I[a["pay"] if rule == "pay" else a["ex"]]
    i, j = [anchor + off for off in RULES[rule]]
    if j >= len(D):
        return "cutoff"
    if a["notice"] >= D[i]:
        return "late"
    amount = liquid(k, i, j)
    if not amount:
        return "liquidity_or_split"
    peers = [
        (-liquid(u, i, j), u)
        for u, f in F.items()
        if u != k and f["index"] == F[k]["index"]
    ]
    peer = min(peers)[1] if peers and min(peers)[0] < 0 else None
    return {
        "code": k,
        "entry": D[i],
        "exit": D[j],
        "ex": a["ex"],
        "amount": amount,
        "peer": peer,
    }


def payout(k, d):
    return CASH[k].get(d, (0, None))[0]


def simulate(k, i, j, mode="base"):
    bars = Q[k]["bars"]
    a = D[i]
    field = 0 if mode == "open" else 1
    offset = 0.001 if mode == "tick" else 0
    fee = FEE * (2 if mode == "double" else 1)
    ref = bars[D[i - 1]][1] - payout(k, a)
    cap = floor(1050 * ref + 1e-8) / 1000
    qty = 100 * floor(BUDGET / (cap * (1 + fee) * 100))
    bar = bars.get(a)
    if (
        not bar
        or min(bar) <= 0
        or bar[field] + offset > cap + 1e-9
        or bar[field] >= 1.095 * ref
        or not qty
    ):
        return {
            "qty": 0,
            "end": None,
            "cost": 0,
            "proceeds": 0,
            "gross": 0,
            "net": 0,
            "raw": 0,
            "cash": 0,
            "unresolved": False,
        }
    buy = bar[field] + offset
    last = bar[1]
    paid = 0
    unresolved = True
    for h in range(i + 1, min(j + 11, len(D))):
        d = D[h]
        cash = payout(k, d)
        paid += cash
        last -= cash
        b = bars.get(d)
        if b and min(b) > 0:
            if h >= j and b[field] > 0.905 * last:
                sell = b[field] - offset
                unresolved = False
                break
            last = b[1]
    if unresolved:
        sell = last
    assert not any(a < s[0] <= d for s in F[k]["splits"])
    cost = qty * buy * (1 + fee)
    proceeds = qty * sell * (1 - fee)
    assert cost <= BUDGET + 1e-6
    return {
        "qty": qty,
        "end": d,
        "buy": buy,
        "sell": sell,
        "cost": cost,
        "proceeds": proceeds,
        "gross": (sell + paid) / buy - 1,
        "net": (proceeds + paid * qty) / cost - 1,
        "raw": sell / buy - 1,
        "cash": paid / buy,
        "unresolved": unresolved,
    }


def event(s):
    k = s["code"]
    a, b = s["entry"], s["exit"]
    i, j = I[a], I[b]
    trade = {m: simulate(k, i, j, m) for m in MODES}
    peer = (
        {m: simulate(s["peer"], i, j, m) for m in ["base", "open"]} if s["peer"] else {}
    )
    t = trade["base"]
    nav = Q[k]["nav"]
    d = t["end"] or b
    y = (
        (nav[d] + sum(c for x, (c, _) in CASH[k].items() if a < x <= d)) / nav[a] - 1
        if a in nav and d in nav
        else None
    )
    return dict(**s, trades=trade, controls=peer, nav=y)


def main():
    print("records", Counter(a["reason"] for a in ACTIONS))
    print("corrected", sum(a["pay"] != a["raw_pay"] for a in ACTIONS))
    write("actions.json.gz", ACTIONS)
    data = {}
    for r in RULES:
        items = [signal(a, r) for a in ACTIONS]
        drop = Counter(x for x in items if isinstance(x, str))
        records = [event(s) for s in items if isinstance(s, dict)]
        print(r, len(records), drop)
        data[r] = {"excluded": drop, "events": records}
    write("events.json.gz", data)


if __name__ == "__main__":
    main()
