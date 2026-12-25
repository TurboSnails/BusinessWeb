"""Post-hoc bridge from event returns to executed allocations. No additional signals."""

import gzip
import json

import pandas as pd

from peers193 import HERE, RULES, save

# isort: split
from calendar192 import CUT, store


def bridge(f, orders):
    ranked = f.sort_values(["t", "adv", "code"], ascending=[True, False, True]).groupby("t").head(5)
    trades = pd.DataFrame(orders, columns=["day", "code", "buy", "sell", "qty", "paid", "received"])
    joined = trades.merge(ranked, on=["day", "code"], how="left", validate="1:1")
    assert joined.net.notna().all()
    joined["actual"] = joined.received / joined.paid - 1

    def stats(z, name="net"):
        return {
            "n": len(z),
            "days": z.day.nunique(),
            "daily": z.groupby("day")[name].mean().mean(),
            "per_fill": z[name].mean(),
        }

    pnl = joined.received - joined.paid
    return {
        "all": stats(f),
        "top5": stats(ranked),
        "filled": stats(joined),
        "realized": stats(joined, "actual"),
        "paid": joined.paid.sum(),
        "at_event_return": (joined.net * joined.paid).sum(),
        "profit": pnl.sum(),
        "weighted": pnl.sum() / joined.paid.sum(),
        "stuck_marks": int((joined.status == 2).sum()),
        "daily_signals": f.groupby("day").size().mean(),
    }


def main():
    f = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str}, float_precision="round_trip")
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "amount"],
        filters=[("date", ">=", pd.Timestamp("2014-01-01")), ("date", "<", CUT)],
    )
    wide = raw.pivot(index="date", columns="code", values="amount").sort_index()
    adv = wide.rolling(20, min_periods=10).median().shift()
    f["adv"] = adv.to_numpy()[
        adv.index.get_indexer(pd.to_datetime(f.day)), adv.columns.get_indexer(f.code)
    ]
    assert f.adv.notna().all()
    paths = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))
    r = {k: bridge(f[f.rule == k], paths[k]["trades"]) for k in RULES}
    save("attribution.json", r)
    print(r["2L"])


if __name__ == "__main__":
    main()
