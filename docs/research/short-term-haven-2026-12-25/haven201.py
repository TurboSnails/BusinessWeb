"""L-201. Fractional event returns and separate cash-constrained books."""

from datetime import date
from math import floor

import numpy as np
import pandas as pd

from data201 import ASSETS, HERE, build, hac, resample, write

RULES = [a + k for a in ASSETS for k in ("D", "D+", "D-")]
FEE = 0.0003


def fill(ref, buy, sell):
    ok = 0 < buy < ref * 1.095 - 1e-10
    failed = ok and sell <= ref * 0.905 + 1e-10
    multiple = 0 if failed else sell / buy if ok else 1
    return {
        "fill": ok,
        "failed": failed,
        "gross": multiple - 1,
        "net": multiple * (1 - FEE) / (1 + FEE) - 1 if ok else 0,
        "double": multiple * (1 - 2 * FEE) / (1 + 2 * FEE) - 1 if ok else 0,
    }


def observation(x):
    late = {}
    if "late_buy" in x:
        late = {
            "late_" + k: v
            for k, v in fill(x["ref"], x["late_buy"], x["late_sell"]).items()
        }
    return dict(
        x,
        first=x["signal"] / x["op"] - 1,
        wait=x["buy"] / x["signal"] - 1,
        **fill(x["ref"], x["buy"], x["sell"]),
        **late,
    )


def order(cash, signal, buy, ok):
    n = floor(cash / (signal * 1.05 * (1 + FEE) * 100)) * 100
    return n if ok and n * buy * (1 + FEE) <= cash else 0


def account(a, ds):
    cash = peak = 1_000_000.0
    dd = 0.0
    logs = []
    for r in a.itertuples():
        n = order(cash, r.signal, r.buy, r.fill)
        costs = n * FEE * (r.buy + (0 if r.failed else r.sell))
        pnl = n * ((0 if r.failed else r.sell) - r.buy) - costs
        cash += pnl
        peak = max(peak, cash)
        dd = min(dd, cash / peak - 1)
        logs.append(
            {
                "date": r.Index,
                "shares": n,
                "fees": costs,
                "pnl": pnl,
                "cash": cash,
                "buy_share": n / r.buy_vol,
                "sell_share": n / r.sell_vol,
            }
        )
    used = [r for r in logs if r["shares"]]
    sizes = [max(r["buy_share"], r["sell_share"]) for r in used]
    elapsed = (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days + 1
    return {
        "trades": len(used),
        "pnl": cash - 1e6,
        "annual": (cash / 1e6) ** (365.25 / elapsed) - 1,
        "dd": dd,
        "fees": sum(r["fees"] for r in logs),
        "median_share": float(np.median(sizes)),
        "max_share": max(sizes),
        "over_one": sum(s > 0.01 for s in sizes),
        "over_ten": sum(s > 0.10 for s in sizes),
        "over_full": sum(s > 1 for s in sizes),
    }, logs


def contrast(a, b, ds):
    assert set(a.index).isdisjoint(b.index)
    p, ci = resample(a.net, b.gross, ds)
    d = a.net.mean() - b.gross.mean()
    return {
        "controls": len(b),
        "ctrl": b.gross.mean(),
        "diff": d,
        "same_fee": a.net.mean() - b.net.mean(),
        "t": hac(a.net, b.gross, ds),
        "p": p,
        "ci": ci,
        "early": a.net[a.index < "2025"].mean() - b.gross[b.index < "2025"].mean(),
        "later": a.net[a.index >= "2025"].mean() - b.gross[b.index >= "2025"].mean(),
        "trim": a.net.nsmallest(len(a) - 10).mean() - b.gross.mean(),
        "double": a.double.mean() - b.gross.mean(),
        "late": a.late_net.mean() - b.late_gross.mean(),
        "overlap": a.net[a.late_net.notna()].mean()
        - b.gross[b.late_gross.notna()].mean(),
    }


def passes(r):
    return bool(
        r["n"] >= 60
        and r["account"]["trades"] >= 0.95 * r["n"]
        and r["account"]["pnl"] > 0
        and not r["failed"]
        and r["avg"]["net"] > 0
        and r["holm"] <= 0.05
        and all(
            r[c]["controls"] >= 60
            and r[c]["diff"] >= 0.0005
            and r[c]["t"] >= 3
            and min(r[c][k] for k in ("early", "later", "trim", "double", "late")) > 0
            for c in ("A", "B")
        )
    )


def run(rows, ds):
    books = {}
    results = {}
    for name in RULES:
        q = rows.loc[rows.asset == name[0]].set_index("date")
        a, b, c = [q[q.group.str.startswith(g + name[2:])] for g in "DNU"]
        book, logs = account(a, ds)
        books[name] = logs
        means = (
            a[["first", "wait", "gross", "net", "double", "late_net"]].mean().to_dict()
        )
        r = {
            "n": len(a),
            "buys": int(a["fill"].sum()),
            "failed": int(a.failed.sum()),
            "late_n": int(a.late_net.count()),
            "avg": means,
            "positive": float((a.net > 0).mean()),
            "account": book,
            "A": contrast(a, b, ds),
            "B": contrast(a, c, ds),
            "annual_net": a.net.groupby(a.index.str[:4]).mean().to_dict(),
        }
        gross = a.gross[a["fill"]].mean()
        r["breakeven"] = gross / (2 + gross)
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        results[name] = r
    prior = 0
    for i, r in enumerate(sorted(results.values(), key=lambda x: x["p"])):
        prior = max(prior, min(1.0, (len(results) - i) * r["p"]))
        r["holm"] = prior
        r["watch"] = passes(r)
    return results, books


def main():
    ds, data, audit = build()
    rows = pd.DataFrame(map(observation, data))
    out, books = run(rows, ds)
    rows.to_csv(HERE / "events.csv", index=False)
    write(HERE / "accounts.json.gz", books)
    write(HERE / "audit.json", audit)
    write(HERE / "results.json", out)
    print(ds[0], ds[-1], len(ds))
    for k, r in out.items():
        print(
            k,
            r["n"],
            r["failed"],
            r["late_n"],
            *[round(1e4 * v, 3) for v in r["avg"].values()],
            round(r["positive"], 3),
            r["holm"],
        )
        print({n: round(x, 5) for n, x in r["account"].items()})
        for c in ("A", "B"):
            v = r[c]
            print(
                c,
                v["controls"],
                round(v["t"], 3),
                *[
                    round(1e4 * v[f], 3)
                    for f in (
                        "diff",
                        "same_fee",
                        "early",
                        "later",
                        "trim",
                        "double",
                        "overlap",
                        "late",
                    )
                ],
            )


if __name__ == "__main__":
    main()
