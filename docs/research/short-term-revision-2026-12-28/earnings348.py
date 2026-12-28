"""Ex-post annual earnings audit. No import from this module in the strategy."""

import gzip
import json

import numpy as np
import pandas as pd
from study348 import HERE, base, csv, lib


def gap(reported, low, high):
    return np.maximum(np.maximum(low - reported, reported - high), 0.0)


def assess(d):
    a = d[d.actual.notna()]
    return {
        "n": len(d),
        "used": len(a),
        "uniqueCompanies": a.code.nunique(),
        "oldInside": int(a.oldGap.eq(0).sum()),
        "newInside": int(a.newGap.eq(0).sum()),
        "closer": int(a.oldGap.gt(a.newGap).sum()),
        "further": int(a.oldGap.lt(a.newGap).sum()),
        "beyond": int(a.beyond.sum()),
        "oldMedian": float(a.oldGap.median()),
        "newMedian": float(a.newGap.median()),
        "releasedWithinTen": int(a.announce_date.le(a.planned).sum()),
        "inPool": int(a.inPool.sum()),
    }


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    root = base.store.market_dir("cn")
    z = pd.DataFrame(
        json.loads(gzip.decompress((HERE / "corrected.json.gz").read_bytes()))
    )
    z = z[z.kind.isin(["up", "down"])].copy()
    year = z.title.str.extract(r"(20[0-9]{2})年度业绩预告修正", expand=False)
    z = z[year.notna()].copy()
    z["report_period"] = pd.to_datetime(year.dropna() + "-12-31")
    z["date"] = pd.to_datetime(z.date)
    data = pd.read_parquet(
        root / "fin_pit.parquet",
        columns=[
            "code",
            "report_period",
            "value",
            "announce_date",
            "avail_date",
            "source",
            "announce_rule",
            "value_basis",
            "is_restated",
            "version",
        ],
        filters=[
            ("item", "=", "net_income_parent"),
            ("report_period", ">=", pd.Timestamp("2009-12-31")),
            ("avail_date", "<", lib.CUT),
            ("announce_date", "<", lib.CUT),
            ("version", "=", 1),
            ("is_restated", "=", False),
            ("value_basis", "=", "as_reported"),
            ("announce_rule", "=", "declared"),
        ],
    )
    assert data.avail_date.max() < lib.CUT
    assert not data.duplicated(["code", "report_period"]).any()
    merged = z.merge(
        data, on=["code", "report_period"], how="left", validate="many_to_one"
    )
    eligible = merged.announce_date.gt(merged.date) & merged.value.notna()
    merged["actual"] = merged.value.where(eligible) / 1e4
    merged["oldGap"] = gap(merged.actual, merged.oldLow, merged.oldHigh)
    merged["newGap"] = gap(merged.actual, merged.newLow, merged.newHigh)
    merged["beyond"] = np.where(
        merged.kind == "up",
        merged.actual > merged.oldHigh,
        merged.actual < merged.oldLow,
    )
    dates = pd.DatetimeIndex(
        pd.read_parquet(
            root / "prices.parquet",
            columns=["date"],
            filters=[
                ("date", ">=", pd.Timestamp("2008-01-01")),
                ("date", "<", lib.CUT),
            ],
        ).date.unique()
    ).sort_values()
    merged["planned"] = dates[dates.searchsorted(merged.date) + 11]
    trades = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str})
    merged["inPool"] = merged.id.isin(trades.id)
    csv(merged, "annual")
    report = {k: assess(g) for k, g in merged.groupby("kind")}
    report["combined"] = assess(merged)
    report["notLater"] = int((merged.announce_date <= merged.date).sum())
    report["unknown"] = int(merged.announce_date.isna().sum())
    print(report)
    (HERE / "earnings.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
