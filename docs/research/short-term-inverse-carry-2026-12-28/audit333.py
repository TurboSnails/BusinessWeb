"""Independent decimal cash book and volume-capped fills on the original sizing."""

import csv
import gzip
import json
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from decimal import ROUND_CEILING
from decimal import Decimal as D

import pandas as pd
from fetch333 import FACE, HERE, OLD

SPOT = D("0.00115")
FEE = D("0.00065")
STEP = {"BTC": D("0.00001"), "ETH": D("0.0001")}


def payments():
    marks = {}
    with gzip.open(HERE / "bars.csv.gz", "rt") as fp:
        for c, k, t, a, _, _ in csv.reader(fp):
            if k == "mark":
                marks[c, int(t)] = D(a)
    for item in json.loads((HERE / "repairs.json").read_text()):
        for c, k, t, a, _, _ in item["recovered"]:
            if k == "mark":
                marks[c, int(t)] = D(a)
    out = defaultdict(list)
    for group in json.loads(gzip.decompress((HERE / "rates.json.gz").read_bytes())):
        for page in group:
            for r in page["rows"]:
                c = r["symbol"][:3]
                t = r["fundingTime"] // 3600000 * 3600000
                dt = datetime.fromtimestamp(t / 1000, tz=UTC)
                assert dt.hour in [0, 8, 16]
                px = D(r["markPrice"] or 0) or marks[c, t]
                out[c, dt.date()].append((D(r["fundingRate"]), px))
    return out


def fill(tape, c, day, k, buy, start, quantity, limit):
    rest = quantity
    units = STEP[c] if k == "spot" else D(1)
    value = D(0)
    rows = []
    for minute in range(start, 1200, 5):
        v, a, b, d = tape[c, k, day, minute]
        if limit:
            v, a = (b, d) if buy else (v - b, a - d)
        size = min(rest, ((v / 100) // units) * units) if limit else rest
        if size <= 0:
            continue
        cash = size * a / v
        rows.append([minute, float(size), float(cash), float(v)])
        value += cash
        rest -= size
        if not rest:
            break
    assert not rest, (c, day, k, buy, rest)
    return value, minute + 5, rows


def trade(tape, p, r, cap):
    c, day, end = r["coin"], r["day"], r["exit"]
    begin = datetime.fromisoformat(day).date()
    assert str(begin + timedelta(days=10)) == end
    assert len(p[c, begin]) == 3 and sum(a for a, _ in p[c, begin]) > D(".00036")
    contracts = D(r["contracts"])
    face = contracts * FACE[c]
    assert contracts == D(r["capital"]) * D(".35") // FACE[c]
    v, a, _, _ = tape[c, "perp", day, 1015]
    q = (contracts * a / v).quantize(STEP[c], rounding=ROUND_CEILING)
    assert q == D(r["buyCoin"])
    records = {}
    cash, time, records["spotBuy"] = fill(tape, c, day, "spot", True, 1025, q, cap)
    short, finish, records["short"] = fill(
        tape, c, day, "perp", False, time, contracts, cap
    )
    cover, time, records["cover"] = fill(
        tape, c, end, "perp", True, 1030, contracts, cap
    )
    flow = [x for i in range(1, 11) for x in p[c, begin + timedelta(days=i)]]
    assert len(flow) == 30
    paid = sum(face * rate / mark for rate, mark in flow)
    assert q - short * FEE >= short / 2
    coins = q + paid + cover - short - FEE * (short + cover)
    to_sell = coins // STEP[c] * STEP[c]
    proceeds, close, records["spotSell"] = fill(
        tape, c, end, "spot", False, time, to_sell, cap
    )
    net = proceeds * (1 - SPOT) - cash * (1 + SPOT)
    if not cap:
        assert abs(net - D(r["pnl"])) < D("0.000001") and to_sell == D(r["sellCoin"])
    return {
        "day": day,
        "exit": end,
        "initial": float(r["capital"]),
        "pnl": float(net),
        "charged": float(net - D(r["capital"]) * 4 / 100 * 10 / 365),
        "baseline": float(r["pnl"]),
        "openExtra": finish - 1035,
        "closeExtra": close - 1040,
        "records": records,
    }


def overlap(c):
    a = pd.read_csv(HERE / "events.csv.gz")
    x = a[(a.coin == c) & (a.period == "main") & (a["mode"] == "normal")][
        ["day", "active", "net"]
    ]
    b = pd.read_csv(OLD / "events.csv.gz")
    y = b[(b.rule == c + "10") & (b.hour == 17) & ~b.missIn & ~b.missOut][
        ["day", "active", "net"]
    ]
    z = x.merge(y, on="day", validate="one_to_one")
    assert set(x.day) - set(z.day) == {"2022-05-18", "2022-05-28"}
    results = {}
    for k, g in z.groupby(["active_x", "active_y"]):
        results[str(int(k[0])) + str(int(k[1]))] = {
            "n": len(g),
            "inverse": g.net_x.mean(),
            "linear": g.net_y.mean(),
        }

    def held(df, start):
        return set().union(
            *(
                set(pd.date_range(r[start], r["exit"], inclusive="left"))
                for r in df.to_dict("records")
            )
        )

    ib = pd.read_csv(HERE / "orders.csv.gz")
    lb = pd.read_csv(OLD / "orders.csv.gz")
    i = held(ib[(ib.coin == c) & (ib["mode"] == "normal")], "day")
    l = held(lb[(lb.rule == c + "10") & (lb["mode"] == "normal")], "date")
    return {"events": results, "exposed": len(i), "shared": len(l & i)}


def run():
    tape = {}
    with gzip.open(HERE / "tape.csv.gz", "rt") as fp:
        for r in csv.DictReader(fp):
            key = r["coin"], r["kind"], r["day"], int(r["minute"])
            assert key not in tape
            tape[key] = tuple(
                D(r[k]) for k in ["volume", "amount", "buyVolume", "buyAmount"]
            )
    p = payments()
    with gzip.open(HERE / "orders.csv.gz", "rt") as fp:
        rows = [r for r in csv.DictReader(fp) if r["mode"] == "normal"]
    result = {}
    for c in FACE:
        orders = []
        for r in rows:
            if r["coin"] != c:
                continue
            trade(tape, p, r, False)
            orders.append(trade(tape, p, r, True))
        a = pd.DataFrame(orders)
        late = a[a.day >= "2023"]
        detail = {
            "n": len(a),
            "profit": a.pnl.sum(),
            "minus5": a.pnl.sum() - a.pnl.nlargest(5).sum(),
            "charged": a.charged.sum(),
            "later": late.pnl.sum(),
            "laterCharged": late.charged.sum(),
            "delays": int((a.openExtra + a.closeExtra > 0).sum()),
            "maxOpen": int(a.openExtra.max()),
            "maxClose": int(a.closeExtra.max()),
            "overlap": overlap(c),
        }
        print(c, detail)
        result[c] = {"summary": detail, "orders": orders}
    (HERE / "audit.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    run()
