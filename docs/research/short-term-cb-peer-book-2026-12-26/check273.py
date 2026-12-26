"""Second pass using the outstanding orders, integer notional and a daily inventory ledger."""

import gzip
import json
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent


def read(name):
    return json.loads(gzip.decompress((ROOT / (name + ".json.gz")).read_bytes()))


def quote(row, hour, buy, limit, remaining, den, d):
    bars = [r for r in row[3] if r[0] == hour]
    if len(bars) != 1:
        return None
    _, op, hi, lo, cl, v = bars[0]
    if v <= 0 or min(op, cl) < lo or hi < max(op, cl) or lo <= 0:
        return None
    px = (op + hi + lo + cl) / 4
    if buy:
        px = int(np.ceil(px))
        if max(op, px) > limit or max(op, px) >= round(1.2 * row[0]):
            return None
    else:
        px = int(px)
        if min(op, px) <= round(0.8 * row[0]):
            return None
    qty = min(remaining // 10, v // den // 10) * 10
    if qty:
        return {
            "date": d,
            "time": hour,
            "qty": qty,
            "price": px,
            "bad": min(hi, limit) if buy else lo,
            "volume": v,
            "qc": row[2],
        }


def audit(data, b, name, den):
    tape = data["tape"]
    days = data["days"]
    requests = defaultdict(list)
    for r in data["tickets"]:
        if name != "NR" or r["leg"] != "M":
            requests[r["entry"]].append(r)
    lookup = {o["uid"]: o for o in b["orders"] + b["slots"]}
    assert len(lookup) == len(b["orders"]) + len(b["slots"])
    cash = 10**12
    holdings = {}
    usage = Counter()
    totals = defaultdict(Counter)
    for i, d in enumerate(days):
        free = cash // 10**11
        locked = set(holdings)
        intended = {}
        shared = defaultdict(list)
        for t in requests[d]:
            o = lookup.pop(t["uid"])
            assert t.items() <= o.items()
            k = t["code"]
            if k in locked or free == 0:
                assert o["status"] == ("occupied" if k in locked else "cash")
                continue
            locked.add(k)
            free -= 1
            if name == "NBR" and t["leg"] == "M":
                assert o["status"] == "reserved"
                for c in data["peers"][k]:
                    state = (
                        "merge" if c in shared else "conflict" if c in locked else "new"
                    )
                    assert o["bonds"][c] == state
                    if state != "conflict":
                        locked.add(c)
                        shared[c].append(k)
            else:
                intended[k] = (o, 3)
        for c, parents in shared.items():
            o = lookup.pop("B" + d + c)
            assert (o["leg"], o["code"], o["entry"], o["parents"]) == (
                "B",
                c,
                d,
                parents,
            )
            assert round(o["cap"] * 1000) == tape[c][d][0] * 21 // 20
            intended[c] = (o, len(parents))
        for k, (o, count) in intended.items():
            limit = round(o["cap"] * 1000)
            n = o["wanted"]
            assert (
                n % 10 == 0
                and n * limit * 3009 <= count * 10**11 < (n + 10) * limit * 3009
            )
            part = quote(tape[k][d], "11:30", True, limit, n, den, d)
            if part is None:
                assert o["status"] == "miss" and o["qty"] == 0
                continue
            assert (
                o["status"] == "fill"
                and o["buys"] == [part]
                and o["qty"] == part["qty"]
            )
            assert k not in holdings and o["cost"] == o["qty"] * part["price"] * 1003
            cash -= o["cost"]
            assert cash >= 0
            usage[k, d, "11:30"] += part["qty"]
            due = i + {"N": 10, "B": 5, "M": 5, "R": 5}[o["leg"]]
            assert days[due] == o["target"]
            holdings[k] = [o, due, o["qty"], []]
        mark = 0
        for k, h in list(holdings.items()):
            o, due, left, sold = h
            row = tape[k][d]
            if i >= due:
                for hour in (["10:30"] if i > due else []) + [
                    "11:30",
                    "14:00",
                    "15:00",
                ]:
                    part = quote(row, hour, False, None, left, den, d)
                    if not part:
                        continue
                    sold.append(part)
                    usage[k, d, hour] += part["qty"]
                    cash += part["qty"] * part["price"] * 997
                    left -= part["qty"]
                h[2] = left
            if left and i < due + 10:
                mark += left * row[1] * 1000
                continue
            assert (
                sold == o["sales"]
                and d == o["end"]
                and i - due == o["delay"]
                and o["remaining"] == left == 0
            )
            pnl = sum(z["qty"] * z["price"] for z in sold) * 997 - o["cost"]
            bad = (
                sum(z["qty"] * z["bad"] for z in sold) * 997
                - o["buys"][0]["bad"] * o["qty"] * 1003
            )
            assert (pnl, bad) == (o["pnl"], o["adverse"])
            month = totals[o["entry"][:7]]
            leg = o["leg"]
            month[leg] += pnl
            month[leg + "cost"] += o["cost"]
            month["bad"] += bad
            month["fund"] += (
                sum(
                    (
                        date.fromisoformat(z["date"]) - date.fromisoformat(o["entry"])
                    ).days
                    * z["qty"]
                    for z in sold
                )
                * o["buys"][0]["price"]
                * 1003
                / 18250
            )
            if leg == "B":
                month["fees"] += 3 * (o["cost"] // 1003 + (pnl + o["cost"]) // 997)
            del holdings[k]
        assert b["nav"][i] == [d, cash, mark, mark + cash]
    assert not lookup and not holdings and len(b["nav"]) == len(days)
    for (k, d, hour), qty in usage.items():
        (v,) = [r[5] for r in tape[k][d][3] if r[0] == hour]
        assert qty % 10 == 0 and qty * den <= v
    print(den, name, len(b["orders"]), len(usage), cash / 1e6)
    return totals


def stats(xs):
    blocks = np.array([np.roll(xs, -i)[:6] for i in range(39)])
    ids = np.random.default_rng(273).integers(0, 39, (19999, 7))
    means = blocks[ids].reshape(19999, 42)[:, :39].mean(axis=1)
    return {
        "total": sum(xs),
        "trim": sum(sorted(xs)[:-3]),
        "ci": np.percentile(means, [2.5, 97.5]).tolist(),
    }


def decompose(a, b):
    ca, cb = a["Mcost"], b["Bcost"]
    r = a["M"] / ca if ca else 0
    s = b["B"] / cb if cb else 0
    base = min(ca, cb)
    return {
        "common": base / 1e6,
        "equal": base * (r - s) / 1e6,
        "extraM": (ca - base) * r / 1e6,
        "extraB": -(cb - base) * s / 1e6,
    }


def main():
    data = read("input")
    runs = read("books")
    res = json.loads((ROOT / "results.json").read_text())
    out = {}
    for den, books in runs.items():
        flows = {name: audit(data, b, name, int(den)) for name, b in books.items()}
        baseline = res[den]["delta"]
        parts = {}
        assert sorted({d[:7] for d in data["days"]}) == list(baseline["months"])
        for m, reported in baseline["months"].items():
            a, b = flows["NMR"][m], flows["NBR"][m]
            direct = (a["M"] - b["B"]) / 1e6
            other = (a["N"] + a["R"] - b["N"] - b["R"]) / 1e6
            net = direct + other
            for k, val in {
                "direct": direct,
                "other": other,
                "net": net,
                "adverse": (a["bad"] - b["bad"]) / 1e6,
                "funded": net + (b["fund"] - a["fund"]) / 1e6,
                "noPeerFee": net - b["fees"] / 1e6,
            }.items():
                assert abs(reported[k] - val) < 1e-6
            z = decompose(a, b)
            assert abs(z["equal"] + z["extraM"] + z["extraB"] - direct) < 1e-6
            parts[m] = dict(
                **z,
                M=a["M"] / 1e6,
                B=b["B"] / 1e6,
                costM=a["Mcost"] / 1e6,
                costB=b["Bcost"] / 1e6,
            )
        for k, v in baseline["stats"].items():
            for item, val in stats([r[k] for r in baseline["months"].values()]).items():
                np.testing.assert_allclose(val, v[item], rtol=0, atol=1e-6)
        result = {
            k: sum(z[k] for z in parts.values()) for k in next(iter(parts.values()))
        }
        result.update(
            both=sum(z["common"] > 0 for z in parts.values()),
            equalStats=stats([z["equal"] for z in parts.values()]),
        )
        print(den, result)
        out[den] = {"summary": result, "months": parts}
    (ROOT / "allocation.json").write_text(
        json.dumps(out, indent=1, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
