"""Rebuild only pre-application stock quotes. Never request individual-stock holdout data."""

import json
import sys

import pandas as pd
from terms384 import ARCH, HERE, register

sys.path.insert(0, str(HERE.parents[2] / "research-py"))
# isort: split
from factorlab import store


def main():
    d = pd.read_csv(HERE / "terms.csv", dtype=str)
    days = json.loads((ARCH / "short-term-newcb-2026-12-25/calendar.json").read_text())
    d["prev"] = [days[days.index(s) - 1] for s in d["sub"]]
    reg = register()
    assert all(
        reg[r.code]["SECURITY_START_DATE"][:10] == r.prev for r in d.itertuples()
    )
    assert (
        pd.Timestamp(d.prev.max())
        < pd.Timestamp("2023-08-01")
        < store.lockbox_start("cn")
    )
    bars = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "close", "volume", "is_suspended"],
        filters=[
            ("date", ">=", pd.Timestamp("2017-09-01")),
            ("date", "<", pd.Timestamp("2023-08-01")),
            ("code", "in", d.stock.unique().tolist()),
        ],
    )
    bars = bars.rename(columns={"code": "stock", "date": "prev"})
    bars.prev = bars.prev.dt.strftime("%Y-%m-%d")
    z = d[["code", "stock", "prev"]].merge(
        bars, how="left", on=["stock", "prev"], validate="one_to_one"
    )
    assert len(z) == 765
    z["live"] = z.close.gt(0) & z.volume.gt(0) & z.is_suspended.eq(False)
    z.to_csv(HERE / "prices.csv", index=False)
    print(z.live.sum(), z.loc[~z.live].head(9), z.prev.min(), z.prev.max())


if __name__ == "__main__":
    main()
