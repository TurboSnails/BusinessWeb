"""Independent ledger reconstruction and prespecified checks on the cross-dividend exit."""

import gzip
import json
import math
from collections import Counter, defaultdict
from statistics import mean, median

from fetch277 import DAILY, ROOT


def load(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def replay(panel, ledger, h):
    trades, path = ledger
    cash = 10**12
    recv = delay = 0
    holdings = {}
    due = {}
    orders = {}
    days = panel["days"]
    by_day = defaultdict(list)
    for d, c, side, n, price, want in trades:
        by_day[d].append((c, side, n, price, want))
    for i, (d, cc, rr, vv) in enumerate(path):
        assert days[i] == d
        for c, n in holdings.items():
            recv += n * 10 * panel["divs"][c].get(d, 0)
        for c, side, n, px, want in by_day[d]:
            q = panel["tape"][c]
            assert n % 100 == 0 and n * 100 <= q[d][4] and px == q[d][0]
            if side == "buy":
                assert c not in holdings and n <= want
                cash -= n * px * 1001
                assert cash >= 0
                holdings[c] = n
                due[c] = i + h
                orders[c, days[i + h]] = n
            else:
                assert side == "sell" and holdings[c] == want and i >= due[c]
                cash += n * px * 999
                delay += n * (px - q[days[due[c]]][0]) * 999
                holdings[c] -= n
                if holdings[c] == 0:
                    del holdings[c]
        val = sum(n * panel["tape"][c][d][3] * 1000 for c, n in holdings.items())
        assert (cc, rr, vv) == (cash, recv, val)
    assert not holdings
    return delay / 1e6, orders


def summarize(rows):
    daily = defaultdict(list)
    for r in rows:
        daily[r[0]].append(r[2:])
    means = [list(map(mean, zip(*arr))) for arr in daily.values()]
    return {
        "n": len(rows),
        "days": len(daily),
        "avg": list(map(mean, zip(*means))),
        "dates": [min(daily), max(daily)] if daily else [],
    }


def main():
    p = load(DAILY)
    ds = p["days"]
    tape = p["tape"]
    det = load(ROOT / "details.json.gz")
    hours = load(ROOT / "hours.json.gz")["bars"]
    five = load(ROOT / "five.json.gz")["bars"]
    res = {}
    for k, h in [("before", 1), ("after", 3), ("cross", 1)]:
        res[k], orders = replay(p, det[k]["ledger"], h)
    recorded = {
        (e["c"], d["d"]): e["net"] for d in det["cross"]["base"] for e in d["events"]
    }
    events = []
    group = defaultdict(list)
    ratios = []
    qc = Counter()
    for c, _, pub, r, x, div, _ in p["events"]:
        i = ds.index(r)
        tx = tape[c]
        past = [tx.get(d) for d in ds[i - 20 : i]]
        if (
            pub >= r
            or len(past) != 20
            or not all(row and min(row) > 0 for row in past)
            or median(row[5] for row in past) < 3000000
        ):
            continue

        def net(price, tx=tx, r=r, div=div):
            basis = tx[r][0] * 1.001
            return (price * 0.999 - basis + div / 100) / basis * 1e4

        base = net(tx[x][0])
        assert math.isclose(recorded.pop((c, r)), base, abs_tol=1e-8)
        events.append([r, c, base])
        hr = hours[c].get(x, {})
        if (
            sorted(hr) == ["10:30:00", "11:30:00", "14:00:00", "15:00:00"]
            and hr["11:30:00"][4]
            and [
                hr["10:30:00"][0],
                max(v[1] for v in hr.values()),
                min(v[2] for v in hr.values()),
            ]
            == tx[x][:3]
        ):
            row = [r, c, base, net(hr["11:30:00"][0])]
            group["all"].append(row)
            group[
                "strict" if hr["15:00:00"][3] == tx[x][3] else "closeConflict"
            ].append(row)
        z = five[c].get(x, {})
        if not z:
            continue
        a = z.get("09:35:00")
        b = z.get("09:40:00")
        if not a or not b or min(a[4], b[4]) <= 0:
            qc["missing"] += 1
        elif a[0] != tx[x][0]:
            qc["open"] += 1
        else:
            group["minutes"].append([r, c, base, net(a[3]), net(b[0])])
            if (c, x) in orders:
                ratios.append([x, c, orders[c, x], a[4]])
    assert not recorded
    stat = {k: summarize(a) for k, a in group.items()}
    stat["open"] = summarize(events)
    stat["delayedProfit"] = res
    stat["excluded5"] = qc
    frac = [n / v for _, _, n, v in ratios]
    stat["size"] = (
        {
            "n": len(frac),
            "median": median(frac),
            "max": max(frac),
            "above": sum(r > 1 for r in frac),
        }
        if frac
        else None
    )
    sold = {
        (c, d): n for d, c, side, n, *_ in det["cross"]["ledger"][0] if side == "sell"
    }
    fills = [[d, c, sold.get((c, d), 0), v] for d, c, n, v in ratios]
    stat["excessFills"] = sum(n > v for d, c, n, v in fills)
    print(stat)
    (ROOT / "check.json").write_text(
        json.dumps(
            {
                "summary": stat,
                "fills": fills,
                "orders": ratios,
                "minutes": group["minutes"],
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
