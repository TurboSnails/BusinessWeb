"""Check date alignment, turnover, fills and post-close price differences independently."""

import gzip
import json
from collections import Counter
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "cbond-double-low-2026-11-30"


def read(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def daily_agg(records):
    bydate = {}
    for date, ret in records:
        bydate.setdefault(date, []).append(ret)
    return mean(mean(rr) for rr in bydate.values()) if bydate else None


def check_trade(x, ds, t, ten, delay, prices):
    use = 1 if ten else 0
    i = t + 1 + delay
    ref = prices[ds[t]][1]
    if delay and ds[t + 1] in prices:
        ref = prices[ds[t + 1]][1]
    cap = (Decimal(str(ref)) * Decimal("1.05")).quantize(
        Decimal(".001"), rounding=ROUND_FLOOR
    )
    assert x["buy_day"] == ds[i] and float(cap) == x["cap"]
    p = prices[ds[i]][use] if ds[i] in prices else None
    if p is None or p > float(cap):
        assert x["qty"] == 0 and x["net"] == 0
        return
    qty = int(Decimal(10000) / (cap * Decimal("1.0015"))) * 10
    assert x["qty"] == qty and x["quote"] == p
    mark = ref
    for j in range(i, i + (10 if ten else 5) + 11):
        day = ds[j]
        q = prices.get(day)
        if j >= i + (10 if ten else 5) and q:
            band = (Decimal(str(mark)) * Decimal(".8")).quantize(
                Decimal(".001"), rounding=ROUND_HALF_UP
            )
            if day < "2022-08-01" or q[use] > float(band):
                assert x["sell_day"] == day and q[use] == x["sell"]
                net = (qty * q[use] * 0.9985 - qty * p * 1.0015) / (qty * p * 1.0015)
                assert abs(net - x["net"]) < 1e-12
                return
        if q:
            mark = q[1]
    assert x["status"] == "zero" and x["net"] == -1


def account_check(orders, ds, events):
    # Independent day ledger using per-trade cumulative cash flows, never consuming same-day proceeds.
    import numpy as np

    changes = np.zeros(len(ds))
    value = changes.copy()
    ix = {d: i for i, d in enumerate(ds)}
    for code in orders["orders"]:
        q = events[code]
        first = ix[q["buy_day"]]
        last = ix[q["sell_day"]]
        changes[first] -= q["qty"] * q["quote"] * 1.0015
        changes[last] += q["qty"] * q["sell"] * 0.9985
        value[first:last] += np.array(q["marks"]) * q["qty"]
    nav = 1e6 + np.cumsum(changes) + value
    assert ds == [row[0] for row in orders["daily"]]
    assert np.allclose(nav, [row[-1] for row in orders["daily"]], rtol=0, atol=1e-6)
    assert abs(nav[-1] - orders["nav"]) < 1e-6


def compare():
    import sys

    sys.path.insert(0, str(OLD))
    from common_data import load_snapshot

    ds = json.loads((HERE / "calendar.json").read_text())
    idx = {d: i for i, d in enumerate(ds)}
    events = read(HERE / "events.json.gz")
    ac = read(HERE / "accounts.json.gz")
    res = json.loads((HERE / "results.json").read_text())
    px = {
        k: {d: [o, c] for d, o, c, v in rows if min(o, c, v) > 0}
        for k, rows in read(HERE / "quotes.json.gz").items()
    }
    raw = load_snapshot()
    em = {
        c: {d: p for d, p, *_ in rows if p and d <= ds[-1]}
        for c, rows in raw["cb_daily"].items()
    }
    diffs = {}
    check = Counter()
    bad = []
    checks = 0
    matched = set()
    for r in events:
        if r["status"] != "ok":
            bad.append(r)
            continue
        t = idx[r["date"]]
        for h in ["five", "ten"]:
            for n in ["main", "later"]:
                for k, x in r[h][n].items():
                    check_trade(x, ds, t, h == "ten", int(n == "later"), px[k])
                    checks += 1
                    check[x["status"]] += 1
                    matched.update(
                        (k, ds[j])
                        for j in range(t, idx[x.get("sell_day", x["buy_day"])] + 1)
                    )
    for k, d in sorted(matched):
        if d in px[k] and d in em[k]:
            diffs[k, d] = abs(px[k][d][1] / em[k][d] - 1)
    out = {
        "missing": bad,
        "checked_legs": checks,
        "status": dict(check),
        "unique_marks": len(matched),
        "compared": len(diffs),
        "max_rel": max(diffs.values()),
        "over_5bp": sum(v > 0.0005 for v in diffs.values()),
        "over_50bp": [
            [k, d, px[k][d][1], em[k][d]] for (k, d), v in diffs.items() if v > 0.005
        ],
        "rules": {},
    }
    for rule, v in res.items():
        cohort = [r for r in events if rule in r.get("rules", [])]
        main = "ten" if rule == "R10" else "five"
        orders = {r["code"]: r[main]["main"][r["code"]] for r in cohort}
        account_check(ac[rule], [d for d in ds if d >= "2018-01-01"], orders)
        assert len(cohort) == v["n"]
        stats = {}
        for label in ["net", "a", "b"]:
            pairs = []
            for r in cohort:
                book = r[main]["main"]
                x = book[r["code"]]
                control = (
                    mean(book[j]["gross"] for j in r[label]) if label != "net" else 0
                )
                pairs.append((r["date"], x["net"] - control))
            stats[label] = daily_agg(pairs)
            if pairs:
                assert abs(stats[label] - v["avg"][label]) < 1e-12
        if main == "ten":
            alt = []
            for r in cohort:
                k = r["code"]
                x = orders[k]
                if x["qty"] and x["sell_day"] in em[k] and x["buy_day"] in em[k]:
                    alt.append(
                        (
                            r["date"],
                            em[k][x["sell_day"]]
                            * 0.9985
                            / (em[k][x["buy_day"]] * 1.0015)
                            - 1,
                        )
                    )
                elif not x["qty"]:
                    alt.append((r["date"], 0.0))
            stats["east_fixed_fills"] = daily_agg(alt)
            stats["east_n"] = len(alt)
        out["rules"][rule] = stats
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print({k: v for k, v in out.items() if k not in ["over_50bp", "missing", "rules"]})


if __name__ == "__main__":
    compare()
