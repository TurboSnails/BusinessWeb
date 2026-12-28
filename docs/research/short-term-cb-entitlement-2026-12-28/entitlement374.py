"""Conditional exercise for an unchanged existing position. One hypothesis."""

import csv
import hashlib
import json
import math
from datetime import date

import numpy as np
import pandas as pd
from terms374 import HERE, NEW, OLD, D, register

MONTHS = pd.period_range("2019-01", "2026-11", freq="M").astype(str)


def rows(file):
    with file.open() as f:
        return list(csv.DictReader(f))


def save(name, x):
    (HERE / name).write_text(
        json.dumps(x, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


def gain(price, days, eligible, fee=15, carry=0.02):
    if not eligible:
        return 0.0
    return 10 * price * (1 - fee / 1e4) - 1000 - 5 - 1000 * days * carry / 365


def enough(amount):
    return D(amount) * 1000 >= 1000


def build():
    terms = {v["code"]: v for v in rows(HERE / "terms.csv")}
    reg = register()
    records = []
    for root, n, label in [(OLD, 482, "early"), (NEW, 359, "late")]:
        proof = json.loads((root / "proof.json").read_text())
        source = rows(root / "issues.csv")
        assert len(source) == n
        for item in source:
            k = item["code"]
            r, t = reg[k], terms[k]
            sub = item["sub"]
            end = item["listing"]
            assert (
                t["stock"] == r["CONVERT_STOCK_CODE"]
                and t["record"] == r["SECURITY_START_DATE"][:10]
            )
            assert (
                t["sub"] == sub == r["PUBLIC_START_DATE"][:10]
                and end == r["LISTING_DATE"][:10]
            )
            assert r["ISSUE_PRICE"] == r["PAR_VALUE"] == 100 and D(t["perShare"]) == D(
                str(r["FIRST_PER_PREPLACING"])
            )
            assert t["offer"] == proof[k]["offer"] and t["sha256"] == proof[k].get(
                "hash", proof[k].get("offerHash")
            )
            days = (date.fromisoformat(end) - date.fromisoformat(sub)).days
            assert days > 0
            ok = enough(t["perShare"])
            price = float(item.get("opening", item.get("open")))
            sold = (
                float(item["volume"]) > 0 if root == OLD else item["sold"] == "True"
            ) and price > 70
            exit = price if sold else 0
            records.append(
                {
                    "code": k,
                    "name": item["name"],
                    "stock": t["stock"],
                    "market": item["market"],
                    "period": label,
                    "record": t["record"],
                    "sub": sub,
                    "listing": end,
                    "days": days,
                    "perShare": t["perShare"],
                    "exercise": int(ok),
                    "opening": price,
                    "sold": int(sold),
                    "net": gain(exit, days, ok),
                    "cost": gain(exit, days, ok, 65, 0.04),
                    "discount": gain(exit * 0.9, days, ok),
                    "offer": t["offer"],
                    "amended": t["amended"],
                }
            )
    frame = pd.DataFrame(records).sort_values(["sub", "code"])
    assert frame.code.is_unique and len(terms) == len(frame) == 841
    frame["month"] = frame["sub"].str[:7]
    frame["year"] = frame["sub"].str[:4]
    return frame


def describe(z):
    a = z[z.exercise == 1]
    return {
        "n": len(z),
        "count": len(a),
        "months": a.month.nunique(),
        "loss": int((a.net < 0).sum()),
        "under": int((a.opening < 100).sum()),
        "avg": float(z.net.mean()),
        "unit": float(a.net.mean()) if len(a) else None,
        "median": float(a.net.median()) if len(a) else None,
        "days": float(a.days.median()) if len(a) else None,
        "worst": float(a.net.min()) if len(a) else None,
        "discount": float(z.discount.mean()),
        "cost": float(z.cost.mean()),
    }


def infer(z):
    m = z.groupby("month").net.agg(["sum", "size"]).reindex(MONTHS, fill_value=0)
    x = (m["sum"] - z.net.mean() * m["size"]).to_numpy() / len(z)
    var = x @ x + 2 * sum((1 - lag / 3) * (x[lag:] @ x[:-lag]) for lag in (1, 2))
    rng = np.random.default_rng(374)
    blocks = x + np.roll(x, -1) + np.roll(x, -2)
    q, r = divmod(len(x), 3)
    b = blocks[rng.integers(len(x), size=(49999, q))].sum(axis=1)
    if r:
        j = rng.integers(len(x), size=len(b))
        for offset in range(r):
            b += x[(j + offset) % len(x)]
    return {
        "t": float(z.net.mean() / math.sqrt(var)),
        "p": float((1 + (b >= z.net.mean()).sum()) / 50000),
        "ci": (z.net.mean() + np.quantile(b, [0.025, 0.975])).tolist(),
        "months": len(m),
    }


def passes(out):
    a = out["all"]
    return bool(
        a["count"] >= 200
        and a["months"] >= 48
        and min(out["period"][k]["count"] for k in ["early", "late"]) >= 80
        and a["avg"] >= 20
        and out["t"] >= 3
        and out["p"] <= 0.05
        and out["failed"] == 0
        and min(
            out["trim"],
            out["issuer"],
            a["cost"],
            a["discount"],
            *out["leaveYear"].values(),
            *(v["avg"] for group in ["period", "market"] for v in out[group].values()),
        )
        > 0
    )


def main():
    z = build()
    z.to_csv(HERE / "events.csv", index=False)
    a = z[z.exercise == 1]
    out = dict(
        all=describe(z),
        failed=int((z.sold == 0).sum()),
        issuer=float(z.groupby("stock").net.mean().mean()),
        issuers=z.stock.nunique(),
        trim=float(z.drop(z.net.nlargest(10).index).net.mean()),
        leaveYear={y: float(z[z.year != y].net.mean()) for y in sorted(set(z.year))},
        worst=a.loc[a.net.idxmin(), "code"],
        maxDays=int(a.days.max()),
        lossCount=math.ceil(z.net.sum() / 1005),
        **infer(z),
    )
    for key in ["period", "market", "year"]:
        out[key] = {k: describe(g) for k, g in z.groupby(key)}
    out["watch"] = passes(out)
    save("results.json", out)
    files = [p / name for p in (OLD, NEW) for name in ["issues.csv", "proof.json"]] + [
        HERE / "terms.csv",
        HERE / "register.json.gz",
        HERE.parent / "short-term-allot-2026-12-25/issues.json.gz",
    ]
    save(
        "inputs.json",
        {
            str(f.relative_to(HERE.parent)): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in files
        },
    )
    print(out["all"], out["t"], out["ci"], out["watch"])


if __name__ == "__main__":
    main()
