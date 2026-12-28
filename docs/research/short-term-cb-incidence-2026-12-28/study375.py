"""L-375. Ten January slots per account; one annual cash reserve."""

import csv
import gzip
import hashlib
import json
import math
from datetime import date
from decimal import Decimal as D

import numpy as np
from sources375 import BARS, HERE, INV, LOC, OLD, master, read

YEARS = range(2019, 2023)
N = 100_000
POOL = 1500
SIZE = 10
STRESS = {"reserve": (15, 2, 1), "cost": (65, 4, 1), "discount": (15, 2, 0.9)}


def save(file, data):
    (HERE / file).write_text(
        json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


def csvrows(path):
    with path.open() as f:
        return list(csv.DictReader(f))


def chance(k):
    return 1 - math.comb(POOL - k, SIZE) / math.comb(POOL, SIZE)


def classify(row, record, year, per):
    if record[:4] != str(year):
        return "previous"
    if row is None:
        return "outside"
    if row["entry"] >= record:
        return "late"
    q = int(row["q"])
    if not q:
        return "empty"
    if q < 1000:
        return "shares"
    return "eligible" if D(per) >= 1 else "amount"


def events():
    with gzip.open(INV, "rt") as f:
        inv = [r for r in csv.DictReader(f) if int(r["year"]) in YEARS]
    slots = {}
    for y in YEARS:
        s = [x for x in inv if int(x["year"]) == y]
        assert len(s) == POOL == len({r["code"] for r in s})
        slots[y] = {v["code"]: v | {"slot": i} for i, v in enumerate(s)}
    quotes = read(BARS)
    original = {
        v["code"]: v for v in csvrows(LOC / "events.csv") if int(v["year"]) in YEARS
    }
    extra = {v["code"]: v for v in csvrows(HERE / "extra.csv")}
    book = master()
    assert (
        len(book) == 581
        and len(original) == 555
        and len(extra) == 26
        and book.keys() == (original | extra).keys()
    )
    out = []
    for k, v in (original | extra).items():
        r = book[k]
        record = v["record"]
        sub = v["sub"]
        stock = v["stock"]
        y = int(sub[:4])
        listed = r["LISTING_DATE"][:10]
        assert (stock, record, sub) == (
            r["CONVERT_STOCK_CODE"],
            r["SECURITY_START_DATE"][:10],
            r["PUBLIC_START_DATE"][:10],
        )
        assert (
            record < sub < listed
            and D(v["perShare"]) == D(str(r["FIRST_PER_PREPLACING"]))
            and r["ISSUE_PRICE"] == 100
        )
        d, op, _, vol = quotes[k][0]
        assert d == listed and op > 70 and vol > 0
        if k in original:
            assert v["listing"] == listed and abs(float(v["opening"]) - op) <= 0.001
        row = slots[y].get(stock)
        status = classify(row, record, y, v["perShare"])
        q = int(row["q"]) if row else 0
        actual = (
            status in ["eligible", "shares", "amount"] and q * D(v["perShare"]) >= 1000
        )
        days = (date.fromisoformat(d) - date.fromisoformat(sub)).days
        beyond = max(0, (date.fromisoformat(d) - date(y + 1, 1, 1)).days)
        out.append(
            {
                "year": y,
                "stock": stock,
                "code": k,
                "slot": row["slot"] if row else -1,
                "entry": row["entry"] if row else "",
                "q": q,
                "record": record,
                "sub": sub,
                "listing": d,
                "days": days,
                "beyond": beyond,
                "perShare": v["perShare"],
                "opening": op,
                "status": status,
                "actual": int(actual),
                "flex": op * 9.985 - 1005 - days * 20 / 365
                if status == "eligible"
                else 0.0,
                "offer": v["offer"],
                "amended": v.get("amended", ""),
            }
        )
    return sorted(out, key=lambda x: (x["sub"], x["code"])), slots


def sample(rng):
    # Rows are independent. Reject only duplicates within an account.
    x = rng.integers(POOL, size=(N, SIZE), dtype=np.int32)
    while True:
        bad = (np.diff(np.sort(x, axis=1), axis=1) == 0).any(axis=1)
        if not bad.any():
            return x
        x[bad] = rng.integers(POOL, size=(bad.sum(), SIZE), dtype=np.int32)


def tally(values, orders, misses):
    return {
        "mean": float(values.mean()),
        "loss": float((values < 0).mean()),
        "median": float(np.median(values)),
        "p05": float(np.quantile(values, 0.05)),
        "p95": float(np.quantile(values, 0.95)),
        "min": float(values.min()),
        "orders": float(orders.mean()),
        "blocked": float((misses > 0).mean()),
        "taken": float((orders > 0).mean()),
    }


def replay(n, signals, fee, rate, ratio):
    cash = np.full(n, 1000.0)
    pending = []
    trades = np.zeros(n, int)
    missed = np.zeros(n, int)
    interest = np.full(n, 10.0 * rate)
    for e, idx in signals:
        rest = []
        for day, who, amount in pending:
            if day < e["sub"]:
                cash[who] += amount
            else:
                rest.append((day, who, amount))
        pending = rest
        pay = cash[idx] >= 1000
        ok = idx[pay]
        missed[idx[~pay]] += 1
        trades[ok] += 1
        cash[ok] -= 1000
        interest[ok] += 10 * rate * e["beyond"] / 365
        pending.append(
            (e["listing"], ok, e["opening"] * 10 * ratio * (1 - fee / 10000) - 5)
        )
    for _, idx, amount in pending:
        cash[idx] += amount
    return cash - 1000 - interest, trades, missed


def evaluate(rows, slots, selected):
    a = [v for v in rows if v["status"] in ("eligible", "amount", "shares")]
    b = [v for v in a if v["status"] == "eligible"]
    hits = {v["slot"] for v in a}
    ok = {v["slot"] for v in b}
    full = {v["slot"] for v in a if v["actual"]}
    owner = np.repeat(np.arange(N), SIZE)
    ids = selected.ravel()
    order = np.argsort(ids, kind="stable")
    stops = np.r_[0, np.cumsum(np.bincount(ids, minlength=POOL))]
    who = {j: owner[order[stops[j] : stops[j + 1]]] for j in hits}
    signals = [(v, who[v["slot"]]) for v in b]
    counted = np.zeros(N, int)
    flex = np.zeros(N)
    for v, idx in signals:
        counted[idx] += 1
        flex[idx] += v["flex"]
    sim = {"flex": (flex, counted, np.zeros(N, int))}
    for k, params in STRESS.items():
        sim[k] = replay(N, signals, *params)
        assert np.all(sim[k][1] + sim[k][2] == counted)
        assert np.all((sim[k][1] > 0) == (counted > 0))
    cost = np.array([float(s["cost"]) for s in slots.values()])
    stats = {
        "issues": len(rows),
        "filled": int((cost > 0).sum()),
        "stockBudget": float(cost.sum() * SIZE / POOL),
        "reached": len(a),
        "eligible": len(b),
        "stocks": len(ok),
        "encounter": chance(len(hits)),
        "qualify": chance(len(ok)),
        "actual": chance(len(full)),
        "flexExact": sum(v["flex"] for v in b) * SIZE / POOL,
        "simulatedHit": float(np.isin(selected, list(hits)).any(axis=1).mean()),
    }
    return stats, sim


def passes(res):
    return all(
        a["eligible"] >= 30 and a["reserve"]["mean"] > 0 and a["reserve"]["median"] > 0
        for a in res["years"].values()
    ) and all(res["overall"][k]["mean"] > 0 for k in ("discount", "cost"))


def main():
    rows, slots = events()
    with (HERE / "events.csv").open("w") as f:
        w = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    rng = np.random.default_rng(375)
    agg = {}
    sims = []
    hashes = {}
    for y in YEARS:
        selected = sample(rng)
        hashes[y] = hashlib.sha256(selected.astype("<i4").tobytes()).hexdigest()
        stats, sim = evaluate([v for v in rows if v["year"] == y], slots[y], selected)
        agg[y] = stats | {k: tally(*v) for k, v in sim.items()}
        sims.append(sim)
    total = {
        k: tally(*(np.concatenate([s[k][j] for s in sims]) for j in range(3)))
        for k in sims[0]
    }
    for k in ["encounter", "qualify", "actual", "stockBudget", "flexExact"]:
        total[k] = sum(v[k] for v in agg.values()) / len(agg)
    res = {"years": agg, "overall": total, "drawHashes": hashes}
    res["watch"] = passes(res)
    save("results.json", res)
    save(
        "inputs.json",
        {
            str(p.relative_to(HERE.parent)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (
                INV,
                BARS,
                LOC / "events.csv",
                OLD / "issues.json.gz",
                HERE / "extra.csv",
            )
        },
    )
    print(total, res["watch"])


if __name__ == "__main__":
    main()
