"""Audit first prints, holding the new bond account and calendar fixed."""

from collections import Counter
from statistics import median

import pandas as pd

from calibrate199 import validate
from fetch199 import AUDIT, HERE, START, read, write

# isort: split
from account196 import calendars, run
from market196 import OLD, bound, mill

SCENARIOS = ["base", "buy", "sell", "both", "adverse"]


def labels(scale):
    return [
        f"{x // 60:02d}:{x % 60:02d}"
        for start in (570, 780)
        for x in range(start + scale, start + 121, scale)
    ]


def valid(b):
    _, op, hi, lo, cl, v = b
    return v > 0 and 0 < lo <= min(op, cl) <= max(op, cl) <= hi


def check(rows, scale, k, d, ref, qq, units):
    expected = labels(scale)
    bars = {b[0]: b for b in rows if b[0] in expected}
    first, second = expected[:2]
    o, c, vol = ref
    status = "ok"
    if first not in bars or second not in bars:
        status = "absent"
    elif len(bars) != sum(b[0] in expected for b in rows):
        status = "duplicate"
    elif not valid(bars[first]) or not valid(bars[second]):
        status = "invalid"
    elif abs(mill(bars[first][1]) - mill(o)) > 1:
        status = "price"
    unit = 10 if k.startswith("11") else 1
    ratio = sum(b[-1] for b in rows) * unit / vol
    flags = [
        flag
        for (code, m), flag in units.items()
        if code[:2] == k[:2] and m == str(scale)
    ]
    verified = len(flags) == 2 and all(flags) and abs(ratio - 1) <= 0.05 + 1e-10
    full = (
        verified
        and status == "ok"
        and list(bars) == expected
        and all(map(valid, bars.values()))
    )
    out = {
        "code": k,
        "minutes": scale,
        "day": d,
        "status": status,
        "extra": len(rows) - len(bars),
        "ratio": ratio,
        "verified": verified,
        "full": full,
        "first_volume": bars[first][-1] * unit if verified and status == "ok" else None,
        "daily_open": o,
        "bar_open": bars[first][1] if first in bars else None,
        "daily_close": c,
        "close_1500": bars["15:00"][4] if "15:00" in bars else None,
        "last_close": rows[-1][4] if rows else None,
        "daily_volume": vol,
        "qq_open": None,
        "qq_close": None,
        "qq_volume": None,
        "outside": None,
    }
    if d in qq:
        a, b, high, low, v = qq[d]
        out.update(
            qq_open=a,
            qq_close=b,
            qq_volume=v * 10,
            outside=any(
                mill(r[2]) > mill(high) + 1 or mill(r[3]) < mill(low) - 1
                for r in bars.values()
            ),
        )
    return out, [bars[first], bars[second]] if status == "ok" else []


def sale(r, sell, ds, prices):
    if mill(sell) > bound(r["marks"][-1], False):
        return sell, r["end"], r["marks"]
    end = ds.index(r["end"])
    marks = r["marks"].copy()
    for i in range(end, ds.index(r["entry"]) + 20):
        marks.append(prices[ds[i]][1] if ds[i] in prices else marks[-1])
        if ds[i + 1] in prices:
            op = prices[ds[i + 1]][0]
            if mill(op) > bound(marks[-1], False):
                return op, ds[i + 1], marks
    return 0.0, ds[end - len(r["marks"]) + 20], marks


def simulate(r, b, s, ds, q, case, fee):
    buy, sell = r["buy"], r["sell"]
    end, marks = r["end"], r["marks"]
    if case in ["buy", "both"]:
        buy = b[1][1]
        prev = q[ds[ds.index(r["entry"]) - 1]][1]
        if mill(buy) > mill(r["cap"]) or mill(buy) >= bound(prev, True):
            return None
    if case in ["sell", "both"]:
        sell, end, marks = sale(r, s[1][1], ds, q)
    if case == "adverse":
        buy = min(b[0][2], r["cap"])
        sell = s[0][3]
        if b[0][2] > r["cap"] and sell * (1 - fee) > buy * (1 + fee):
            return None
    return {
        "buy": buy,
        "sell": sell,
        "end": end,
        "marks": marks,
        "net": sell * (1 - fee) / (buy * (1 + fee)) - 1,
    }


def analyze(scale, bars, rows, orders, ds, prices, qq, units):
    observations = []
    checks = []
    accounts = {case: [] for case in ("base", "both")}
    eligible = {r["code"] for r in rows if "buy" in r and r["date"] >= START[scale]}
    assert eligible == set(bars)
    for r in rows:
        k = r["code"]
        meta = {f: r[f] for f in ["code", "date", "entry", "size", "venue"]}
        if k not in bars:
            for z in accounts.values():
                z.append(meta)
            continue
        order = orders[k]
        leg = {}
        for name, day in (("entry", r["entry"]), ("end", r["end"])):
            audit, leg[name] = check(
                bars[k]["days"][day], scale, k, day, prices[k][day], qq[k], units
            )
            audit["leg"] = name
            audit["share"] = (
                order["qty"] / audit["first_volume"] if audit["first_volume"] else None
            )
            checks.append(audit)
        rec = meta | {
            "minutes": scale,
            "end": r["end"],
            "qty": order["qty"],
            "cap": r["cap"],
            "orig_pnl": order["pnl"],
            "full": all(v["full"] for v in checks[-2:]),
            "used": all(leg.values()),
        }
        if rec["used"]:
            rec.update(
                high_buy=leg["entry"][0][2],
                low_sell=leg["end"][0][3],
                next_buy=leg["entry"][1][1],
                next_sell=leg["end"][1][1],
                open_buy=r["buy"],
                open_sell=r["sell"],
            )
            for case in SCENARIOS:
                for bps in [15, 30]:
                    fee = bps / 10000
                    pos = simulate(
                        r, leg["entry"], leg["end"], ds, prices[k], case, fee
                    )
                    field = case + str(bps)
                    rec[field] = pos["net"] if pos else 0.0
                    rec[field + "_pnl"] = (
                        order["qty"]
                        * (pos["sell"] * (1 - fee) - pos["buy"] * (1 + fee))
                        if pos
                        else 0.0
                    )
                    if bps == 15:
                        rec[case + "_filled"] = bool(pos)
                        if case in accounts:
                            accounts[case].append(
                                meta | pos | {"cap": r["cap"]} if pos else meta
                            )
                            rec[case + "_exit"] = pos["end"] if pos else None
            assert abs(rec["base15_pnl"] - rec["orig_pnl"]) < 1e-6
        else:
            for z in accounts.values():
                z.append(meta)
        observations.append(rec)
    return observations, checks, accounts


def main():
    archive = read(HERE / "bars.json.gz")
    qq = read(HERE / "daily.json.gz")
    units = validate()
    rows = [r for r in read(AUDIT / "trades.json.gz") if r["stage"] == "later"]
    original = read(AUDIT / "book.json.gz")["later"]
    orders = {r["code"]: r for r in original["15"]["orders"]}
    assert len(rows) == 174 and set(orders) == {r["code"] for r in rows if "buy" in r}
    ds = calendars()["later"]
    prices = {
        k: {d: (o, c, v) for d, o, c, v in q if min(o, c, v) > 0}
        for k, q in read(OLD / "later_quotes.json.gz").items()
        if k in orders
    }
    checks = []
    trades = []
    books = {}
    for scale in START:
        z, a, b = analyze(
            scale, archive[str(scale)], rows, orders, ds, prices, qq, units
        )
        checks.extend(a)
        trades.extend(z)
        print(
            scale,
            len(z),
            sum(r["used"] for r in z),
            sum(r["full"] for r in z),
            Counter(r["status"] for r in a),
        )
        for venue in ["11", "12"]:
            ratios = [r["ratio"] for r in a if r["code"].startswith(venue)]
            print(venue, min(ratios), median(ratios), max(ratios))
        if scale == 60:
            for bps in (15, 30):
                assert run(ds, rows, bps) == original[str(bps)]
                books[str(bps)] = {k: run(ds, v, bps) for k, v in b.items()}
                if all(r["used"] for r in z):
                    assert books[str(bps)]["base"] == original[str(bps)]
    pd.DataFrame(checks).to_csv(HERE / "coverage.csv", index=False)
    pd.DataFrame(trades).to_csv(HERE / "trades.csv", index=False)
    write(HERE / "books.json.gz", books)


if __name__ == "__main__":
    main()
