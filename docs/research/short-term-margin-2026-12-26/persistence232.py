"""After-the-fact comparison only. No future quantities passed to trading rules."""

import gzip
import json
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from fetch232 import HERE, load, store
from margin232 import doubled, nearest


def download():
    dates = pd.read_csv(HERE / "coverage.csv").query("used==1").signal.unique()
    frame = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date"],
        filters=[
            ("date", ">=", pd.Timestamp("2013-01-01")),
            ("date", "<", pd.Timestamp("2023-10-01")),
        ],
    )
    days = sorted(frame.date.dt.strftime("%F").unique())
    targets = {days[days.index(d) + k]: (d, k) for d in dates for k in [-1, 5]}
    assert len(targets) == len(dates) * 2
    with ThreadPoolExecutor(5) as p:
        data = list(p.map(load, [(v, d) for d in targets for v in ("sh",)]))
    out = ["month,code,offset,balance"]
    for f in data:
        rows = f.pop("rows")
        assert len(rows) > 30
        d, k = targets[f["day"]]
        f.update(signal=d, offset=k, count=len(rows))
        out.extend(
            f"{d[:7]},{code},{k},{vals[0]}" for code, vals in sorted(rows.items())
        )
    (HERE / "adjacent.csv.gz").write_bytes(
        gzip.compress(("\n".join(out) + "\n").encode(), mtime=0)
    )
    (HERE / "adjacent.json").write_text(json.dumps(data, indent=2) + "\n")


def inspect_panel():
    from stats232 import patterns

    a = pd.read_csv(
        HERE / "panel.csv.gz",
        dtype={"code": str},
        float_precision="round_trip",
        usecols=[
            "code",
            "venue",
            "month",
            "balance",
            "buy",
            "repay",
            "size",
            "r20",
            "r1",
            "adv",
            "pattern0",
            "pattern2",
        ],
    )
    b = pd.read_csv(HERE / "adjacent.csv.gz", dtype={"code": str}).pivot(
        index=["month", "code"], columns="offset", values="balance"
    )
    panel = a.join(b.rename(columns={-1: "prior", 5: "later"}), on=["month", "code"])
    rows = []
    diagnostic = []
    for (venue, month), z in panel.groupby(["venue", "month"]):
        if z.prior.isna().all():
            continue
        assert z.code.is_monotonic_increasing
        x = doubled(z[["size", "adv", "r20", "r1"]])
        mask = z.prior.notna() & z.later.notna()
        delta = z.balance - z.prior
        net = z.buy - z.repay
        if venue == "sh":
            err = (delta - net).abs().dropna()
            diagnostic.append(
                {
                    "month": month,
                    "n": len(z),
                    "complete": int(mask.sum()),
                    "daily": len(err),
                    "error": err.max(),
                    "different": int((err > 0).sum()),
                    "direction": int(((delta > 0) != (net > 0))[delta.notna()].sum()),
                }
            )
        indicators = {
            "today": delta > 0,
            "end": z.later > z.prior,
            "follow": z.later > z.balance,
        }
        for k in [0, 2]:
            hit = np.flatnonzero(mask & (z[f"pattern{k}"] == 1))
            other = np.flatnonzero(mask & (z[f"pattern{k}"] == 0))
            if not len(hit) or len(other) < 5:
                continue
            match = np.array([nearest(x, h, other) for h in hit])
            row = {
                "venue": venue,
                "month": month,
                "pattern": "P" + str(k),
                "hits": len(hit),
                "others": len(other),
            }
            for key, value in indicators.items():
                for label, ix in [("hit", hit), ("A", match), ("B", other)]:
                    row[key + "_" + label] = value.values[ix].mean()
            rows.append(row)
    f = pd.DataFrame(rows)
    d = pd.DataFrame(diagnostic)
    d.to_csv(HERE / "reconcile.csv", index=False)
    f.to_csv(HERE / "persistence.csv", index=False)
    res = patterns(f, ["today", "end", "follow"])
    (HERE / "persistence.json").write_text(
        json.dumps(res, indent=2, allow_nan=False, default=float) + "\n"
    )
    print(d.sum(numeric_only=True), d.error.max())
    for k, data in res.items():
        for g, t in data.items():
            print(
                k,
                g,
                t["hits"],
                [
                    (
                        h,
                        round(100 * r["hit"], 4),
                        round(100 * r["diffA"], 4),
                        round(100 * r["diffB"], 4),
                    )
                    for h, r in t.items()
                    if h != "hits"
                ],
            )


if __name__ == "__main__":
    import sys

    if "--download" in sys.argv:
        download()
    inspect_panel()
