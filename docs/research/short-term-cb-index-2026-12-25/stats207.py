"""Calendar-month inference and self-financing books."""

from collections import defaultdict
from datetime import date
from math import floor

import numpy as np
import pandas as pd

from events207 import FEE, HERE, RULES, days, read, rolls, write


def events():
    return pd.read_csv(
        HERE / "events.csv", dtype={"code": str}, float_precision="round_trip"
    )


def calendar():
    ds = days()
    return [ds[i][:7] for i in rolls(ds)[:-1]]


def infer(x):
    y = x.reindex(calendar())
    v = (y - x.mean()).fillna(0).to_numpy() / len(x)
    se = np.sqrt(v @ v + 2 * sum((1 - i / 3) * (v[i:] @ v[:-i]) for i in [1, 2]))
    n = len(v)
    assert n == 78 and len(x) == y.count()
    starts = np.random.default_rng(207).integers(n, size=(9999, n // 3))
    idx = (starts[:, :, None] + np.arange(3)) % n
    draws = np.nanmean(y.to_numpy()[idx] - x.mean(), axis=(1, 2))
    return {
        "t": x.mean() / se,
        "p": (1 + int((draws >= x.mean()).sum())) / 10000,
        "ci": (np.quantile(draws, [0.025, 0.975]) + x.mean()).tolist(),
    }


def compare(z, key):
    t = z.groupby("month").mean(numeric_only=True)
    gross = key + "_gross"
    diff = t.net - t[gross]

    def venue(k):
        f = z[z.code.str.startswith(k)].groupby("month").mean(numeric_only=True)
        return (f.net - f[gross]).mean()

    return dict(
        **infer(diff),
        ctrl=t[gross].mean(),
        diff=diff.mean(),
        same=(t.net - t[key + "_net"]).mean(),
        last=(t.net - t[key + "_last"]).mean(),
        before=diff[diff.index < "2024"].mean(),
        after=diff[diff.index >= "2024"].mean(),
        sh=venue("11"),
        sz=venue("12"),
        trim=diff.nsmallest(len(diff) - 5).mean(),
        double=(t.double - t[gross]).mean(),
        late=(t.late - t[key + "_late"]).mean(),
    )


def book(rows, look, fee=FEE, field="trades"):
    ds = [d for d in days() if d >= "2020-04-01"]
    pos = {d: i for i, d in enumerate(ds)}
    cash = peak = 1e6
    marks = np.zeros(len(ds))
    flows = defaultdict(float)
    pending = defaultdict(list)
    for r in rows.itertuples():
        pending[look[r.roll][field][r.code]["entry"]].append(r)
    nav = []
    accepted = []
    skipped = []
    unfilled = []
    dd = 0
    for i, d in enumerate(ds):
        queue = sorted(pending[d], key=lambda r: (-r.size, r.code))
        slots = floor(cash / 100000)
        skipped.extend(r.code for r in queue[slots:])
        for r in queue[:slots]:
            t = look[r.roll][field][r.code]
            if "buy" not in t:
                unfilled.append(r.code)
                continue
            n = floor(10000 / (t["cap"] * (1 + fee))) * 10
            cost = n * t["buy"] * (1 + fee)
            sale = n * t["sell"] * (1 - fee)
            cash -= cost
            assert 0 < cost <= 100000 and cash >= 0
            end = pos[t["end"]]
            assert end >= i + 5
            flows[end] += sale
            marks[i:end] += n * np.array(t["marks"])
            carry = (
                cost
                * 0.02
                * (date.fromisoformat(t["end"]) - date.fromisoformat(d)).days
                / 365
            )
            accepted.append(
                {
                    "code": r.code,
                    "entry": d,
                    "end": t["end"],
                    "qty": n,
                    "cost": cost,
                    "pnl": sale - cost,
                    "carry": carry,
                    "month": r.month,
                }
            )
        cash += flows[i]
        equity = cash + marks[i]
        peak = max(peak, equity)
        dd = min(dd, equity / peak - 1)
        nav.append([d, cash, marks[i], equity])
    years = (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days / 365.25
    pnl = cash - 1e6
    assert marks[-1] == 0 and abs(pnl - sum(t["pnl"] for t in accepted)) < 0.0001
    return {
        "summary": {
            "n": len(accepted),
            "profit": pnl,
            "after": pnl - sum(t["carry"] for t in accepted),
            "annual": (cash / 1e6) ** (1 / years) - 1,
            "drawdown": dd,
            "weight": np.mean([x[2] / x[3] for x in nav]),
            "skipped": len(skipped),
            "unfilled": len(unfilled),
        },
        "daily": nav,
        "orders": accepted,
        "skipped": skipped,
        "unfilled": unfilled,
    }


def assess(r):
    return bool(
        r["months"] >= 48
        and r["n"] >= 100
        and r["fill"] >= 0.85
        and r["net"] > 0
        and r["account"]["after"] > 0
        and r["unresolved"] == 0
        and r["holm"] <= 0.05
        and all(
            c["diff"] >= 0.0025
            and c["t"] >= 3
            and min(
                c[f] for f in ["sh", "sz", "before", "after", "trim", "late", "double"]
            )
            > 0
            for c in [r["A"], r["B"]]
        )
    )


def main():
    z = events()
    orders = read(HERE / "orders.json.gz")
    books = {}
    out = {}
    for k in RULES:
        x = z[z.rule.eq(k)]
        t = x.groupby("month").mean(numeric_only=True)
        books[k] = book(x, orders[k])
        r = {
            "n": len(x),
            "months": len(t),
            "fill": x.status.eq("exit").mean(),
            "gross": t.gross.mean(),
            "net": t.net.mean(),
            "median": t.net.median(),
            "wins": int(t.net.gt(0).sum()),
            "unresolved": sum(
                v["status"] == "unresolved"
                for month in orders[k].values()
                for field in ["trades", "late"]
                for v in month[field].values()
            ),
            "account": books[k]["summary"],
            "A": compare(x, "A"),
            "B": compare(x, "B"),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        out[k] = r
    last = 0
    for j, r in enumerate(sorted(out.values(), key=lambda x: x["p"])):
        last = min(1, max(last, (4 - j) * r["p"]))
        r["holm"] = last
        r["watch"] = assess(r)
    for k, r in out.items():
        print(
            k,
            r["months"],
            round(r["net"] * 100, 3),
            r["A"]["t"],
            r["B"]["t"],
            r["holm"],
            r["watch"],
            r["account"],
        )
    write(HERE / "accounts.json.gz", books)
    write(HERE / "results.json", out)


if __name__ == "__main__":
    main()
