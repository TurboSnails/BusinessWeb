"""Measure contributions on a single fixed cash basis and resample listing days."""

from collections import Counter
from math import ceil
from statistics import mean

import numpy as np
import pandas as pd
from path198 import AUDIT, HERE, calendars, make_series, read, write


def split(pos):
    z = make_series(pos)
    for k in range(1, 11):
        z[f"day{k}"] = z[f"d{k}i"] + z[f"d{k}o"]
    z["intraday"] = sum(z[f"d{k}i"] for k in range(1, 11))
    z["overnight"] = sum(z[f"d{k}o"] for k in range(1, 11))
    z["rest"] = sum(z[f"day{k}"] for k in range(2, 11))
    return z


def panel(detail):
    out = []
    for code, u in detail.items():
        t = u["order"]
        row = {
            "code": code,
            "stage": u["stage"],
            "date": t["date"],
            "venue": t["venue"],
            "cost": t["cost"],
            "pnl": t["pnl"],
            "status": u["delay"]["status"],
        }
        a = split(u["base"])
        old = [split(x["base"]) for x in u["peers"]]
        b = {k: mean(x[k] for x in old) for k in a}
        for key, book in [
            ("new", a),
            ("peer", b),
            ("edge", {k: a[k] - b[k] for k in a}),
        ]:
            row.update({key + "_" + k: v for k, v in book.items()})
        lag = u["delay"].get("net", 0.0)
        control = mean(x["delay"].get("net", 0.0) for x in u["peers"])
        row.update(
            lag=lag,
            lag_peer=control,
            lag_edge=lag - control,
            lost_missed=-a["net"] if "buy" not in u["delay"] else 0.0,
            repriced=lag - a["net"] if "buy" in u["delay"] else 0.0,
            lag_diff=lag - a["net"],
            lag_edge_diff=(lag - control) - (a["net"] - b["net"]),
        )
        out.append(row)
    return pd.DataFrame(out)


def intervals(daily, ds):
    n = len(ds)
    lo = np.random.default_rng(198).integers(0, n, (9999, ceil(n / 21)))
    hi = lo + 21
    hi[:, -1] = lo[:, -1] + (n - 1) % 21 + 1

    def totals(x):
        v = np.cumsum(np.r_[0.0, x, x[:20]])
        return (v[hi] - v[lo]).sum(axis=1)

    days = daily.reindex(ds)
    assert days.new_net.count() == len(daily)
    counts = totals(days.new_net.notna().to_numpy(float))
    ci = {}
    for k in (
        "edge_intraday",
        "edge_overnight",
        "edge_day1",
        "edge_rest",
        "edge_net",
        "lag_edge",
        "lag_diff",
        "lag_edge_diff",
    ):
        sums = totals(days[k].fillna(0).to_numpy())
        ci[k] = np.quantile(
            sums[counts > 0] / counts[counts > 0], [0.025, 0.975]
        ).tolist()
    return ci


def summarize(g, ds):
    a = g.groupby("date").mean(numeric_only=True)
    cash = (
        g.drop(columns=["cost", "pnl"])
        .select_dtypes("number")
        .multiply(g.cost, axis=0)
        .sum()
    )
    return {
        "n": len(g),
        "days": len(a),
        "lag_status": dict(Counter(g.status)),
        "pnl": g.pnl.sum(),
        "avg": a.drop(columns=["cost", "pnl"]).mean().to_dict(),
        "amount": cash.to_dict(),
        "intervals": intervals(a, ds),
    }


def misses(g):
    rng = np.random.default_rng(198)
    vals = g.pnl.to_numpy()
    s = vals.sum()
    high = np.sort(vals)[::-1]
    out = {}
    for pct in (1, 5, 10):
        n = ceil(len(vals) * pct / 100)
        sims = np.array(
            [s - rng.choice(vals, n, replace=False).sum() for _ in range(9999)]
        )
        out[str(pct)] = {
            "n": n,
            "worst": s - high[:n].sum(),
            "random": np.quantile(sims, [0.025, 0.5, 0.975]).tolist(),
        }
    return out


def accounts(g):
    x = read(HERE / "delayed.json.gz")
    original = read(AUDIT / "book.json.gz")["all"]
    compare = {}
    for k, v in x["accounts"].items():
        u = original[k]
        before = {o["code"]: o for o in u["orders"]}
        after = {o["code"]: o for o in v["orders"]}
        both = set(before) & set(after)
        new = sum(o["pnl"] for c, o in after.items() if c not in before)
        gone = -sum(o["pnl"] for c, o in before.items() if c not in after)
        move = sum(after[c]["pnl"] - before[c]["pnl"] for c in sorted(both))
        assert (
            abs(move + new + gone - v["summary"]["profit"] + u["summary"]["profit"])
            < 1e-5
        )
        compare[k] = {
            "base": u["summary"],
            "late": v["summary"],
            "overlap": len(both),
            "lost": len(before) - len(both),
            "added": len(after) - len(both),
            "lost_amount": gone,
            "added_amount": new,
            "overlap_diff": move,
            "lost_cash": sum(
                c in before
                for c in v["skipped"]
                if c in {r["code"] for r in x["signals"] if "buy" in r}
            ),
        }
        if k == "15":
            assert set(g.code) == set(before)
    return compare


def complete(u):
    return all(
        "buy" in v and not v["marked"] and not v["gaps"] and len(v["marks"]) == 10
        for v in [u["base"], *[p["base"] for p in u["peers"]]]
    )


def main():
    detail = read(HERE / "flows.json.gz")
    g = panel(detail)
    cal = calendars()
    exclude = g.groupby("date").pnl.sum().nlargest(10).index
    groups = {"all": g, "trim": g[~g.date.isin(exclude)]}
    groups["complete"] = g[g.code.isin([k for k, u in detail.items() if complete(u)])]
    for label in ["first", "later", "11", "12"]:
        groups[label] = g[(g.stage == label) | (g.venue == label)]
    out = {k: summarize(z, cal.get(k, cal["all"])) for k, z in groups.items()}
    out["accounts"] = accounts(g)
    out["accounts"]["15"]["unfilled_amount"] = -g[g.status != "filled"].pnl.sum()
    out["accounts"]["15"]["cash_diff"] = (
        out["accounts"]["15"]["lost_amount"] - out["accounts"]["15"]["unfilled_amount"]
    )
    out["misses"] = misses(g)
    out["removed"] = list(exclude)
    out["peers"] = dict(
        Counter(p["delay"]["status"] for r in detail.values() for p in r["peers"])
    )
    out["marked"] = {
        k: sum(p[k].get("marked", False) for r in detail.values() for p in r["peers"])
        for k in ["base", "delay"]
    }
    out["gaps"] = {
        k: sum(
            p["base"].get("gaps", 0)
            for r in detail.values()
            for p in ([r] if k == "new" else r["peers"])
        )
        for k in ("new", "peer")
    }
    g.to_csv(HERE / "contributions.csv", index=False)
    write(HERE / "results.json", out)
    print(out["accounts"]["15"])
    print(out["misses"], out["marked"], out["peers"], out["gaps"])
    for k in groups:
        z = out[k]
        print(
            k,
            z["n"],
            z["days"],
            z["lag_status"],
            *[
                round(z["avg"][h] * 100, 4)
                for h in [
                    "new_net",
                    "edge_intraday",
                    "edge_overnight",
                    "edge_day1",
                    "edge_rest",
                    "edge_extra",
                    "edge_fees",
                    "edge_net",
                    "lag",
                    "lag_edge",
                    "lag_diff",
                    "repriced",
                    "lost_missed",
                ]
            ],
        )


if __name__ == "__main__":
    main()
