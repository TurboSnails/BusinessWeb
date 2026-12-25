"""Hold original tickets fixed. Check both endpoints and preserve every rejection."""

from collections import Counter
from itertools import combinations

import pandas as pd

from fetch211 import FROM, HERE, read, requests, write

# isort: split
from calibrate199 import validate
from events209 import DS, IX, m, market

FEE = 0.0015


def labels(scale):
    return [
        f"{n // 60:02d}:{n % 60:02d}"
        for start in (570, 780)
        for n in range(start + scale, start + 121, scale)
    ]


def check(scale, k, d, rows, quote):
    exp = labels(scale)
    regular = [b for b in rows if b[0] <= "15:00"]
    factor = 10 if k.startswith("11") else 1
    op, _, vol = quote
    ratio = sum(b[-1] for b in rows) * factor / vol
    why = "ok"
    if [b[0] for b in regular] != exp:
        why = "labels"
    elif not all(
        v > 0 and 0 < low <= min(o, c) <= max(o, c) <= hi
        for _, o, hi, low, c, v in regular
    ):
        why = "bar"
    elif abs(m.mill(op) - m.mill(regular[0][1])) > 1:
        why = "open"
    elif abs(ratio - 1) > 0.050000001:
        why = "volume"
    result = {
        "scale": scale,
        "code": k,
        "date": d,
        "status": why,
        "op": op,
        "volume": vol,
        "ratio": ratio,
        "extra": len(rows) - len(regular),
        "first_open": regular[0][1] if regular else None,
    }
    if why == "ok":
        result.update(
            price=regular[1][1],
            high=regular[0][2],
            low=regular[0][3],
            shares=int(regular[0][5] * factor),
        )
    return result


def price_check(bars, q):
    assert all(validate().values())
    parts = {}
    for key, v in bars.items():
        scale, k = key.split("-")
        s = int(scale)
        for d, rows in v["days"].items():
            parts[s, k, d] = check(s, k, d, rows, q[k][d])
    counts = []
    for a, b in combinations(FROM, 2):
        overlap = []
        for (s, k, d), r in parts.items():
            if (
                s != a
                or r["status"] != "ok"
                or parts.get((b, k, d), {}).get("status") != "ok"
            ):
                continue
            finer = bars[f"{b}-{k}"]["days"][d]
            overlap.append(abs(m.mill(r["price"]) - m.mill(finer[a // b][1])))
        counts.append(
            {
                "coarse": a,
                "fine": b,
                "days": len(overlap),
                "different": sum(i > 0 for i in overlap),
                "max_mill": max(overlap, default=None),
            }
        )
    return parts, counts


def capacity(n, x, y, pct):
    return min(n, (min(x, y) * pct // 100) // 10 * 10)


def assess(k, r, scale, parts, q, qty=0):
    if "buy" not in r:
        assert r["gross"] == 0
        return {"status": "no_order", "original": 0.0, "shift": 0.0}
    assert r["status"] == "exit"
    d, e = r["entry"], r["end"]
    b, s = parts[scale, k, d], parts[scale, k, e]
    out = {
        "status": "ok",
        "original": r["net"] if qty else r["gross"],
        "end": e,
        "open_buy": r["buy"],
        "open_sell": r["sell"],
        "cap": r["cap"],
        "buy_check": b["status"],
        "sell_check": s["status"],
    }
    if b["status"] != "ok" or s["status"] != "ok":
        out["status"] = "incomplete"
        return out
    if m.mill(s["price"]) <= m.bound(r["marks"][-1], False):
        out["status"] = "floor"
        return out
    buy, sell = b["price"], s["price"]
    can = m.mill(buy) <= m.mill(r["cap"]) and m.mill(buy) < m.bound(
        q[k][DS[IX[d] - 1]][1], True
    )
    rate = FEE if qty else 0
    out.update(
        later_buy=buy,
        later_sell=sell,
        allowed=can,
        shift=sell * (1 - rate) / (buy * (1 + rate)) - 1 if can else 0.0,
    )
    if not qty:
        return out

    def pnl(x, y):
        return qty * (y * (1 - FEE) - x * (1 + FEE))

    both = pnl(buy, sell) if can else 0.0
    worst = pnl(min(b["high"], r["cap"]), s["low"])
    out.update(
        buy_only=pnl(buy, r["sell"]) if can else 0.0,
        sell_only=pnl(r["buy"], sell),
        both=both,
        worst=worst if b["high"] <= r["cap"] else min(0.0, worst),
        buy_share=qty / b["shares"],
        sell_share=qty / s["shares"],
        buy_volume=b["shares"],
        sell_volume=s["shares"],
    )
    for pct in [1, 5]:
        n = capacity(qty, b["shares"], s["shares"], pct) if can else 0
        out[f"qty{pct}"] = n
        out[f"limited{pct}"] = both * n / qty
    return out


def main():
    tape = requests()
    _, q, _, _ = market()
    parts, counts = price_check(read(HERE / "bars.json.gz"), q)
    pd.DataFrame(parts.values()).to_csv(HERE / "checks.csv", index=False)
    write(HERE / "overlap.json", counts)
    targets = []
    peers = []
    for uid, (t, timing, names) in tape.items():
        for scale, start in FROM.items():
            if t.entry < start:
                continue
            y = assess(t.code, names[t.code], scale, parts, q, int(t.qty))
            row = dict(
                uid=uid,
                leg=t.leg,
                entry=t.entry,
                code=t.code,
                scale=scale,
                timing=timing,
                qty=int(t.qty),
                pnl=t.pnl,
                **y,
            )
            assert abs(row["original"] * t.cost - t.pnl) < 1e-5
            targets.append(row)
            if scale != 60:
                continue
            matched = []
            for k, r in names.items():
                if k == t.code:
                    continue
                rec = dict(
                    uid=uid,
                    entry=t.entry,
                    leg=t.leg,
                    code=k,
                    **assess(k, r, scale, parts, q),
                )
                peers.append(rec)
                matched.append(rec)
            if all("shift" in r for r in matched):
                for col in ["original", "shift"]:
                    row["control_" + col] = sum(r[col] for r in matched) / len(matched)
    for filename, rows in [("targets", targets), ("peers", peers)]:
        print(filename, Counter(x["status"] for x in rows))
        pd.DataFrame(rows).to_csv(
            HERE / f"{filename}.csv", index=False, float_format="%.12f"
        )
    print(counts)


if __name__ == "__main__":
    main()
